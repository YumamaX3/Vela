import { getProviderConnections, validateApiKey, updateProviderConnection, getSettings, getProxyPools } from "@/lib/localDb";
import { resolveConnectionProxyConfig } from "@/lib/network/connectionProxy";
// v0.9.42: was `import fleet from "@/lib/network/proxyFleet.js"` — a DEFAULT
// import, and proxyFleet.js:864 is `export default global.__velaProxyFleet ||
// null`, evaluated at module-eval time before init() has run. ESM freezes a
// default-export expression to its value at instantiation, so `fleet` was
// permanently null and `fleet.recordOutcome(...)` threw a TypeError that the
// fire-and-forget catch swallowed — every failure signal on every lane was
// silently discarded. The named export is a real function binding; importing it
// costs nothing new (this file already imported the module) and cannot be null.
// W8 cutover: `pick` and `pickProxyPoolId` are deleted — pool selection rides
// the pipeline's live-wired entry (see buildVirtualNoAuthConnection below).
import { recordOutcome } from "@/lib/network/proxyFleet.js";
import { pickPool } from "@/lib/network/pipeline/selection.js";
import { formatRetryAfter, checkFallbackError, isModelLockActive, buildModelLockUpdate, getEarliestModelLockUntil } from "open-sse/services/accountFallback.js";
import { isFirmAuthLock, probeAndReleaseLock, buildLockReleaseUpdate } from "open-sse/services/lockReleaseProbe.js";
import { MAX_RATE_LIMIT_COOLDOWN_MS } from "open-sse/config/errorConfig.js";
import { FREEBUFF_MODEL_LOCK_MS, FREEBUFF_COOLDOWNS, FREEBUFF_MAX_COOLDOWN_MS } from "open-sse/config/freebuff.js";
import { resolveProviderId, FREE_PROVIDERS, FREE_TIER_PROVIDERS } from "@/shared/constants/providers.js";
import { recordZcodeWafStrike, clearZcodeStrikes } from "open-sse/services/zcodePlanStrikes.js";
import * as log from "@/sse/utils/logger.js";
import { createKeyedMutex } from "@/lib/perf/keyedMutex.js";

// Selection chain — ONE lane per provider (Responsive Tide P2).
//
// Was: a single module-level promise chain (auth.js:23,178-180) that every
// selection for every provider queued behind — provider A's slow read blocked
// provider B's pickup, and under load the gate became a process-wide FIFO
// (plan suspect 2, the load-timeout prime suspect). Now the lane is keyed to
// the RESOLVED provider id: same-provider calls still run one at a time (the
// round-robin read-then-write at the strategy block below MUST stay serialized
// to keep its deterministic rotation), while different providers run
// concurrently on the event loop. See src/lib/perf/keyedMutex.js for the law.
const selectionChain = createKeyedMutex();

const GITHUB_MONTHLY_USAGE_LIMIT = "you've reached your additional usage limit for your plan";

function githubMonthlyResetMs(status, errorText, provider) {
  if (resolveProviderId(provider) !== "github" || Number(status) !== 402) return null;
  if (!String(errorText || "").toLowerCase().includes(GITHUB_MONTHLY_USAGE_LIMIT)) return null;
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
}

// Freebuff daily quota: 429 with a validated resetAt (the executor's parseError
// verifies Number.isFinite + clamps to next Pacific midnight — an untrusted
// upstream body can never extend the lock past one quota window). Both freebuff
// branches run BEFORE the capped generic resetsAtMs path below, whose
// MAX_RATE_LIMIT_COOLDOWN_MS (30 min) would truncate a Pacific-midnight wait
// (up to ~24h) into 30-minute retry churn against a dead quota.
function freebuffDailyResetMs(status, errorText, provider, resetsAtMs) {
  if (resolveProviderId(provider) !== "freebuff" || Number(status) !== 429) return null;
  if (resetsAtMs && Number.isFinite(resetsAtMs) && resetsAtMs > Date.now()) return resetsAtMs;
  const m = String(errorText || "").match(/resets at (\d{4}-\d{2}-\d{2}T[\d:.]+Z)/);
  if (m) {
    const t = Date.parse(m[1]);
    if (Number.isFinite(t) && t > Date.now()) return t;
  }
  return null;
}

// Freebuff model_locked: the account's ONE session is locked to another model.
// 65-minute per-model lock (one session TTL) instead of the generic 2-min, so
// selection steers to other accounts instead of churning against the lock.
function freebuffModelLockedMs(status, errorText, provider) {
  if (resolveProviderId(provider) !== "freebuff" || Number(status) !== 409) return null;
  if (!String(errorText || "").includes("model_locked")) return null;
  return FREEBUFF_MODEL_LOCK_MS;
}

