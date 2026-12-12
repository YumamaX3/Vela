// Lock release probes beside the lock writers in src/sse/services/auth.js.
// A 429 lock releases early only when a fresh usage read shows quota back.
// Probe cadence is bounded per connection so a locked fleet cannot hammer upstream.
// 401 and 403 locks stay firm: a probe never clears them.

export const LOCK_PROBE_MIN_INTERVAL_MS = 5 * 60 * 1000;
const lastProbeAt = new Map();

export function resetLockReleaseProbeForTests() {
  lastProbeAt.clear();
}

// Firm when the stored error code is an auth refusal. Unknown codes probe.
export function isFirmAuthLock(connection) {
  const code = Number(connection?.errorCode);
  return code === 401 || code === 403;
}

// True when a usage payload shows at least one window with quota remaining.
export function usageShowsQuotaBack(result) {
  const quotas = result?.quotas;
  if (quotas && typeof quotas === "object") {
    return Object.values(quotas).some((q) => q && (q.remaining > 0 || q.unlimited === true));
  }
  if (result?.resetCredits && Number(result.resetCredits.availableCount) > 0) return true;
  return false;
}

/**
 * Maybe clear a 429-only lock after a fresh usage probe.
 * deps: { fetchUsage(connection) -> usage result, clearLocks(connectionId, connection) }
 * Returns { probed, cleared, reason } and never throws.
 */
export async function probeAndReleaseLock(connection, deps = {}) {
  const connectionId = connection?.id || connection?.connectionId;
  if (!connectionId) return { probed: false, cleared: false, reason: "no-connection" };
  if (isFirmAuthLock(connection)) return { probed: false, cleared: false, reason: "firm-auth-lock" };
  const now = deps.now ?? Date.now();
  const last = lastProbeAt.get(connectionId) || 0;
  if (now - last < LOCK_PROBE_MIN_INTERVAL_MS) return { probed: false, cleared: false, reason: "probe-throttled" };
  lastProbeAt.set(connectionId, now);
  try {
    const usage = await deps.fetchUsage(connection);
    if (!usageShowsQuotaBack(usage)) return { probed: true, cleared: false, reason: "quota-still-exhausted" };
    if (typeof deps.clearLocks === "function") await deps.clearLocks(connectionId, connection);
    return { probed: true, cleared: true, reason: "quota-back" };
  } catch {
    return { probed: true, cleared: false, reason: "probe-failed" };
  }
}

/**
 * Default clear: null every modelLock_* field, and reset error state only
 * when no active lock remains (mirrors clearAccountError without a success request).
 */
export function buildLockReleaseUpdate(connection, now = Date.now()) {
  const update = {};
  const keys = Object.keys(connection || {}).filter((k) => k.startsWith("modelLock_"));
  for (const key of keys) update[key] = null;
  // Probe release clears every lock it found, so no active lock remains after the patch.
  update.testStatus = "active";
  update.lastError = null;
  update.errorCode = null;
  update.lastErrorAt = null;
  update.backoffLevel = 0;
  return update;
}

// Background sweep helper: probe each locked connection once per interval.
// fetchUsage and clearLocks are injected so this stays beside the writers without owning DB access.
export async function sweepLockReleaseProbes(connections, deps = {}) {
  const results = [];
  for (const connection of connections || []) {
    results.push(await probeAndReleaseLock(connection, deps));
  }
  return results;
}
