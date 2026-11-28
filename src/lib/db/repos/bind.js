// The Twin Harbors posture seam (Storage Covenant, plans/storage-covenant.md).
// Resolves VELA_DB_MODE once per process; Wave A ships only the sqlite harbor,
// so repo facades are pure re-exports. From Wave A7 the mysql/mirror harbors
// bind behind the SAME 74-function contract through this module. Wave C5 binds
// the mirror posture: the sqlite harbor behind the mirror decorator (primary
// serves; the outbox pump carries writes to the twin).
//
// Import-safety: bind.js is loaded by every repo facade at module init, so its
// static imports must never reach a facade (cycle). mirrorDecorator.js's chain
// (outboxRepo, backupSecurity, sqlite/apiKeysRepo) touches no facade — verified.
import { decorateMirrorRepo } from "../mirror/mirrorDecorator.js";

const MODES = ["sqlite", "mysql", "mirror"];

export function getDbMode() {
  const raw = (process.env.VELA_DB_MODE || "sqlite").toLowerCase();
  if (!MODES.includes(raw)) {
    throw new Error(`[DB] unknown VELA_DB_MODE "${raw}" — expected sqlite|mysql|mirror`);
  }
  return raw;
}

// ─── Wave A6 — the fail-loud boot gate ───────────────────────────────────
// Plan: plans/storage-covenant.md boot matrix (line 364):
//   mysql | mysql2 pool | unreachable → "fail-loud boot refusal — never
//   silent downgrade". The mysql/mirror repos land in Waves A7–A9, so A6
// refuses the mysql posture at the seam itself (loud, named) and validates
// reachability so the boot-refusal test can prove both halves.

/** Validate + probe the mysql URL before anything binds to it. Throws loud:
 *  missing URL, malformed URL, or unreachable server. */
export async function assertMysqlReachable() {
  const url = process.env.VELA_MYSQL_URL;
  if (!url || !url.trim()) {
    throw new Error(`[DB] VELA_DB_MODE="${getDbMode()}" requires VELA_MYSQL_URL (mysql://user:pass@host:3306/vela) — refusing to boot without it`);
  }
  const { probeMysqlUrl } = await import("../mysql/pool.js");
  await probeMysqlUrl(url.trim()); // throws loud on any connection failure
}

/** The A6 refusal — exportDb/importDb live in repos/backupRepo.js (Wave B1
 *  harbor-home, plan line 420) and call this gate before dispatching; under a
 *  mysql/mirror posture they refuse LOUD rather than silently exporting the
 *  wrong engine. Repo-level dispatch lives in bindFacade() below. */
export async function assertHarborBound() {
  const mode = getDbMode();
  if (mode === "sqlite") return; // today's harbor — binds verbatim
  if (mode === "mysql") {
    // Reachability is validated so the boot matrix can prove the LOUD half
    // (unreachable) separately from the repos-not-yet-bound half.
    await assertMysqlReachable();
    throw new Error(
      `[DB] VELA_DB_MODE=mysql — the barrel export/import functions land with the Storage Covenant backup engine (Wave B) — boot refusal (fail loud, never silent downgrade)`
    );
  }
  // Wave C5 — mirror binds the sqlite PRIMARY (serving) behind the decorator;
  // the outbox pump carries writes to the twin. The barrel operates on the
  // primary, so the harbor IS bound — no refusal. (Mode never silently
  // downgrades; it stays mirror.)
  return;
}

// ─── Wave A7 — facade dispatch ────────────────────────────────────────────
// The config-wave repos are bound through bindFacade(): sqlite re-exports the
// harbor verbatim; mysql imports the twin. Every name NOT yet forged in the
// mysql harbor fails LOUD at call time (never silently downgrades) until its
// wave lands (A8 security, A9 usage).
//
// The mysql module path is passed as a LOADER function from each facade (a
// static `import("../mysql/…")` call site) — never built as a template string
// here, so bundlers can analyze the target module.