// Freebuff bounded cooldowns (reference freebuff-proxy ratelimit.go): minutes-
// scale refusals that must rotate accounts for their window — never the capped
// generic path (which truncates at 30min and loses the code), never the daily-
// quota midnight lock. Most are account-wide (the upstream counter is per
// account/IP); invalid_agent_model is the (egress, model) pairing only.
const FREEBUFF_BOUNDED_CODES = [
  { marker: "free_mode_run_fanout", ms: FREEBUFF_COOLDOWNS.RUN_FANOUT_MS, accountWide: true },
  { marker: "free_mode_invalid_agent_model", ms: FREEBUFF_COOLDOWNS.INVALID_AGENT_MODEL_MS, accountWide: false },
  { marker: "load_shedding", ms: FREEBUFF_COOLDOWNS.LOAD_SHED_MS, accountWide: true },
  { marker: "peak_hours", ms: FREEBUFF_COOLDOWNS.PEAK_HOURS_MS, accountWide: true },
  { marker: "ip_capped", ms: FREEBUFF_COOLDOWNS.IP_CAPPED_DEFAULT_MS, accountWide: true },
  { marker: "waiting_room_required", ms: FREEBUFF_COOLDOWNS.WAITING_ROOM_RETRY_MS, accountWide: true },
  { marker: "waiting_room_queued", ms: FREEBUFF_COOLDOWNS.WAITING_ROOM_RETRY_MS, accountWide: true },
  { marker: "session_limit_reached", ms: FREEBUFF_COOLDOWNS.WAITING_ROOM_RETRY_MS, accountWide: true },
];
function freebuffBoundedCooldown(status, errorText, provider) {
  if (resolveProviderId(provider) !== "freebuff") return null;
  // The executor surfaces the bounded family as 429 (rate codes), 428
  // (waiting_room_required) and 503 (waiting_room_queued) — all three ride
  // this branch instead of the capped generic path.
  if (![428, 429, 503].includes(Number(status))) return null;
  const text = String(errorText || "");
  for (const entry of FREEBUFF_BOUNDED_CODES) {
    if (text.includes(entry.marker)) return { cooldownMs: entry.ms, accountWide: entry.accountWide };
  }
  return null;
}

// Freebuff ban: 403 {"status":"banned"} / {"error":"account_suspended"} —
// terminal account fate. 24h default lock (no resumes_at upstream) or until
// the body's resumes_at, ceiling-clamped. Account-wide, and it MUST precede
// the capped generic resetsAtMs branch (30min cap would release a ban early).
function freebuffBanCooldownMs(status, errorText, provider) {
  if (resolveProviderId(provider) !== "freebuff" || Number(status) !== 403) return null;
  const text = String(errorText || "");
  if (!text.includes("banned") && !text.includes("account_suspended")) return null;
  // Two shapes carry the resume moment: the executor's synthesized message
  // ("…resumes at <ISO>…") and a raw upstream body ("resumes_at":"<ISO>").
  let m = text.match(/resumes? at (\d{4}-\d{2}-\d{2}T[\d:.]+Z)/i);
  if (!m) m = text.match(/"resumes_at"\s*:\s*"(\d{4}-\d{2}-\d{2}T[\d:.]+Z)"/i);
  if (m) {
    const t = Date.parse(m[1]);
    if (Number.isFinite(t) && t > Date.now()) {
      return Math.min(t - Date.now(), FREEBUFF_MAX_COOLDOWN_MS);
    }
  }
  return FREEBUFF_COOLDOWNS.BAN_MS;
}

/**
 * The virtual "Public" connection for no-auth free lanes — with the optional
 * proxy pool from per-provider settings. Shared by the category:"free"
 * providers and the hybrid freeTier lane below.
 */
async function buildVirtualNoAuthConnection(providerId) {
  const settings = await getSettings();
  const override = (settings.providerStrategies || {})[providerId] || {};
  const strategy = override.rotateStrategy || "none";
  let pickedId = override.proxyPoolId || null;
  if (strategy !== "none") {
    const allPools = await getProxyPools({ isActive: true });
    const poolIds = allPools.filter(p => p.proxyUrl).map(p => p.id);
    // W8 cutover of the proxy control-plane rebirth: selection flows through
    // the pipeline's live-wired `pickPool` — the ONE selection entry. The
    // legacy `pick`/`pickSmart`/`pickRoundRobin`/`pickProxyPoolId` family is
    // deleted; the pipeline's health-filter (breaker hard-skip), weighted
    // draw (EWMA α=0.3, 7d half-life), and hysteresis are the selection
    // truth. The caller-owned fallback below (`?? poolIds[0]`) is the same
    // policy `pick` carried — stated here, where it can be read.
    pickedId = pickPool(poolIds, { strategy, providerId }) ?? poolIds[0];
  }
  const resolvedProxy = await resolveConnectionProxyConfig({ proxyPoolId: pickedId || "" });
  return {
    id: "noauth",
    // v0.9.42: stamped at birth. The virtual lane is the ONLY one whose pool
    // rotates per request, and clearAccountError had no
    // way to learn which provider it was clearing — it hardcoded "freebuff",
    // so every non-freebuff noauth success was recorded against the wrong
    // fitness key. Identity travels with the credential instead of being
    // guessed downstream.
    provider: providerId,
    connectionName: "Public",
    isActive: true,
    accessToken: "public",
    providerSpecificData: {
      connectionProxyEnabled: resolvedProxy.connectionProxyEnabled,
      connectionProxyUrl: resolvedProxy.connectionProxyUrl,
      connectionNoProxy: resolvedProxy.connectionNoProxy,
      connectionProxyPoolId: resolvedProxy.proxyPoolId || null,
      vercelRelayUrl: resolvedProxy.vercelRelayUrl || "",
      // The pool's "fail rather than fall back to direct" switch, so the chat
      // path honours the same promise the usage and quota doors already keep.
      connectionProxyStrict: resolvedProxy.strictProxy === true,
    },
    // §5.2d — the relay secret travels TOP LEVEL, deliberately outside the
    // providerSpecificData block directly above it. That block is persisted:
    // updateProviderCredentials spreads providerSpecificData wholesale into the
    // connections row (tokenRefresh.js:177-182), reached from mergedCreds
    // (tokenRefresh.js:244). A secret stamped there would land plaintext in a
    // second table, unredacted — §5.2b's whole design undone on a different blob.
    // Top-level keys are transient: the same function reads only eleven named ones
    // and relayAuth is not among them, and maskConnectionForRead deletes it.
    relayAuth: resolvedProxy.relayAuth || "",
    relayVersion: resolvedProxy.relayVersion || 1,
  };
}

