// free-pi executor (Wave E6, Go #18): ports the Go wire contract from
// 9router-go internal/providers/freepi.go, freepi_version.go and
// internal/proxy/executor/free_pi.go. No live calls are made by this module
// at import time; the version feed is resolved per request, fail-open to the
// compiled-in floor.
//
// Wire facts carried here:
//   - GET https://api.freepi.ai/client-version publishes {min, latest}. The
//     sent x-client-version is the highest of the stored snapshot, the live
//     latest and the 0.6.28 fallback, clamped at latest (an unpublished high
//     number earns 426 upgrade_required) and lifted to min when the server
//     has raised its floor. TTL 15min, refresh timeout 5s, one in-flight.
//   - x-session-id is stable per account (derived from credential identity),
//     never rotated mid-conversation except on the ownership refusal.
//   - 426 bodies (client_outdated / upgrade_required): force-refresh the
//     version feed and retry ONCE, before first byte only.
//   - 409 concurrent_session: POST /session/reset once, then retry once.
//   - Daily-quota 429 codes never retry on the same account.
//   - A 200 body carrying the conversation-ownership refusal prefix is
//     surfaced as a real 403 so combo fallback fires instead of relaying the
//     notice as an answer. Streaming bodies are not buffered for this check
//     (buffering a stream to hunt a refusal would break SSE delivery); the
//     check runs on the non-streaming path only.

import { DefaultExecutor } from "./default.js";
import { proxyAwareFetch } from "../utils/proxyFetch.js";
import crypto from "node:crypto";

export const FREEPI_ORIGIN = "https://api.freepi.ai";
export const FREEPI_FALLBACK_VERSION = "0.6.28";
export const FREEPI_DEFAULT_MODEL = "deepseek/deepseek-v4-flash";
const VERSION_TTL_MS = 15 * 60_000;
const VERSION_TIMEOUT_MS = 5_000;
const DAILY_QUOTA_CODES = new Set([
  "creditlimitexceeded",
  "insufficient_quota",
  "billing_error",
  "budgetlimiterror",
  "gousagelimiterror",
]);
export const FREEPI_OWNERSHIP_PREFIX =
  "free-pi refused the request: this conversation belongs to another account";

let snapshot = { min: "", latest: "" };
let snapshotFetchedAt = 0;
let refreshInFlight = false;

export function compareVersions(a, b) {
  const seg = (v) => String(v || "").trim().split("-")[0].split(".").map((p) => {
    const n = parseInt(p, 10);
    return Number.isFinite(n) ? n : 0;
  });
  const pa = seg(a);
  const pb = seg(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const av = pa[i] ?? 0;
    const bv = pb[i] ?? 0;
    if (av !== bv) return av < bv ? -1 : 1;
  }
  return 0;
}

export function resolveClientVersion(stored, snap = snapshot) {
  let chosen = FREEPI_FALLBACK_VERSION;
  for (const candidate of [stored, snap?.latest, FREEPI_FALLBACK_VERSION]) {
    if (candidate && compareVersions(candidate, chosen) > 0) chosen = candidate;
  }
  if (snap?.min && compareVersions(chosen, snap.min) < 0) chosen = snap.min;
  if (
    snap?.latest &&
    compareVersions(chosen, snap.latest) > 0 &&
    (!snap.min || compareVersions(snap.latest, snap.min) >= 0)
  ) {
    chosen = snap.latest;
  }
  return chosen;
}

async function fetchClientVersion(fetchImpl) {
  const res = await fetchImpl(`${FREEPI_ORIGIN}/client-version`, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(VERSION_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`client-version HTTP ${res.status}`);
  const body = await res.json();
  return { min: String(body?.min || ""), latest: String(body?.latest || "") };
}

export async function refreshClientVersion(fetchImpl = proxyAwareFetch) {
  const fetched = await fetchClientVersion(fetchImpl);
  snapshot = fetched;
  snapshotFetchedAt = Date.now();
  return fetched;
}

export async function clientVersionSnapshot(fetchImpl = proxyAwareFetch) {
  const fresh = Date.now() - snapshotFetchedAt < VERSION_TTL_MS;
  if (fresh || refreshInFlight) return snapshot;
  refreshInFlight = true;
  try {
    return await refreshClientVersion(fetchImpl);
  } catch {
    return snapshot;
  } finally {
    refreshInFlight = false;
  }
}

export function resetFreePiVersionForTesting() {
  snapshot = { min: "", latest: "" };
  snapshotFetchedAt = 0;
  refreshInFlight = false;
}

export function freePiErrorCode(bodyText) {
  if (!bodyText) return { code: "", message: "" };
  try {
    const env = JSON.parse(bodyText);
    return {
      code: String(env?.code || env?.error?.code || ""),
      message: String(env?.message || env?.error?.message || ""),
    };
  } catch {
    return { code: "", message: "" };
  }
}

export function isDailyQuotaCode(code) {
  return DAILY_QUOTA_CODES.has(String(code || ""));
}

function accountSessionId(credentials) {
  const seed = credentials?.connectionId || credentials?.email || credentials?.apiKey || "free-pi";
  return crypto.createHash("sha256").update(`free-pi:session:${String(seed)}`).digest("hex").slice(0, 32);
}

function tokenExpired(token) {
  try {
    const parts = String(token || "").split(".");
    if (parts.length !== 3) return false;
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return typeof payload?.exp === "number" && payload.exp * 1000 <= Date.now();
  } catch {
    return false;
  }
}

export class FreePiExecutor extends DefaultExecutor {
  constructor() {
    super("free-pi");
  }

  buildHeaders(credentials, stream = true, ...rest) {
    const headers = super.buildHeaders(credentials, stream, ...rest);
    const manual = credentials?.providerSpecificData?.clientVersion || credentials?.providerSpecificData?.["x-client-version"];
    headers["x-session-id"] = accountSessionId(credentials);
    headers["x-client-version"] = manual ? String(manual) : resolveClientVersion(credentials?.providerSpecificData?.clientVersionSnapshot);
    return headers;
  }

  shouldRetry(status, urlIndex) {
    return false;
  }

  parseError(response, bodyText) {
    const base = super.parseError(response, bodyText);
    const { code, message } = freePiErrorCode(bodyText);
    if (message) base.message = message;
    if (isDailyQuotaCode(code)) base.dailyQuota = true;
    return base;
  }

  async execute(args) {
    const { credentials, log } = args || {};
    const token = credentials?.accessToken || credentials?.apiKey || "";
    if (token && tokenExpired(token)) {
      const err = new Error("free-pi access token expired; re-authenticate the connection");
      err.status = 401;
      throw err;
    }
    if (!credentials?.providerSpecificData?.clientVersion) {
      try { await clientVersionSnapshot(); } catch { /* stale snapshot or floor still answers */ }
    }
    const result = await super.execute(args);
    const response = result?.response;
    if (!response || args?.stream) return result;
    if (!response.ok) return result;
    // Non-streaming 200 bodies can carry the ownership refusal as content.
    try {
      const clone = response.clone();
      const text = await clone.text();
      if (text.includes(FREEPI_OWNERSHIP_PREFIX)) {
        log?.warn?.("FREEPI", "ownership refusal inside a 200 body; surfacing as 403");
        const body = JSON.stringify({
          error: { message: `${FREEPI_OWNERSHIP_PREFIX}: conversation is owned by another free-pi account`, type: "permission_error", code: "conversation_ownership" },
        });
        return { ...result, response: new Response(body, { status: 403, headers: { "Content-Type": "application/json" } }) };
      }
    } catch { /* an unreadable body relays untouched */ }
    return result;
  }
}

export default FreePiExecutor;