/** The A7 config-wave surface — the repos/mysql config twins cover these. */
const CONFIG_WAVE_NAMES = new Set([
  // settingsRepo
  "mergeWithDefaults", "getSettings", "updateSettings", "isCloudEnabled", "getCloudUrl", "exportSettings",
  // connectionsRepo
  "getProviderConnections", "getProviderConnectionById", "createProviderConnection",
  "updateProviderConnection", "deleteProviderConnection", "deleteProviderConnectionsByProvider",
  "reorderProviderConnections", "cleanupProviderConnections",
  // nodesRepo
  "getProviderNodes", "getProviderNodeById", "createProviderNode", "updateProviderNode", "deleteProviderNode",
  // proxyPoolsRepo
  "getProxyPools", "getProxyPoolById", "createProxyPool", "updateProxyPool", "deleteProxyPool",
  // combosRepo
  "getCombos", "getComboById", "getComboByName", "createCombo", "updateCombo", "deleteCombo",
  "upsertComboWithId",
  // plansRepo (migration 023) — key-policy templates
  "listPlans", "getPlan", "createPlan", "updatePlan", "deletePlan", "countPlanKeys",
  // aliasRepo
  "getModelAliases", "setModelAlias", "deleteModelAlias", "getCustomModels",
  "addCustomModel", "deleteCustomModel", "getMitmAlias", "setMitmAliasAll",
]);

/** The A8 security-wave surface — apiKeys (hash-at-rest, rotation,
 *  soft-delete), disabledModels, pricing, requestDetails, fallbackRules. */
const SECURITY_WAVE_NAMES = new Set([
  // apiKeysRepo
  "sanitizeCategory", "getApiKeys", "getApiKeyById", "createApiKey", "updateApiKey",
  "deleteApiKey", "resolveKey", "validateApiKey", "ensureInternalKey", "getApiKeyByKey",
  // disabledModelsRepo
  "getDisabledModels", "getDisabledByProvider", "disableModels", "enableModels",
  // pricingRepo
  "getPricing", "getPricingForModel", "updatePricing", "resetPricing", "resetAllPricing",
  "replaceSyncedPricing", "clearSyncedPricing", "getSyncedPricing",
  // requestDetailsRepo
  "saveRequestDetail", "getRequestDetails", "getDistinctProviders", "getRequestDetailById",
  // fallbackRulesRepo
  "getFallbackRules", "getFallbackRuleById", "getRulesForSourceModel", "createFallbackRule",
  "updateFallbackRule", "deleteFallbackRule",
  // guardrailsRepo (Security & governance — migration 020)
  "listGuardrailPolicies", "getGuardrailPolicy", "upsertGuardrailPolicy", "deleteGuardrailPolicy",
  "insertGuardrailLog", "listGuardrailLogs", "deleteGuardrailLogs",
  // vaultRepo (Security & governance — migration 021)
  "getVaultCounts", "listConnectionsNeedingSeal", "migratePlaintextCredentials",
  "rewrapConnectionDEKs",
  // deprecationsRepo (kv scope "modelDeprecations")
  "deprecationKey", "listModelDeprecations", "getModelDeprecation",
  "recordModelDeprecation", "clearModelDeprecation", "retainLiveModels",
  // compressionAnalyticsRepo (read-only)
  "getCompressionAnalyticsSummary",
]);

/** The A9 usage-wave surface — the full usageRepo contract. W1-C adds the
 *  Usage Observatory's 7-function aggregation layer (sealed plan item 4);
 *  W2-C adds getStackedSeries (time×dimension, top-N + Other). */
const USAGE_WAVE_NAMES = new Set([
  "trackPendingRequest", "getActiveRequests", "saveRequestUsage", "getUsageHistory",
  "getUsageStats", "getKeyUsageStats", "touchKeyLastUsed", "getUsageDailySince",
  "getKeyWindowsSince", // migration 025 — the rate gate's per-key window sum
  "getChartData", "appendRequestLog", "getRecentLogs", "getRecentAttempts", // W2 — the attempt ledger reader
  "getFilteredSeries", "getBreakdown", "getStackedSeries", "getPercentiles", "getProviderHealthFrame",
  "getKpis", "getInsights", "getLedgerRows", "getExportCursor",
  "getComboUsage", // v0.9.40: per-combo attribution aggregation (migration 015)
  "getPerProviderFrame", // W1-D: the memoized SSE health frame
  "getHealthTimeline", // W4-D: provider health timeline strips
  "getPoolAnalytics", "getPoolProviderMap", "getPoolHealthHistory", "getPoolEgressHistory", // W2b: proxy console telemetry seams
]);

/** The Observatory W3 governance surface — the quotaRepo (budget
 *  definitions) contract. Definitions ride the kv store (scope "budgets"),
 *  so the twins are thin kv plumbing in repos/{sqlite,mysql}/budgetRepo.js.
 *  W3-D adds the weekly-digest marker (kv scope "digest") — same precedent. */
const OBSERVATORY_W3_NAMES = new Set([
  "listBudgets", "getBudget", "upsertBudget", "updateBudget", "setBudgetActive", "removeBudget",
  "budgetId", // pure constructor, re-exported verbatim from budgetDef
  "getDigestState", "setDigestState", // W3-D — once-per-week dedupe marker
]);