/**
 * Get provider credentials from localDb
 * Filters out unavailable accounts and returns the selected account based on strategy
 * @param {string} provider - Provider name
 * @param {Set<string>|string|null} excludeConnectionIds - Connection ID(s) to exclude (for retry with next account)
 * @param {string|null} model - Model name for per-model rate limit filtering
 */
export async function getProviderCredentials(provider, excludeConnectionIds = null, model = null, options = {}) {
  // Normalize to Set for consistent handling
  const excludeSet = excludeConnectionIds instanceof Set
    ? excludeConnectionIds
    : (excludeConnectionIds ? new Set([excludeConnectionIds]) : new Set());
  const preferredConnectionId = options?.preferredConnectionId || null;

  // Resolve alias to provider ID (e.g., "kc" -> "kilocode") BEFORE taking a
  // lane: the alias is pure string work, and two calls for the same provider
  // via different names ("./kc.json, kilocode") must land on the SAME lane.
  const providerId = resolveProviderId(provider);

  // Select inside this provider's lane only (Responsive Tide P2). Same-provider
  // calls keep the strict FIFO the old global mutex gave them; other providers
  // proceed in parallel. Errors and early returns still release the lane — the
  // chain settles its tail in both cases (see keyedMutex.js law #3 #4).
  return selectionChain.run(providerId, () => selectConnection({
    provider, providerId, excludeSet, preferredConnectionId, model,
  }));
}

// Health tiers — selection READS the `testStatus` that markAccountUnavailable
// writes (:507) and clearAccountError heals (:637).
//
// Before this tide the column was write-only for routing purposes: a connection
// benched as "unavailable" — but whose modelLock_* had since lapsed, or whose
// lock belonged to a different model — was indistinguishable from a clean one,
// so fill-first handed the next request straight back to the account that just
// failed. (docs/9router-pro-port-register.md:137 names this wound.)
//
// The rule, and nothing more:
//   • clean     — every testStatus except "unavailable"
//   • suspect   — exactly "unavailable"; STEPS BACK, still serves when no clean
//                 candidate remains (never a hard exclusion — the lock filter
//                 above already does hard exclusion), so a provider never
//                 starves because its whole fleet is benched
//   • ordering  — Array.prototype.sort is stable, so a tiered sort preserves
//                 the DB's priority order and the strategy's recency order
//                 intact within each tier. Fill-first, round-robin and the
//                 preferred pin all keep their shapes; they simply see the
//                 clean tier first.
//
// Fail-open: any read problem (nullish conn, throwing getter) reads as clean —
// a health tier must never be the reason a request finds no account.
function isSuspectAccount(conn) {
  try {
    return conn?.testStatus === "unavailable";
  } catch {
    return false;
  }
}

/** The status, read fail-open: an unreadable row reads as undefined. */
function safeTestStatus(conn) {
  try {
    return conn?.testStatus;
  } catch {
    return undefined;
  }
}

/** Clean accounts before suspect ones; stable within each tier. Fail-open. */
function cleanFirst(connections) {
  try {
    return [...connections].sort((a, b) => (isSuspectAccount(a) ? 1 : 0) - (isSuspectAccount(b) ? 1 : 0));
  } catch {
    return [...connections];
  }
}

/**
 * The selection body — everything getProviderCredentials did inside the old
 * mutex (auth.js:196-353), unchanged in behaviour. Extracted so the per-provider
 * lane wraps exactly the critical section and nothing more.
 */
