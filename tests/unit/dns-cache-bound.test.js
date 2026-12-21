// DNS_CACHE bounding — the one genuinely uncapped module-scope cache (the
// 2026-09-30 cache audit). The old shape had a slow leak: expired entries were
// SKIPPED on read but never REMOVED, so the map grew monotonically with
// distinct hosts.
//
// The new shape: delete-on-expiry at read, purge expired on write, hard cap
// DNS_CACHE_MAX with oldest-insertion eviction.
//
// This suite drives the REAL cache through the module's test door
// (dnsCacheForTests / resolveRealIpForTests) with the DNS resolver mocked —
// no network. It replaces an earlier suite that read the source as text and
// "verified" the eviction math on a hand-retyped REPLICA of the logic: a
// replica asserts its own copy and stays green when the real cache breaks.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const dnsMock = vi.hoisted(() => ({
  // A callback-taking resolver, the shape promisify() expects. Returning a
  // Promise here makes promisify wait for a callback that never comes — the
  // real writer promisifies a bound resolve4, so the mock must be a cb fn.
  resolve: vi.fn((hostname, cb) => cb(null, ["10.0.0.1"])),
}));

vi.mock("dns", () => {
  class Resolver {
    setServers() {}
    resolve4(hostname, cb) {
      return dnsMock.resolve(hostname, cb);
    }
  }
  return { default: { Resolver }, Resolver };
});

import {
  DNS_CACHE_MAX_FOR_TESTS,
  dnsCacheForTests,
  resolveRealIpForTests,
} from "../../open-sse/utils/proxyFetch.js";

const cache = dnsCacheForTests();

async function fill(count) {
  for (let i = 0; i < count; i++) {
    await resolveRealIpForTests(`host-${i}.example.test`);
  }
}

beforeEach(() => {
  cache.clear();
  dnsMock.resolve.mockReset();
  dnsMock.resolve.mockImplementation((_hostname, cb) => cb(null, ["10.0.0.1"]));
});

afterEach(() => {
  cache.clear();
});

// Bounded on purpose: a mock that answers in the wrong shape hangs inside
// promisify, and a hang must fail loudly rather than wear a run's clothes.
const CASE_TIMEOUT = 15_000;

describe("DNS_CACHE bounding — driven on the real cache", () => {
  it("the cap is a real bound: a small positive number, not a wish", () => {
    expect(Number.isInteger(DNS_CACHE_MAX_FOR_TESTS)).toBe(true);
    expect(DNS_CACHE_MAX_FOR_TESTS).toBeGreaterThan(0);
    expect(DNS_CACHE_MAX_FOR_TESTS).toBeLessThanOrEqual(1000); // a cap that huge is no cap
  }, CASE_TIMEOUT);

  it("the cache never grows past the cap, however many hosts are resolved", async () => {
    await fill(DNS_CACHE_MAX_FOR_TESTS * 2 + 37);
    expect(cache.size).toBe(DNS_CACHE_MAX_FOR_TESTS);
    // Oldest-insertion eviction (Map preserves insertion order): the FIRST
    // resolved hosts are the ones gone, the most recent ones are all present.
    expect(cache.has("host-0.example.test")).toBe(false);
    expect(cache.has(`host-${DNS_CACHE_MAX_FOR_TESTS * 2 + 36}.example.test`)).toBe(true);
  }, CASE_TIMEOUT);

  it("a resolved host is served from the cache WITHOUT a second DNS lookup", async () => {
    await resolveRealIpForTests("cached.example.test");
    expect(dnsMock.resolve).toHaveBeenCalledTimes(1);
    await resolveRealIpForTests("cached.example.test");
    expect(dnsMock.resolve).toHaveBeenCalledTimes(1);
  }, CASE_TIMEOUT);

  it("an expired entry is DELETED on read, not merely skipped (the old leak)", async () => {
    await resolveRealIpForTests("stale.example.test");
    const entry = cache.get("stale.example.test");
    expect(entry).toBeDefined();
    entry.expiry = Date.now() - 1; // aged out
    // The leak's true harm: a row that LINGERS when nothing overwrites it.
    // Age the row, make the resolver fail, and the stale entry must be gone —
    // a merely-skipped row would still be sitting in the map.
    dnsMock.resolve.mockImplementation((_hostname, cb) => cb(new Error("ENOTFOUND")));
    const ip = await resolveRealIpForTests("stale.example.test");
    expect(ip).toBeNull();
    expect(dnsMock.resolve).toHaveBeenCalledTimes(2); // it was a miss: re-resolved
    expect(cache.has("stale.example.test")).toBe(false);
    expect(cache.size).toBe(0);
  }, CASE_TIMEOUT);

  it("at the cap, expired rows are PURGED before any live entry is evicted", async () => {
    await fill(DNS_CACHE_MAX_FOR_TESTS);
    expect(cache.size).toBe(DNS_CACHE_MAX_FOR_TESTS);
    // Age out exactly one entry, then resolve one new host.
    cache.get("host-5.example.test").expiry = Date.now() - 1;
    await resolveRealIpForTests("fresh.example.test");
    expect(cache.size).toBe(DNS_CACHE_MAX_FOR_TESTS);
    // The expired row is the one that made room — every OTHER live row survived.
    expect(cache.has("host-5.example.test")).toBe(false);
    expect(cache.has("fresh.example.test")).toBe(true);
    for (let i = 0; i < DNS_CACHE_MAX_FOR_TESTS; i++) {
      if (i === 5) continue;
      expect(cache.has(`host-${i}.example.test`), `host-${i} was live and should have survived`).toBe(true);
    }
  }, CASE_TIMEOUT);

  it("a DNS failure is fail-open: it answers null and writes NOTHING into the cache", async () => {
    // A real resolver reports failure through the callback, too.
    dnsMock.resolve.mockImplementation((_hostname, cb) => cb(new Error("ENOTFOUND")));
    const ip = await resolveRealIpForTests("dead.example.test");
    expect(ip).toBeNull();
    expect(cache.has("dead.example.test")).toBe(false);
    expect(cache.size).toBe(0);
  }, CASE_TIMEOUT);
});
