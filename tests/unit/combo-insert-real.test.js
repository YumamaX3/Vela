// The combo column (migration 015, v0.9.40) and the log pipeline's two voyage
// join keys (M6 §3) must ride ONE INSERT into usageHistory — and requestDetails
// must carry the combo the same way.
//
// It used to be pinned by reading the repo SOURCE as text and matching the
// column list — a pin three separate tides had to re-word to chase the SQL it
// read. A wording pin proves the text, not the write. This suite drives the REAL
// repos against a real migrated SQLite and reads the rows back: if a column
// leaves the INSERT, the row comes back without it and the case reddens.
//
// The voyage keys are read from the request's own context at the INSERT site
// (getVoyage()), so each case stands INSIDE a voyage via voyageStorage.run.
// The adapter boots ONCE for the file: usageRepo binds a module-level ledger to
// getAdapter() at import, so a handle deleted between cases leaves it closed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const originalDataDir = process.env.DATA_DIR;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "vela-combo-insert-"));
process.env.DATA_DIR = tempDir;
delete global._dbAdapter;

const { getAdapter } = await import("@/lib/db/driver.js");
const { voyageStorage } = await import("@/lib/logContext.js");
const { saveRequestUsage } = await import("@/lib/db/repos/sqlite/usageRepo.js");
const { saveRequestDetail } = await import("@/lib/db/repos/sqlite/requestDetailsRepo.js");

const db = await getAdapter();

afterAll(() => {
  try { global._dbAdapter?.instance?.close?.(); } catch {}
  delete global._dbAdapter;
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
  try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
});

const COMBO = "vela/cc/opus";
const inVoyage = (store, fn) => voyageStorage.run(store, fn);

function usageEntry(overrides = {}) {
  return {
    provider: "openai",
    model: "gpt-5",
    tokens: { prompt_tokens: 100, completion_tokens: 50 },
    combo: COMBO,
    ...overrides,
  };
}

describe("the combo + voyage columns ride the REAL usageRepo INSERT", () => {
  it("usageHistory row carries combo, reqId and upstreamId — written together, read back", async () => {
    await inVoyage({ reqId: "req_combo_1", upstreamId: "up_combo_1" }, () =>
      saveRequestUsage(usageEntry({ connectionId: "conn-1" })));

    const row = db.get("SELECT combo, reqId, upstreamId, model FROM usageHistory WHERE model = ?", ["gpt-5"]);
    expect(row).toBeDefined();
    expect(row.combo).toBe(COMBO);
    expect(row.reqId).toBe("req_combo_1");
    expect(row.upstreamId).toBe("up_combo_1");
  });

  it("a direct request (no combo) stores NULL — never a stray name, never a fake", async () => {
    await inVoyage({ reqId: "req_direct", upstreamId: "up_direct" }, () =>
      saveRequestUsage(usageEntry({ model: "gpt-5-direct", combo: undefined })));

    const row = db.get("SELECT combo, reqId, upstreamId FROM usageHistory WHERE reqId = ?", ["req_direct"]);
    expect(row).toBeDefined();
    expect(row.combo).toBeNull();
    expect(row.reqId).toBe("req_direct");
    expect(row.upstreamId).toBe("up_direct");
  });

  it("outside a voyage the join keys store NULL — the honest 'no voyage' reading", async () => {
    await saveRequestUsage(usageEntry({ model: "gpt-5-novoyage" }));

    const row = db.get("SELECT reqId, upstreamId, combo FROM usageHistory WHERE model = ?", ["gpt-5-novoyage"]);
    expect(row.reqId).toBeNull();
    expect(row.upstreamId).toBeNull();
    expect(row.combo).toBe(COMBO);
  });
});
