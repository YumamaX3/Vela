/**
 * W1.5 — the campaign union: migration 031's shape, inert until its consumers.
 *
 * Sealed plan: .omp/plans/2026-11-28-five-current-carry.md §3.6 + §5 (W1.5).
 * Provenance: .omp/plans/CAMPAIGN.md.
 *
 * What this suite pins, all against a REAL temp DB through the real driver:
 *   • a fresh boot reaches schema 31 and carries the users + requestAttempts
 *     tables, their indexes, and the four nullable columns (no mock proves DDL);
 *   • the twin-parity law: every live column + index is DECLARED in TABLES —
 *     that declaration is the ONLY thing mysql/bootstrap.js heals from;
 *   • authUsers is UNTOUCHED — the m030 seat (017's seven + m028's totp
 *     trio) keeps exactly its ten columns, proving the supersession added
 *     BESIDE it, never inside;
 *   • the new columns are NULL-defaulted, so every pre-031 row reads as before;
 *   • re-application is idempotent (the ghost-repair path re-runs up());
 *   • down() is exported and expressible (the parent's W1.5 decision).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

let tempDir;
const saved = {};

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vela-m031-"));
  for (const k of ["DATA_DIR", "VELA_DB_MODE", "VELA_MYSQL_URL", "API_KEY_SECRET"]) saved[k] = process.env[k];
  process.env.DATA_DIR = tempDir;
  process.env.API_KEY_SECRET = "m031-secret";
  delete process.env.VELA_MYSQL_URL;
  delete global._dbAdapter;
  vi.resetModules();
});

afterEach(() => {
  try {
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    /* native driver may still hold the file on Windows; the temp dir is disposable */
  }
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  delete global._dbAdapter;
  vi.resetModules();
});

const cols = (db, table) => db.all(`PRAGMA table_info(${table})`).map((c) => c.name);
const indexes = (db, table) =>
  db.all(`PRAGMA index_list(${table})`).map((i) => i.name).filter((n) => !String(n).startsWith("sqlite_autoindex"));

describe("migration 031 — the union lands on a fresh DB, inert", () => {
  it("boots to schema 31 and carries both tables, their indexes, and the columns", async () => {
    const { getAdapter } = await import("@/lib/db/driver.js");
    const { latestVersion } = await import("@/lib/db/migrations/index.js");
    const db = await getAdapter();

    expect(latestVersion()).toBe(31);
    expect(cols(db, "users")).toEqual(["id", "name", "tokenHash", "tokenPrefix", "enabled", "createdAt"]);
    expect(cols(db, "requestAttempts")).toEqual([
      "id", "requestId", "provider", "model", "status", "httpStatus", "latencyMs", "tokensJson", "errorCode", "createdAt",
    ]);
    expect(indexes(db, "requestAttempts")).toEqual(
      expect.arrayContaining(["ix_req_attempts_request", "ix_req_attempts_created"])
    );
    expect(cols(db, "apiKeys")).toEqual(expect.arrayContaining(["ownerUserId", "owner_enabled", "maxContextTokens"]));
    expect(cols(db, "authSessions")).toContain("audience");
  });

  it("authUsers is untouched — the m030 seat keeps exactly its ten columns", async () => {
    const { getAdapter } = await import("@/lib/db/driver.js");
    const db = await getAdapter();
    // 017's seven + m028's totp trio: the exact seat 031 must leave alone.
    expect(cols(db, "authUsers").sort()).toEqual(
      ["id", "username", "passwordHash", "disabledAt", "lastLoginAt", "createdAt", "updatedAt", "backupCodes", "totpEnabled", "totpSecret"].sort()
    );
  });

  it("the new columns are NULL-defaulted — pre-031 reads are unchanged", async () => {
    const { getAdapter } = await import("@/lib/db/driver.js");
    const db = await getAdapter();
    const info = (table) => Object.fromEntries(db.all(`PRAGMA table_info(${table})`).map((c) => [c.name, c]));
    for (const c of ["ownerUserId", "owner_enabled", "maxContextTokens"]) {
      expect(info("apiKeys")[c].notnull).toBe(0);
      expect(info("apiKeys")[c].dflt_value).toBeNull();
    }
    expect(info("authSessions").audience.notnull).toBe(0);
  });
});

describe("migration 031 — the twin-parity law (TABLES is the only healer)", () => {
  it("declares every live column and index of the union in schema.js TABLES", async () => {
    const { TABLES } = await import("@/lib/db/schema.js");
    const { getAdapter } = await import("@/lib/db/driver.js");
    const db = await getAdapter();

    for (const table of ["users", "requestAttempts"]) {
      expect(TABLES[table], `${table} must be declared in TABLES for the mysql twin`).toBeTruthy();
      const declared = Object.keys(TABLES[table].columns);
      for (const c of cols(db, table)) {
        expect(declared, `${table}.${c} exists live but is not declared for the twin`).toContain(c);
      }
      const declaredIdxSql = (TABLES[table].indexes || []).join(" ");
      for (const name of indexes(db, table)) {
        expect(declaredIdxSql, `${table} index ${name} is not declared for the twin`).toContain(name);
      }
    }

    expect(Object.keys(TABLES.apiKeys.columns)).toEqual(
      expect.arrayContaining(["ownerUserId", "owner_enabled", "maxContextTokens"])
    );
    expect(Object.keys(TABLES.authSessions.columns)).toContain("audience");
  });
});

describe("migration 031 — re-application and the inverse", () => {
  it("runs up() twice on a migrated DB without throwing or duplicating", async () => {
    const { getAdapter } = await import("@/lib/db/driver.js");
    const m031 = (await import("@/lib/db/migrations/031-campaign-union.js")).default;
    const db = await getAdapter();
    const before = indexes(db, "requestAttempts");
    expect(() => m031.up(db)).not.toThrow();
    expect(indexes(db, "requestAttempts")).toEqual(before);
    expect(cols(db, "apiKeys").filter((c) => c === "ownerUserId")).toHaveLength(1);
  });

  it("down() is exported and drops the two new tables (the expressible inverse)", async () => {
    const { getAdapter } = await import("@/lib/db/driver.js");
    const m031 = (await import("@/lib/db/migrations/031-campaign-union.js")).default;
    const db = await getAdapter();
    expect(typeof m031.down).toBe("function");
    expect(() => m031.down(db)).not.toThrow();
    const names = db.all(`SELECT name FROM sqlite_master WHERE type = 'table'`).map((r) => r.name);
    expect(names).not.toContain("users");
    expect(names).not.toContain("requestAttempts");
  });
});