async function selectConnection({ provider, providerId, excludeSet, preferredConnectionId, model }) {
  // Inject a virtual connection for no-auth free providers (with optional proxy pool from settings)
  if (FREE_PROVIDERS[providerId]?.noAuth) {
    return buildVirtualNoAuthConnection(providerId);
  }

  // Hybrid noAuth freeTier lane (e.g. OpenCode Zen): real apikey connections
  // ALWAYS take precedence — the virtual "Public" connection is injected only
  // when the provider has no active connections at all. Fall-through with
  // existing connections lets the normal selection below handle strategy,
  // model locks and preferred pins exactly as for any keyed provider.
  if (FREE_TIER_PROVIDERS[providerId]?.noAuth) {
    const existing = await getProviderConnections({ provider: providerId, isActive: true });
    if (existing.length === 0) {
      return buildVirtualNoAuthConnection(providerId);
    }
  }

  const connections = await getProviderConnections({ provider: providerId, isActive: true });
  log.debug("AUTH", `${provider} | total connections: ${connections.length}, excludeIds: ${excludeSet.size > 0 ? [...excludeSet].join(",") : "none"}, model: ${model || "any"}`);

  if (connections.length === 0) {
    log.warn("AUTH", `No credentials for ${provider}`);
    return null;
  }

  // Filter out model-locked and excluded connections
  const filteredConnections = connections.filter(c => {
    if (excludeSet.has(c.id)) return false;
    if (isModelLockActive(c, model)) return false;
    return true;
  });

  // Health tiering (see cleanFirst above): clean first, "unavailable" after.
  const availableConnections = cleanFirst(filteredConnections);
  // .map, not .filter — a health probe must never be the reason selection dies.
  const suspectCount = availableConnections.map((c) => (isSuspectAccount(c) ? 1 : 0)).reduce((a, b) => a + b, 0);
  if (suspectCount > 0) {
    log.debug("AUTH", `${provider} | ${suspectCount} suspect (testStatus=unavailable) stepped back behind ${availableConnections.length - suspectCount} clean`);
  }

  log.debug("AUTH", `${provider} | available: ${availableConnections.length}/${connections.length}`);
  connections.forEach(c => {
    const excluded = excludeSet.has(c.id);
    const locked = isModelLockActive(c, model);
    if (excluded || locked) {
      const lockUntil = getEarliestModelLockUntil(c);
      log.debug("AUTH", `  → ${c.id?.slice(0, 8)} | ${excluded ? "excluded" : ""} ${locked ? `modelLocked(${model}) until ${lockUntil}` : ""}`);
    }
  });

  if (availableConnections.length === 0) {
    // Find earliest lock expiry across all connections for retry timing
    const lockedConns = connections.filter(c => isModelLockActive(c, model));
    const expiries = lockedConns.map(c => getEarliestModelLockUntil(c)).filter(Boolean);
    const earliest = expiries.sort()[0] || null;
    if (earliest) {
      const earliestConn = lockedConns[0];
      log.warn("AUTH", `${provider} | all ${connections.length} accounts locked for ${model || "all"} (${formatRetryAfter(earliest)}) | lastError=${earliestConn?.lastError?.slice(0, 50)}`);
      return {
        allRateLimited: true,
        retryAfter: earliest,
        retryAfterHuman: formatRetryAfter(earliest),
        lastError: earliestConn?.lastError || null,
        lastErrorCode: earliestConn?.errorCode || null
      };
    }
    log.warn("AUTH", `${provider} | all ${connections.length} accounts unavailable`);
    return null;
  }

  const settings = await getSettings();
  // Per-provider strategy overrides global setting
  const providerOverride = (settings.providerStrategies || {})[providerId] || {};
  const strategy = providerOverride.fallbackStrategy || settings.fallbackStrategy || "fill-first";

  let connection;
  // Pin to preferred connection if specified and available
  if (preferredConnectionId) {
    connection = availableConnections.find((c) => c.id === preferredConnectionId);
    // Health outranks the pin: a pinned account the gate has marked suspect
    // steps back like any other, so the pin cannot re-summon an account that
    // is already benched for this model — but it still wins when it is the
    // only candidate (the step-down law: serve rather than starve).
    if (connection && isSuspectAccount(connection) && availableConnections.length > 1) {
      log.info("AUTH", `${provider} | pinned ${connection.id?.slice(0, 8)} is suspect (testStatus=unavailable) — stepping back to clean candidates`);
      connection = undefined;
    }
    if (connection) {
      log.info("AUTH", `${provider} | pinned to ${connection.id?.slice(0, 8)} (${connection.name || connection.email || "unnamed"})`);
    }
  }
  if (connection) {
    // skip strategy
  } else if (strategy === "round-robin") {
    // ATOMICITY RECORD (Responsive Tide P2 — the deliberate non-change).
    //
    // This read-then-write is a selection COUNTER, not shared state to repair:
    // which account is "current", and whether its sticky streak has room, is
    // read from the rows above and written back below. Two interleaved picks
    // for ONE provider could therefore both read "conn A, streak 2 of 3" and
    // both write 3 — the rotation would still advance only once and the
    // determinism the strategy promises would be gone. The decision: this
    // block stays inside the provider's lane (keyedMutex, auth.js:197), so it
    // is serialized exactly as the old global mutex serialized it, and its
    // ordering guarantee (FIFO arrival order → deterministic rotation) is
    // preserved bit-for-bit.
    //
    // The write below is ALSO atomic on its own (updateProviderConnection runs
    // its row read + upsert inside one transaction — sqlite/connectionsRepo.js
    // :256-269, mysql twin :262-275), and under a sync sqlite adapter that
    // transaction completes before the await yields, so in THIS harbor the
    // chain could be released first and the database would still carry the
    // write's atomicity. We do not rely on that posture: the mysql adapter's
    // transaction is genuinely async (pool.js:104-128 — awaits begin/commit),
    // and releasing before the commit would reopen the read-then-write gap
    // exactly where the database can no longer close it. Holding the lane is
    // the posture-independent law; the DB transaction remains the
    // crash/worker-level guarantee beneath it.
    const stickyLimit = providerOverride.stickyRoundRobinLimit || settings.stickyRoundRobinLimit || 3;

    // Sort by lastUsed (most recent first) to find current candidate.
    // Health ranks FIRST, so a suspect account never holds the sticky seat
    // ahead of a clean one; recency orders within the tier only (stable sort
    // keeps the tail in DB priority order, as before).
    const byRecency = [...availableConnections].sort((a, b) => {
      const tier = (isSuspectAccount(a) ? 1 : 0) - (isSuspectAccount(b) ? 1 : 0);
      if (tier !== 0) return tier;
      if (!a.lastUsedAt && !b.lastUsedAt) return (a.priority || 999) - (b.priority || 999);
      if (!a.lastUsedAt) return 1;
      if (!b.lastUsedAt) return -1;
      return new Date(b.lastUsedAt) - new Date(a.lastUsedAt);
    });

    const current = byRecency[0];
    const currentCount = current?.consecutiveUseCount || 0;

    if (current && current.lastUsedAt && currentCount < stickyLimit) {
      // Stay with current account
      connection = current;
      // Update lastUsedAt and increment count (await to ensure persistence)
      await updateProviderConnection(connection.id, {
        lastUsedAt: new Date().toISOString(),
        consecutiveUseCount: (connection.consecutiveUseCount || 0) + 1
      });
    } else {
      // Pick the least recently used (excluding current if possible) — clean
      // tier first, recency within it, matching the sticky-seat rule above.
      const sortedByOldest = [...availableConnections].sort((a, b) => {
        const tier = (isSuspectAccount(a) ? 1 : 0) - (isSuspectAccount(b) ? 1 : 0);
        if (tier !== 0) return tier;
        if (!a.lastUsedAt && !b.lastUsedAt) return (a.priority || 999) - (b.priority || 999);
        if (!a.lastUsedAt) return -1;
        if (!b.lastUsedAt) return 1;
        return new Date(a.lastUsedAt) - new Date(b.lastUsedAt);
      });

      connection = sortedByOldest[0];

      // Update lastUsedAt and reset count to 1 (await to ensure persistence)
      await updateProviderConnection(connection.id, {
        lastUsedAt: new Date().toISOString(),
        consecutiveUseCount: 1
      });
    }
  } else {
    // Default: fill-first (already sorted by priority in getProviderConnections)
    connection = availableConnections[0];
  }

  const resolvedProxy = await resolveConnectionProxyConfig(connection.providerSpecificData || {});

  return {
    authType: connection.authType,
    apiKey: connection.apiKey,
    accessToken: connection.accessToken,
    refreshToken: connection.refreshToken,
    idToken: connection.idToken,
    expiresAt: connection.expiresAt,
    expiresIn: connection.expiresIn,
    lastRefreshAt: connection.lastRefreshAt,
    projectId: connection.projectId,
    connectionName: connection.displayName || connection.name || connection.email || connection.id,
    copilotToken: connection.providerSpecificData?.copilotToken,
    providerSpecificData: {
      ...(connection.providerSpecificData || {}),
      connectionProxyEnabled: resolvedProxy.connectionProxyEnabled,
      connectionProxyUrl: resolvedProxy.connectionProxyUrl,
      connectionNoProxy: resolvedProxy.connectionNoProxy,
      connectionProxyPoolId: resolvedProxy.proxyPoolId || null,
      vercelRelayUrl: resolvedProxy.vercelRelayUrl || "",
      connectionProxyStrict: resolvedProxy.strictProxy === true,
    },
    // §5.2d — TOP LEVEL, not inside the providerSpecificData block above, for the
    // persistence reason documented at the noauth credential's stamping site
    // (:133). This is the credential chatCore reads, so it is the one that carries
    // a relay secret onto the live request path.
    relayAuth: resolvedProxy.relayAuth || "",
    relayVersion: resolvedProxy.relayVersion || 1,
    connectionId: connection.id,
    // Include current status for optimization check — read through the
    // fail-open guard: testStatus is an arbitrary property of a raw DB row, and
    // a throwing getter must not be the reason selection dies after it has
    // already chosen. Unreadable reads as undefined (the pre-tide shape).
    testStatus: safeTestStatus(connection),
    lastError: connection.lastError,
    // Pass full connection for clearAccountError to read modelLock_* keys
    _connection: connection
  };
}

