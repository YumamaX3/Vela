// /api/backup must be protected even when requireLogin is off.
//
// This was pinned by reading dashboardGuard.js as text and asserting "/api/backup"
// appears inside the ALWAYS_PROTECTED slice. A list-membership pin is exactly the
// shape this harbor has replaced twice: a list guarantees the next entry is
// forgotten, and the text read cannot see whether the branch is ever REACHED.
//
// So the guard is driven for real: a `requireLogin: false` world (the mode where
// an unprotected route would be wide open) and a request to the backup surface
// with no credentials must be refused, while an ordinary dashboard page in the
// same world is let through. That second half matters: a guard that refused
// everything would pass the first assertion alone.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const settingsState = vi.hoisted(() => ({ current: { requireLogin: false } }));
vi.mock("@/lib/localDb", async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, getSettings: async () => settingsState.current };
});

const { proxy } = await import("@/dashboardGuard.js");

function request(pathname, { method = "GET", headers = {} } = {}) {
  return {
    nextUrl: new URL(`http://localhost:32060${pathname}`),
    url: `http://localhost:32060${pathname}`,
    method,
    headers: new Headers({ host: "localhost:32060", ...headers }),
    cookies: { get: () => undefined },
  };
}

beforeEach(() => { settingsState.current = { requireLogin: false }; });
afterEach(() => { vi.restoreAllMocks(); });

describe("/api/backup is protected even when requireLogin is off", () => {
  it("refuses an anonymous call to the backup surface", async () => {
    const res = await proxy(request("/api/backup/run", { method: "POST" }));
    expect(res).toBeDefined();
    expect(res.status, "an anonymous backup call must not pass").toBe(401);
  });

  it("refuses the backup READ doors too (status, list)", async () => {
    for (const path of ["/api/backup/status", "/api/backup/list"]) {
      const res = await proxy(request(path));
      expect(res?.status, `${path} must not pass anonymously`).toBe(401);
    }
  });

  it("lets an ordinary dashboard page through in the same no-login world", async () => {
    // The control half: the refusal above must come from the backup branch,
    // not from a guard that refuses everything.
    const res = await proxy(request("/dashboard/home"));
    expect(res === undefined || res?.status === 200 || res?.status === 307).toBe(true);
  });
});
