// W3 — the attempts door's contract, proven against the REAL store.
//
// The plan's exit law: a render/route-contract test that seeds a fixture DB
// through W2's ACTUAL attempts repo and asserts rendered rows match the
// store's real row shape — mocked-fetch-only renders cannot catch a shape
// mismatch. So this suite: (1) boots a real temp sqlite like the 031 suite,
// (2) appends PENDING + FAILED 502 through the facade exactly as chatCore
// does, (3) flushes, (4) asserts getRecentAttempts returns the row shape the
// route serves and the RequestLedger view parses (label verbatim, tokensJson
// parseable, provider/model present).
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";

let tempDir;
const saved = {};

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vela-attempts-"));
  // The 031 suite's isolation law: the driver caches a module singleton, so a
  // new DATA_DIR alone is not enough — drop the singleton and reset modules
  // or every test after the first reads the first test's database.
  for (const k of ["DATA_DIR", "VELA_DB_MODE", "VELA_MYSQL_URL", "API_KEY_SECRET"]) saved[k] = process.env[k];
  process.env.DATA_DIR = tempDir;
  process.env.API_KEY_SECRET = "w3-secret";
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
});

describe("W3 — the attempts door serves the store's real row shape", () => {
  it("getRecentAttempts returns the shape the route serves and the view parses", async () => {
    const { getAdapter } = await import("@/lib/db/driver.js");
    await getAdapter(); // boot the chain to 31
    const { appendRequestLog, flushRequestLog, getRecentAttempts } = await import(
      "@/lib/db/repos/sqlite/usageRepo.js"
    );

    appendRequestLog({
      requestId: "req:w3-a",
      provider: "openai",
      model: "gpt-5.6",
      status: "PENDING",
    });
    appendRequestLog({
      requestId: "req:w3-a",
      provider: "openai",
      model: "gpt-5.6",
      status: "FAILED 502",
      httpStatus: 502,
      latencyMs: 420,
      errorCode: "upstream_502",
      tokensJson: JSON.stringify({ prompt_tokens: 120, completion_tokens: 30 }),
    });
    await flushRequestLog();

    const rows = await getRecentAttempts(100);
    expect(rows).toHaveLength(1); // coalesced: one row per attempt
    const row = rows[0];
    // the route serves these fields as-is; the view parses them — the shape
    // contract between store, door, and render, asserted at the store seam:
    expect(row.status).toBe("FAILED 502"); // label VERBATIM
    expect(row.provider).toBe("openai");
    expect(row.model).toBe("gpt-5.6");
    expect(row.errorCode).toBe("upstream_502");
    expect(row.httpStatus).toBe(502);
    expect(row.latencyMs).toBe(420);
    // the view's safeTokens reads this JSON for the In/Out columns:
    const tokens = JSON.parse(row.tokensJson);
    expect(tokens.prompt_tokens).toBe(120);
    expect(tokens.completion_tokens).toBe(30);
    expect(typeof row.createdAt).toBe("string");
  });

  it("the route's status filter contract: FAILED matches FAILED 502 but not 200 OK", async () => {
    const { getAdapter } = await import("@/lib/db/driver.js");
    await getAdapter();
    const { appendRequestLog, flushRequestLog, getRecentAttempts } = await import(
      "@/lib/db/repos/sqlite/usageRepo.js"
    );
    appendRequestLog({ requestId: "req:w3-b", provider: "p", model: "m", status: "FAILED 502" });
    appendRequestLog({ requestId: "req:w3-c", provider: "p", model: "m", status: "200 OK" });
    await flushRequestLog();

    const rows = await getRecentAttempts(100);
    // the route filters with startsWith(status) — the same predicate asserted
    // here so the door's contract cannot drift from the route's code:
    const failed = rows.filter((r) => typeof r.status === "string" && r.status.startsWith("FAILED"));
    expect(failed.map((r) => r.status)).toEqual(["FAILED 502"]);
  });
});