/**
 * Mark account+model as unavailable — locks modelLock_${model} in DB.
 * All errors (429, 401, 5xx, etc.) lock per model, not per account.
 * @param {string} connectionId
 * @param {number} status - HTTP status code from upstream
 * @param {string} errorText
 * @param {string|null} provider
 * @param {string|null} model - The specific model that triggered the error
 * @returns {{ shouldFallback: boolean, cooldownMs: number }}
 */
/**
 * @param {number|null} [latencyMs] - W2a: the MEASURED duration of the upstream
 *   attempt that failed (callers pass `Date.now() - upstreamStartedAt`). Optional
 *   and trailing so every existing caller is untouched; null/undefined stays
 *   honest — recordOutcome skips the EWMA update and the health row keeps NULL
 *   latency rather than inventing a number.
 */
export async function markAccountUnavailable(connectionId, status, errorText, provider = null, model = null, resetsAtMs = null, latencyMs = null) {
  if (!connectionId || connectionId === "noauth") return { shouldFallback: false, cooldownMs: 0 };

  // Fleet outcome signal — poolId read from the connection's OWN persisted data.
  //
  // v0.9.42: this line was the severance that made the whole fitness engine
  // inert. `connections` here are RAW DB rows, whose pool binding lives at
  // `providerSpecificData.proxyPoolId` (the name connectionProxy.js:70 reads,
  // and the name proxy-pools/route.js:41 counts bindings by). The code asked
  // those rows for `connectionProxyPoolId` — a name that exists ONLY on the
  // synthesized credential objects built at :122 and :292, never on a row.
  // So poolId was always undefined → "" → recordOutcome's guard
  // (proxyFleet.js:410) returned immediately → every pool's fitness stayed at
  // zero forever → pickSmart:294 degraded to `poolIds[0]`, and the fleet could
  // never learn which pool was actually working.
  //
  // Both names are accepted now: `??` takes the persisted binding on the raw
  // row, and falls through to the synthesized name for callers that pass
  // credentials instead of a connection. Neither is fabricated.
  const connections = await getProviderConnections({ provider });
  const conn = connections.find(c => c.id === connectionId);
  const poolId = conn?.providerSpecificData?.proxyPoolId
    ?? conn?.providerSpecificData?.connectionProxyPoolId;
  try {
    // W2a (plan §3.2.3) — latencyMs now TRAVELS here when the caller measured
    // it (chat.js passes `Date.now() - upstreamStartedAt`). Threading the real
    // number is what stops latencyEwmaMs being NULL on the success path; when
    // it is absent (this seam had no clock) it stays undefined and recordOutcome
    // skips the EWMA update — inventing a number would poison the average with
    // fiction, and that law has not moved.
    await recordOutcome(poolId || "", provider || "", { ok: false, latencyMs });
  } catch { /* fire-and-forget: never break login */ }

  const backoffLevel = conn?.backoffLevel || 0;

  // GitHub premium-request exhaustion is account-wide until the next UTC month.
  const githubResetAtMs = githubMonthlyResetMs(status, errorText, provider);
  // Freebuff taxonomy: ban (24h account-wide) → bounded cooldowns (rotating
  // windows; per-model ONLY for invalid_agent_model) → daily-quota reset
  // (Pacific midnight, account-wide) → model_locked (per-model 65min). Bounded
  // PRECEDES daily-quota because chatCore hands over a resetsAtMs even for
  // bounded kinds (parseError projects now+window) — the daily branch would
  // capture it and flatten the accountWide distinction. Genuine daily-quota
  // text carries no bounded marker, so the order is unambiguous. All precede
  // the capped generic resetsAtMs branch below, whose MAX_RATE_LIMIT_COOLDOWN_MS
  // (30 min) would truncate a Pacific-midnight wait (up to ~24h) into
  // 30-minute retry churn.
  const freebuffBanMs = freebuffBanCooldownMs(status, errorText, provider);
  const freebuffBounded = freebuffBoundedCooldown(status, errorText, provider);
  const freebuffResetAtMs = freebuffBounded ? null : freebuffDailyResetMs(status, errorText, provider, resetsAtMs);
  const freebuffLockMs = freebuffModelLockedMs(status, errorText, provider);

  // zcode-plan WAF (G2/G11): upstream risk-control answers a challenged account
  // with 405 {code: 3012}. Runs AFTER the freebuff taxonomy and BEFORE the
  // generic resetsAtMs branch — a 6h bench must not be truncated by
  // MAX_RATE_LIMIT_COOLDOWN_MS (same shape as the github branch above). The
  // FIRST strike earns no lock; its patch is still persisted below (spread
  // over the existing providerSpecificData) so the second 405 finds it.
  const isZcodePlan = resolveProviderId(provider) === "zcode-plan";
  let zcodeWaf = null;
  let zcodeBenchMs = 0;
  if (isZcodePlan && Number(status) === 405) {
    zcodeWaf = recordZcodeWafStrike(conn?.providerSpecificData, Date.now());
    if (zcodeWaf.benchUntilMs) zcodeBenchMs = Math.max(0, zcodeWaf.benchUntilMs - Date.now());
  }

  // Provider-specific precise cooldown (e.g. codex usage_limit_reached resets_at) overrides backoff
  let shouldFallback, cooldownMs, newBackoffLevel;
  if (githubResetAtMs) {
    shouldFallback = true;
    cooldownMs = githubResetAtMs - Date.now();
    newBackoffLevel = 0;
  } else if (freebuffBanMs) {
    shouldFallback = true;
    cooldownMs = freebuffBanMs;
    newBackoffLevel = 0;
  } else if (freebuffResetAtMs) {
    shouldFallback = true;
    cooldownMs = freebuffResetAtMs - Date.now();
    newBackoffLevel = 0;
  } else if (freebuffBounded) {
    shouldFallback = true;
    cooldownMs = freebuffBounded.cooldownMs;
    newBackoffLevel = 0;
  } else if (freebuffLockMs) {
    shouldFallback = true;
    cooldownMs = freebuffLockMs;
    newBackoffLevel = 0;
  } else if (zcodeBenchMs) {
    // Second consecutive WAF strike — account-wide 6h bench, intentionally past
    // MAX_RATE_LIMIT_COOLDOWN_MS (the risk-control answer is not a retry advice).
    shouldFallback = true;
    cooldownMs = zcodeBenchMs;
    newBackoffLevel = 0;
  } else if (resetsAtMs && resetsAtMs > Date.now()) {
    shouldFallback = true;
    cooldownMs = Math.min(resetsAtMs - Date.now(), MAX_RATE_LIMIT_COOLDOWN_MS);
    newBackoffLevel = 0;
  } else {
    ({ shouldFallback, cooldownMs, newBackoffLevel } = checkFallbackError(status, errorText, backoffLevel, provider));
  }
  // The strike patch is persisted whether or not this 405 benches: the first
  // strike falls through to the generic decision, but its record is what makes
  // the second one consecutive. Spread over the connection's existing
  // providerSpecificData — no key is dropped.
  const zcodePatch = zcodeWaf
    ? { providerSpecificData: { ...(conn?.providerSpecificData || {}), zcodeStrikes: zcodeWaf.patch } }
    : {};

  if (!shouldFallback) {
    if (zcodeWaf) {
      await updateProviderConnection(connectionId, zcodePatch);
    }
    return { shouldFallback: false, cooldownMs: 0 };
  }

  const reason = typeof errorText === "string" ? errorText.slice(0, 200) : "Provider error";
  // GitHub + freebuff ban + freebuff daily quota + the zcode-plan WAF bench are
  // account-wide; freebuff bounded codes rotate accounts (account-wide) except
  // invalid_agent_model (the (egress, model) pairing); everything else is per-model.
  const accountWide = !!(githubResetAtMs || freebuffBanMs || freebuffResetAtMs || zcodeBenchMs || (freebuffBounded && freebuffBounded.accountWide));
  const lockModel = accountWide ? null : model;
  const lockUpdate = buildModelLockUpdate(lockModel, cooldownMs);

  await updateProviderConnection(connectionId, {
    ...lockUpdate,
    ...zcodePatch,
    testStatus: "unavailable",
    lastError: reason,
    errorCode: status,
    lastErrorAt: new Date().toISOString(),
    backoffLevel: newBackoffLevel ?? backoffLevel
  });

  const lockKey = Object.keys(lockUpdate)[0];
  const connName = conn?.displayName || conn?.name || conn?.email || connectionId.slice(0, 8);
  log.warn("AUTH", `${connName} locked ${lockKey} for ${Math.round(cooldownMs / 1000)}s [${status}]`);

  if (provider && status && reason) {
    log.error("PROVIDERS", `❌ ${provider} [${status}]: ${reason}`);
  }

  return { shouldFallback: true, cooldownMs };
}

