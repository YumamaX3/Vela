// W2 — the durable request-attempt ledger.
//
// Laws (a)–(c) are read against a REAL temp sqlite DB through the real driver
// (the 031 suite's pattern — no mock proves a write). Laws (d)–(f) exercise
// the buffer itself against a fake harbor: capacity, fail-open, determinism.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createRequestLedger } from "@/lib/db/requestLedger.js";

let tempDir;
const saved = {};

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vela-w2-"));
  for (const k of ["DATA_DIR", "VELA_DB_MODE", "VELA_MYSQL_URL", "API_KEY_SECRET"]) saved[k] = process.env[k];
  process.env.DATA_DIR = tempDir;
  process.env.API_KEY_SECRET = "w2-secret";
  delete process.env.VELA_MYSQL_URL;
  delete global._dbAdapter;
  vi.resetModules();
});

afterEach(() => {
  try { global._dbAdapter?.instance?.close?.(); } catch {}
  delete global._dbAdapter;
  try {
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    /* native driver may still hold the file on Windows; the temp dir is disposable */
  }
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  vi.resetModules();
});

async function bootReal() {
  // driver.getAdapter() boots the schema/migrations (the 031 suite's path —
  // no barrel import, so the first test does not pay the whole app graph).
  const { getAdapter } = await import("@/lib/db/driver.js");
  const db = await getAdapter();
  const sqliteUsage = await import("@/lib/db/repos/sqlite/usageRepo.js");
  return { db, sqliteUsage };
}

function fakeHarbor({ failGet = false, failRun = false } = {}) {
  const writes = [];
  const db = {
    run: async (sql, params) => {
      if (failRun) throw new Error("harbor write refused");
      writes.push({ sql, params });
    },
    all: async () => [],
  };
  const getAdapter = async () => {
    if (failGet) throw new Error("harbor unreachable");
    return db;
  };
  return { writes, getAdapter };
}