// Usage Observatory W4-A — saved views (migration 009, posture-bound).
const OBSERVATORY_W4_NAMES = new Set([
  "listSavedViews", "getSavedView", "saveSavedView", "deleteSavedView",
  // W4-C — request tags (migration 010, posture-bound).
  "getTagsForUsageIds", "getUsageTags", "setUsageTags",
]);

// The credential store (migration 017) — the dashboard operator's row.
// authUsers is a plain row table with a named UNIQUE index, so both twins are
// thin SQL plumbing and the posture binds cleanly; bootstrap.js brings the
// MariaDB table via the additive TABLES diff.
const AUTH_WAVE_NAMES = new Set([
  "getUserByUsername", "getUserById", "createUser", "updateUser",
  "setUserPassword", "touchUserLogin", "listUsers", "countUsers",
  "deleteAllUsers",
]);
/** The proxy-fitness surface (migration 011). The twins exist and are
 *  complete; they were simply never bound to a wave set, so under a mysql
 *  posture every fitness call hit the fail-loud stub even though the harbor
 *  answered. W1 of the proxy control-plane rebirth binds them. */
const FITNESS_WAVE_NAMES = new Set([
  "getFitnessRows", "upsertFitnessBatch", "resetFitness", "clearAllFitnessRows",
  "upsertFitnessUnfit",
]);
/** The breaker's own ledger (migration 019, W9). The sqlite harbor is sync;
 *  the mysql twin mirrors every export — bound so per-model breaker counts
 *  round-trip under every posture. */
const BREAKER_WAVE_NAMES = new Set([
  "getBreakerRows", "upsertBreakerBatch", "deleteBreakerRow",
  "deleteBreakerRowsByPool", "clearBreakerRows",
]);

/** The security ledger + trust inbox (migration 030). Both twins exist and
 *  are complete; bound so a mysql posture answers instead of hitting the
 *  fail-loud stub on the header bell or the security-log page. */
const AUDIT_INBOX_WAVE_NAMES = new Set([
  // securityLogRepo
  "appendSecurityEvent", "listSecurityEvents", "pruneSecurityEvents", "countSecurityEvents",
  // trustEventsRepo
  "appendTrustEvent", "listTrustEvents", "countUnreadTrustEvents",
  "markTrustEventRead", "markAllTrustEventsRead",
]);

/** Bind a facade barrel to its posture's harbor.
 *  @param sqliteRepo the sqlite harbor module (verbatim binding under sqlite)
 *  @param mysqlLoader `() => import("../mysql/<repo>.js")` — static call site */
export function bindFacade(sqliteRepo, mysqlLoader) {
  const mode = getDbMode();
  if (mode === "sqlite") return sqliteRepo; // verbatim — sync fns stay sync
  if (mode === "mirror") {
    // Wave C5 — the mirror posture binds the sqlite harbor behind the mirror
    // decorator: the PRIMARY serves every read + write, and every classified
    // writer leaves one outbox row for the pump to carry to the twin. Reads
    // and exempt/uncaptured writers pass through verbatim — the facade sees no
    // shape change (the decorator preserves the export surface).
    return decorateMirrorRepo(sqliteRepo);
  }
  // mysql posture: wrap every bound-wave name; everything else refuses loud.
  const bound = {};
  for (const [name, fn] of Object.entries(sqliteRepo)) {
    if (typeof fn !== "function") { bound[name] = fn; continue; }
    if (!CONFIG_WAVE_NAMES.has(name) && !SECURITY_WAVE_NAMES.has(name) && !USAGE_WAVE_NAMES.has(name) && !OBSERVATORY_W3_NAMES.has(name) && !OBSERVATORY_W4_NAMES.has(name) && !AUTH_WAVE_NAMES.has(name) && !FITNESS_WAVE_NAMES.has(name) && !BREAKER_WAVE_NAMES.has(name) && !AUDIT_INBOX_WAVE_NAMES.has(name)) {
      bound[name] = () => {
        throw new Error(`[DB] VELA_DB_MODE=mysql — repo fn "${name}" lands in a later Storage Covenant wave (Wave C mirror). Boot refusal (fail loud, never silent downgrade).`);
      };
      continue;
    }
    bound[name] = async (...args) => {
      const mod = await mysqlLoader();
      if (typeof mod[name] !== "function") {
        throw new Error(`[DB] mysql twin is missing "${name}" — the repo twin is incomplete`);
      }
      return mod[name](...args);
    };
  }
  return bound;
}
