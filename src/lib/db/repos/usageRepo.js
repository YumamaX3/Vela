// Facade — path-stable entry point for the usageRepo contract.
// Storage Covenant A9: bindFacade dispatches by posture — sqlite re-exports
// the harbor verbatim (sync fns stay sync); mysql binds repos/mysql twins.
// Non-function exports (statsEmitter) pass through untouched.
import * as sqlite from "./sqlite/usageRepo.js";
import { bindFacade } from "./bind.js";

const bound = bindFacade(sqlite, () => import("../repos/mysql/usageRepo.js"));

export const statsEmitter = bound.statsEmitter;
export const trackPendingRequest = bound.trackPendingRequest;
export const getActiveRequests = bound.getActiveRequests;
export const saveRequestUsage = bound.saveRequestUsage;
export const getUsageHistory = bound.getUsageHistory;
export const getUsageStats = bound.getUsageStats;
export const getKeyUsageStats = bound.getKeyUsageStats;
export const touchKeyLastUsed = bound.touchKeyLastUsed;
export const getUsageDailySince = bound.getUsageDailySince;
// Five-dimension rate gate (migration 025) — per-key window sum over the ledger.
export const getKeyWindowsSince = bound.getKeyWindowsSince;
export const getChartData = bound.getChartData;
export const appendRequestLog = bound.appendRequestLog;
// W2 — the durable request-attempt ledger's reader (coalesced rows, newest-first).
export const getRecentAttempts = bound.getRecentAttempts;
export const getRecentLogs = bound.getRecentLogs;
// Usage Observatory W1-C — the 7-function aggregation layer (sealed plan
// item 4). getExportCursor returns the async iterator; under the mysql
// posture the bind wrapper makes it a Promise OF the iterator, so callers
// always `await` first, then `for await` — one contract, both harbors.
export const getFilteredSeries = bound.getFilteredSeries;
export const getBreakdown = bound.getBreakdown;
export const getStackedSeries = bound.getStackedSeries; // W2-C — time × dimension
export const getPercentiles = bound.getPercentiles;
export const getProviderHealthFrame = bound.getProviderHealthFrame;
export const getKpis = bound.getKpis;
export const getInsights = bound.getInsights; // W4-B — the Lookout signal registry
export const getHealthTimeline = bound.getHealthTimeline; // W4-D — provider health timeline strips
export const getLedgerRows = bound.getLedgerRows;
export const getExportCursor = bound.getExportCursor;
export const getComboUsage = bound.getComboUsage; // v0.9.40 — per-combo attribution (migration 015)
export const getPerProviderFrame = bound.getPerProviderFrame; // W1-D memo
// Proxy Console Separation W2b — the proxy telemetry seams (both harbors).
export const getPoolAnalytics = bound.getPoolAnalytics; // per-pool usage census
export const getPoolProviderMap = bound.getPoolProviderMap; // provider labels per pool
export const getPoolHealthHistory = bound.getPoolHealthHistory; // per-pool outcome series
export const getPoolEgressHistory = bound.getPoolEgressHistory; // per-pool egress ledger