describe("requestAttempts ledger", () => {
  it("(a) coalesces PENDING then terminal into exactly ONE row with the terminal status", async () => {
    const { db, sqliteUsage } = await bootReal();
    const birth = new Date(Date.now() - 5_000).toISOString();

    sqliteUsage.appendRequestLog({
      requestId: "req-coalesce", provider: "openai", model: "gpt-x",
      status: "PENDING", createdAt: birth,
    });
    sqliteUsage.appendRequestLog({
      requestId: "req-coalesce", provider: "openai", model: "gpt-x",
      status: "FAILED 502", latencyMs: 420, errorCode: "upstream_502",
    });
    await sqliteUsage.flushRequestLog();

    const rows = db.all("SELECT * FROM requestAttempts WHERE requestId = ?", ["req-coalesce"]);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("FAILED 502");
    expect(rows[0].httpStatus).toBe(502);
    expect(rows[0].latencyMs).toBe(420);
    expect(rows[0].errorCode).toBe("upstream_502");
    expect(rows[0].createdAt).toBe(birth);
  }, 30_000);

  it("(b) the chatCore failure shape leaves a visible FAILED row", async () => {
    const { db, sqliteUsage } = await bootReal();

    // chatCore.js:619 — the executor-throw site, verbatim shape.
    sqliteUsage.appendRequestLog({
      model: "gpt-4o", provider: "openai", connectionId: "conn-1", status: "FAILED 502",
    }).catch(() => { });
    await sqliteUsage.flushRequestLog();

    const rows = db.all("SELECT * FROM requestAttempts ORDER BY createdAt DESC, id DESC");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      provider: "openai", model: "gpt-4o", status: "FAILED 502", httpStatus: 502, errorCode: null,
    });

    // errorCode rides whenever the caller supplies one.
    sqliteUsage.appendRequestLog({
      requestId: "req-with-code", provider: "anthropic", model: "claude",
      status: "FAILED 502", errorCode: "upstream_502",
    });
    await sqliteUsage.flushRequestLog();
    const coded = db.all("SELECT * FROM requestAttempts WHERE requestId = ?", ["req-with-code"]);
    expect(coded).toHaveLength(1);
    expect(coded[0].errorCode).toBe("upstream_502");
  }, 30_000);

  it("(c) a 200-OK attempt lands a completed row and leaves usageHistory untouched", async () => {
    const { db, sqliteUsage } = await bootReal();

    await sqliteUsage.saveRequestUsage({
      provider: "openai", model: "gpt-success",
      tokens: { prompt_tokens: 10, completion_tokens: 5 },
    });
    const before = db.all("SELECT COUNT(*) AS c FROM usageHistory")[0].c;
    const beforeRow = db.all("SELECT * FROM usageHistory ORDER BY rowid DESC LIMIT 1")[0];
    expect(before).toBeGreaterThan(0);

    sqliteUsage.appendRequestLog({
      requestId: "req-ok", provider: "openai", model: "gpt-success",
      status: "200 OK", httpStatus: 200, latencyMs: 88,
      tokensJson: JSON.stringify({ prompt_tokens: 10, completion_tokens: 5 }),
    });
    await sqliteUsage.flushRequestLog();

    const attempt = db.all("SELECT * FROM requestAttempts WHERE requestId = ?", ["req-ok"]);
    expect(attempt).toHaveLength(1);
    expect(attempt[0].status).toBe("200 OK");
    expect(attempt[0].httpStatus).toBe(200);

    const after = db.all("SELECT COUNT(*) AS c FROM usageHistory")[0].c;
    expect(after).toBe(before);
    const afterRow = db.all("SELECT * FROM usageHistory ORDER BY rowid DESC LIMIT 1")[0];
    expect(afterRow).toEqual(beforeRow);
  }, 30_000);

  it("(d) flooding past capacity never throws and loses no attempt", async () => {
    const { writes, getAdapter } = fakeHarbor();
    const ledger = createRequestLedger({ adapterProvider: getAdapter, dialect: "sqlite", flushMs: 60_000, maxBuffered: 3 });

    expect(() => {
      for (let i = 0; i < 12; i++) ledger.append({ requestId: `flood-${i}`, status: "PENDING" });
    }).not.toThrow();

    // Overflow flushes early; a write in flight means a second drain finishes the rest.
    await ledger.flush();
    while (ledger.size()) await ledger.flush();
    ledger.stop();

    const ids = writes.map((w) => w.params[0]).sort();
    expect(ids).toEqual(Array.from({ length: 12 }, (_, i) => `flood-${i}:0`).sort());
    expect(ledger.size()).toBe(0);
  });

  it("(e) a throwing harbor never breaks the caller — flush resolves and requeues", async () => {
    const unreachable = createRequestLedger({
      adapterProvider: fakeHarbor({ failGet: true }).getAdapter, dialect: "sqlite", flushMs: 60_000,
    });
    unreachable.append({ requestId: "r-down", status: "PENDING" });
    await expect(unreachable.flush()).resolves.toBeUndefined();
    expect(unreachable.size()).toBe(1);
    unreachable.stop();

    const refusing = createRequestLedger({
      adapterProvider: fakeHarbor({ failRun: true }).getAdapter, dialect: "mysql", flushMs: 60_000,
    });
    refusing.append({ requestId: "r-refused", status: "FAILED 500" });
    await expect(refusing.flush()).resolves.toBeUndefined();
    expect(refusing.size()).toBe(1);
    refusing.stop();
  });

  it("(f) flushNow drains deterministically and chunked writes land in one drain", async () => {
    const { writes, getAdapter } = fakeHarbor();
    const ledger = createRequestLedger({ adapterProvider: getAdapter, dialect: "sqlite", flushMs: 60_000 });

    ledger.append({ requestId: "d-1", status: "PENDING" });
    ledger.append({ requestId: "d-2", status: "BLOCKED 400" });
    ledger.append({ requestId: "d-3", status: "200 OK", httpStatus: 200 });
    await ledger.flushNow();

    expect(writes).toHaveLength(3);
    expect(ledger.size()).toBe(0);
    expect(writes.every((w) => w.sql.includes("ON CONFLICT(id) DO UPDATE"))).toBe(true);

    await ledger.flushNow(); // empty drain is a no-op
    expect(writes).toHaveLength(3);
    ledger.stop();
  });
});