/**
 * Clear account error status on successful request.
 * - Clears modelLock_${model} (the model that just succeeded)
 * - Lazy-cleans any other expired modelLock_* keys
 * - Resets error state only if no active locks remain
 * @param {string} connectionId
 * @param {object} currentConnection - credentials object (has _connection) or raw connection
 * @param {string|null} model - model that succeeded
 */
/** @param {number|null} [latencyMs] - W2a: the measured duration of the
 *  successful attempt (see markAccountUnavailable's identical note). Trailing
 *  and optional: every existing caller keeps its exact behavior. */
export async function clearAccountError(connectionId, currentConnection, model = null, requestStart = null, latencyMs = null) {
  // Fleet outcome signal — hoisted ABOVE the guard below.
  //
  // v0.9.42: this signal used to sit after `if (!connectionId ||
  // connectionId === "noauth") return;`, so it could never fire on the no-auth
  // lane — which is the ONLY lane whose pool binding lives on a synthesized
  // credential object (`connectionProxyPoolId`, stamped at :122). The authed
  // lanes read raw DB rows, which persist the binding as `proxyPoolId`. The
  // guard therefore discarded precisely the successes the fleet most needed to
  // learn from.
  //
  // Every caller (all 8, verified) passes `currentConnection`, and for the
  // virtual lane that object carries both the pool and — since this tide — the
  // provider. `_connection` unwraps the authed lane to its raw row. `??` takes
  // whichever name that lane actually uses; neither is fabricated.
  const conn = currentConnection?._connection || currentConnection;
  const poolId = conn?.providerSpecificData?.proxyPoolId
    ?? conn?.providerSpecificData?.connectionProxyPoolId;
  try {
    // Was hardcoded "freebuff": every non-freebuff success was recorded against
    // the wrong fitness key. `provider` is a real indexed column on
    // providerConnections (schema.js:37), so the raw row carries it, and the
    // virtual credential now stamps it at birth.
    await recordOutcome(poolId || "", conn?.provider || "", { ok: true, latencyMs });
  } catch { /* fire-and-forget: never break login */ }

  // zcode-plan (G2/G11): a clean 200 between two WAF strikes resets the
  // consecutive count. Built before the guards below so the strike patch rides
  // whichever write happens (or is the only reason to write). Null when the
  // connection carries no zcodeStrikes — nothing to clear, nothing added.
  const zcodeClear = resolveProviderId(conn?.provider) === "zcode-plan" && conn?.providerSpecificData?.zcodeStrikes
    ? { providerSpecificData: { ...conn.providerSpecificData, zcodeStrikes: clearZcodeStrikes(conn.providerSpecificData, Date.now()) } }
    : null;

  if (!connectionId || connectionId === "noauth") return;

  const now = Date.now();
  const allLockKeys = Object.keys(conn).filter(k => k.startsWith("modelLock_"));

  if (!conn.testStatus && !conn.lastError && allLockKeys.length === 0) {
    if (zcodeClear) await updateProviderConnection(connectionId, zcodeClear);
    return;
  }

  // Keys to clear: current model's lock + all expired locks
  //
  // S8 (ADR-004, v0.9.62) — compare-and-delete on the websearch: lane. A lock
  // whose failure was stamped AFTER this request started was written by a
  // CONCURRENT failure; a success older than that lock must not forgive it
  // (the per-scheme self-liquidation family — LIVE-A v0.9.44). The guard is
  // scoped to `websearch:` on purpose: the chat lane passes no model (or a
  // real one) and keeps its forgiving semantics untouched, and a search
  // success never clears an account-wide lock it did not write.
  const scopedSearchLane = typeof model === "string" && model.startsWith("websearch:");
  const keysToClear = allLockKeys.filter(k => {
    if (model && k === `modelLock_${model}`) {
      if (scopedSearchLane) {
        const failureAt = conn.lastErrorAt ? Date.parse(conn.lastErrorAt) : null;
        if (requestStart != null && failureAt != null && failureAt > requestStart) {
          return false; // newer failure owns this lock — leave it
        }
      }
      return true; // succeeded model
    }
    if (model && k === "modelLock___all") return !scopedSearchLane; // account-level lock
    const expiry = conn[k];
    return expiry && new Date(expiry).getTime() <= now;   // expired
  });

  if (keysToClear.length === 0 && conn.testStatus !== "unavailable" && !conn.lastError) return;

  // Check if any active locks remain after clearing
  const remainingActiveLocks = allLockKeys.filter(k => {
    if (keysToClear.includes(k)) return false;
    const expiry = conn[k];
    return expiry && new Date(expiry).getTime() > now;
  });

  const clearObj = Object.fromEntries(keysToClear.map(k => [k, null]));

  // Nothing selected to clear and no error state to reset ⇒ no write. The S8
  // guard can empty keysToClear while a live scoped lock remains (a concurrent
  // failure owns it) — that case must not emit a {} patch.
  if (remainingActiveLocks.length === 0) {
    Object.assign(clearObj, {
      testStatus: "active",
      lastError: null,
      errorCode: null,
      lastErrorAt: null,
      backoffLevel: 0
    });
  }
  if (zcodeClear) Object.assign(clearObj, zcodeClear);
  if (Object.keys(clearObj).length === 0) return;

  await updateProviderConnection(connectionId, clearObj);
}

