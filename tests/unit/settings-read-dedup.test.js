// getSettings(): concurrent callers share ONE harbour read — and ONLY while it
// is in flight.
//
// Before: every getSettings() parked on the adapter await and then ran its own
// identical `SELECT data FROM settings` + JSON.parse. A burst (the dashboard
// guard's read, the chat path's three) paid that once per caller.
//
// This is deliberately NOT a TTL cache. The slot is cleared the moment the read
// settles, so there is no staleness window: the tick after a write — including a
// backup restore that deletes and reinserts the row — reads fresh. These cases
// pin both halves of that law, for a dedup that silently became a cache would
// serve a pre-restore login gate to the next request.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const harness = vi.hoisted(() => ({
  reads: 0,
  failNext: false,
  raw: {},
  getAdapter: null,
}));

vi.mock("@/lib/db/driver.js", () => ({
  getAdapter: () => harness.getAdapter(),
}));

// Each read parks one macrotask, so concurrent callers genuinely overlap.
function makeAdapter() {
  return {
    get: vi.fn((sql) => {
      harness.reads += 1;
      if (harness.failNext) {
        harness.failNext = false;
        throw new Error("SQLITE_BUSY: database is locked");
      }
      return { data: JSON.stringify(harness.raw) };
    }),
  };
}

async function importFresh() {
  vi.resetModules();
  harness.getAdapter = async () => {
    await new Promise((r) => setTimeout(r, 2));
    return makeAdapter();
  };
  return import("@/lib/db/repos/sqlite/settingsRepo.js");
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe("getSettings: one harbour read per in-flight burst, never a cache", () => {
  beforeEach(() => {
    harness.reads = 0;
    harness.failNext = false;
    harness.raw = {};
    // The mirror lives on globalThis and outlives vi.resetModules().
    globalThis._velaSettingsMirror = null;
  });

  it("a concurrent burst of 12 callers costs ONE harbour read", async () => {
    const { getSettings } = await importFresh();
    const all = await Promise.all(Array.from({ length: 12 }, () => getSettings()));
    expect(harness.reads).toBe(1);
    expect(all.every((s) => s === all[0])).toBe(true);
  });

  it("sequential calls each read the harbour — there is NO time-based cache", async () => {
    const { getSettings } = await importFresh();
    await getSettings();
    await getSettings();
    await getSettings();
    expect(harness.reads).toBe(3);
  });

  it("the tick after a write reads the NEW row — a restore cannot be served stale", async () => {
    const { getSettings } = await importFresh();
    harness.raw = { requireLogin: false };
    const before = await getSettings();
    expect(before.requireLogin).toBe(false);

    // A backup restore deletes and reinserts the row behind updateSettings' back.
    harness.raw = { requireLogin: true };
    const after = await getSettings();
    expect(harness.reads).toBe(2);
    expect(after.requireLogin).toBe(true);
  });

  it("a burst overlapping the write still settles to fresh on its NEXT read", async () => {
    const { getSettings } = await importFresh();
    const burst = Promise.all([getSettings(), getSettings(), getSettings()]);
    harness.raw = { requireLogin: true };
    await burst;
    expect((await getSettings()).requireLogin).toBe(true);
    expect(harness.reads).toBe(2);
  });

  it("a failed read is cleared, not cached: the next caller reads again and succeeds", async () => {
    const { getSettings } = await importFresh();
    harness.failNext = true;
    const [first, second] = await Promise.allSettled([getSettings(), getSettings()]);
    expect(first.status).toBe("rejected");
    expect(second.status).toBe("rejected"); // a sharer shares the failure, never a half-object
    harness.raw = { ok: 1 };
    const third = await getSettings();
    expect(harness.reads).toBe(2);
    expect(third.ok).toBe(1);
  });

  it("the synchronous mirror is written once the shared read lands", async () => {
    const { getSettings, getSettingsSync } = await importFresh();
    expect(getSettingsSync()).toBeNull();
    harness.raw = { cloudEnabled: true };
    await Promise.all([getSettings(), getSettings()]);
    expect(getSettingsSync()?.cloudEnabled).toBe(true);
  });
});