// Clear 429 locks after a dashboard reset grant succeeds. Firm auth locks (401/403) stay.
export async function releaseLocksAfterResetGrant(connectionId, connection) {
  if (!connectionId || connectionId === "noauth" || isFirmAuthLock(connection)) return false;
  const update = buildLockReleaseUpdate(connection || {});
  await updateProviderConnection(connectionId, update);
  return true;
}

// Probe one locked connection with a fresh usage read. fetchUsage is injected by the caller.
export async function probeLockedConnection(connection, fetchUsage) {
  const result = await probeAndReleaseLock(connection, {
    fetchUsage,
    clearLocks: async (connectionId, conn) => releaseLocksAfterResetGrant(connectionId, conn),
  });
  return result;
}

/**
 * Extract API key from request headers
 */
export function extractApiKey(request) {
  // Check Authorization header first
  const authHeader = request.headers.get("Authorization");
  if (authHeader?.startsWith("Bearer ")) {
    return authHeader.slice(7);
  }

  // Check Anthropic x-api-key header
  const xApiKey = request.headers.get("x-api-key");
  if (xApiKey) {
    return xApiKey;
  }

  return null;
}

/**
 * Validate API key (optional - for local use can skip)
 */
export async function isValidApiKey(apiKey) {
  if (!apiKey) return false;
  return await validateApiKey(apiKey);
}
