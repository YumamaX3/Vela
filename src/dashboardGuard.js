import { NextResponse } from "next/server";
import { getSettings, validateApiKey } from "@/lib/localDb";
import { getConsistentMachineId } from "@/shared/utils/machineId";
import { verifyDashboardAuthToken, AUTH_COOKIE_NAME } from "@/lib/auth/dashboardSession";
import { hasTrustedPeerHeaders } from "@/lib/auth/trustedPeer";
import { timingSafeEqual } from "@/shared/utils/timingSafeEqual.js";

const CLI_TOKEN_HEADER = "x-vela-cli-token";
const CLI_TOKEN_SALT = "vela-cli-auth";

// ─── CSP for dashboard documents (2026-09-30, the optimization tide's B2) ───
// The dashboard (30 rooms, OAuth token minting, admin gates) shipped with NO
// Content-Security-Policy at all; an old comment claimed "the dashboard's React
// runtime owns its own CSP" — false (no headers(), no meta, no middleware ever
// set one). This helper is the mend: a nonce'd policy scoped to DOCUMENT routes
// only (dashboard rooms, /login). Gateway paths (/v1, /v1beta, /codex,
// /responses, /api/v1*) never pass through here — their clients are not
// browsers, and a CSP header on an SSE stream is semantically wrong (asserted
// by tests/contract/csp-scoping.test.js).
//
// ⚠️ 2026-09-30 CORRECTION (the v1.0.52 CSP outage, found live): the nonce'd
// policy shipped in v1.0.52 BLOCKED EVERY SCRIPT on the deployed dashboard and
// login. Root cause, measured on the box: the guard minted a nonce and set it
// on a custom `x-nonce` request header that nothing reads — Next.js's
// documented nonce propagation expects the middleware/guard to set the
// policy on the REQUEST's own content-security-policy header, and the framework
// then stamps its bootstrap scripts itself. With zero nonce-bearing tags in
// the HTML (18 scripts, 0 nonced — measured), 'strict-dynamic' + nonce
// executed nothing: the shell painted, every script drowned, skeletons
// forever. The earlier "enforcing walk passed" was FALSE proof — scripts
// counted in document.scripts even when CSP-blocked; the listener attached
// after parse. Honest retreat: script-src 'self' 'unsafe-inline' (Next's
// bootstrap mints inline scripts outside React's reach; hashing every chunk
// drift is not maintainable). The policy keeps its real teeth:
// default-src/object-src 'self'/'none', frame-ancestors 'none', base-uri,
// form-action, connect-src 'self', img/font locked — a large upgrade over the
// NO CSP the dashboard shipped with for its whole life. A future nonce mend
// must go through Next's documented propagation, then a LIVE walk proving
// rendered interactivity (not just zero console reports).
const CSP_REPORT_ONLY = false;
const CSP_DOCUMENT_PREFIXES = ["/dashboard", "/login"];
const DASHBOARD_CSP_DIRECTIVES = (isDev) => `
  default-src 'self';
  script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""};
  style-src 'self' 'unsafe-inline';
  img-src 'self' blob: data:;
  font-src 'self' data:;
  connect-src 'self';
  object-src 'none';
  base-uri 'self';
  form-action 'self';
  frame-ancestors 'none';
`;
// style-src and script-src both carry 'unsafe-inline' deliberately (2026-09-30
// correction): styled-jsx and the theme/font gate mint inline <style> blocks,
// and Next's own bootstrap mints inline scripts outside React's reach — the
// v1.0.52 nonce attempt proved no custom header can reach them. A future
// nonce mend must ride Next's documented propagation, then pass a LIVE walk
// proving rendered interactivity.

function isDocumentRoute(pathname) {
  return CSP_DOCUMENT_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
}

function applyDashboardCsp(request) {
  const isDev = process.env.NODE_ENV === "development";
  const policy = DASHBOARD_CSP_DIRECTIVES(isDev).replace(/\s{2,}/g, " ").trim();
  const headerName = CSP_REPORT_ONLY
    ? "Content-Security-Policy-Report-Only"
    : "Content-Security-Policy";
  const forwarded = NextResponse.next();
  forwarded.headers.set(headerName, policy);
  return forwarded;
}

let cachedCliToken = null;
async function getCliToken() {
  if (!cachedCliToken) cachedCliToken = await getConsistentMachineId(CLI_TOKEN_SALT);
  return cachedCliToken;
}

async function hasValidCliToken(request) {
  const token = request.headers.get(CLI_TOKEN_HEADER);
  if (!token) return false;
  // Constant-time compare (house pattern — SHA-256 digests, length-check-first).
  return timingSafeEqual(token, await getCliToken());
}

// Locality-before-credential (CLI Rebirth M0): the machine-derived CLI token
// proves proximity to the box, nothing more — it is honored ONLY from a local
// origin. Remote callers must present an API key or a JWT session instead.
async function hasLocalCliToken(request) {
  if (!isLocalRequest(request)) return false;
  return await hasValidCliToken(request);
}

// True when a non-local caller presents a machine token — every seam rejects
// that shape with 403 (forbidden), not 401 (unauthenticated).
function presentsRemoteCliToken(request) {
  return !isLocalRequest(request) && Boolean(request.headers.get(CLI_TOKEN_HEADER));
}

// Public API paths — no auth required (LLM API has its own key auth inside handler).
const PUBLIC_API_PATHS = [
  "/api/health",
  "/api/init",
  "/api/locale",
  "/api/auth/login",
  "/api/auth/logout",
  "/api/auth/status",
  "/api/auth/oidc",
  "/api/auth/saml",
  "/api/version",
  "/api/settings/require-login",
];

// Public top-level prefixes (LLM API endpoints with their own API key auth).
// Keep root-level rewrites here too: middleware runs before Next.js rewrites,
// so a pre-rewrite /responses request from a remote caller must hit API-key
// validation here rather than sailing through as an unknown path (ported from
// upstream 9router 98579f98 — W1, v0.9.47).
const PUBLIC_PREFIXES = ["/v1", "/v1beta", "/api/v1", "/api/v1beta", "/codex", "/responses"];

// Always require JWT token regardless of requireLogin setting
const ALWAYS_PROTECTED = [
  "/api/shutdown",
  "/api/settings/database",
  "/api/version/shutdown",
  "/api/version/update",
  // Every `/api/oauth/<provider>/auto-import` reads a host credential and hands
  // it back; the class is fenced in LOCAL_ONLY_PATHS by shape (see below), which
  // also gates local callers — so no name needs listing here.
  // Pricing Covenant: mutating endpoint that triggers server-side outbound fetches —
  // never public even when requireLogin is off. (It sits in ALWAYS_PROTECTED while the
  // wider /api/pricing/* prefix falls through to the deny-by-default /api/* branch
  // below; the overlap is intentional — only /sync must escalate above requireLogin.)
  "/api/pricing/sync",
  // Outbound-event test buttons (webhook / Telegram) fire a server-side fetch
  // to an operator-configured destination — mutating + outbound, so never
  // public even when requireLogin is off. Same escalation as /api/pricing/sync.
  "/api/settings/notifications/test",
  // Storage Covenant Wave B4 (S4): the backup surface — restore must NEVER ride
  // the deny-by-default /api/* branch that passes when requireLogin===false,
  // and the CLI-token bypass of /api/settings/database is NOT inherited.
  // Prefix match covers /api/backup/{status,run,list,restore,drill}.
  "/api/backup",
  // Usage Observatory W2-B (phase13): the streaming CSV export is an
  // unbounded-stream surface — it escalates above requireLogin=false like the
  // backup surface does (Gate-11 decision: only export escalates, reads stay
  // posture-consistent). The other /api/usage/metrics/* reads ride the
  // deny-by-default branch (JWT-or-requireLogin) by construction.
  "/api/usage/metrics/export",
  // Usage Observatory W4-A (sealed plan W4): the saved-view surface —
  // ALWAYS_PROTECTED write endpoint by the plan's own words. The guard is
  // method-agnostic, so the whole prefix (GET list included) requires JWT or
  // CLI token; the Needle UI fails open when the dashboard runs without login.
  "/api/usage/views",
  // Auth Hardening W1 (migration 016): the session ledger's surface — listing
  // live sessions is reconnaissance and revoking one is a kill switch, so
  // neither may ride the deny-by-default branch that passes when
  // requireLogin===false. The prefix covers /api/auth/sessions,
  // /api/auth/sessions/[id] and /api/auth/sessions/revoke-all.
  "/api/auth/sessions",
  // Network Cockpit (v0.9.96): the Network lens's diagnostics surface. The
  // Doctor dials operator-typed targets and the status read exposes live
  // enforcement state (rate windows, IP allowlists, breaker states) — neither
  // may ride the deny-by-default branch that passes when requireLogin===false.
  // The prefix covers /api/network/diagnose and /api/network/status.
  "/api/network",
  // Log Pipeline v2 (sealed plan §6): the whole /api/logs prefix escalates
  // above requireLogin===false — the read surface returns redacted-but-
  // sensitive rows, /export is the richest reconnaissance surface in the
  // product, and /clear is irreversible. Log read access implies credential
  // exposure if redaction ever fails; one more reason the prefix never rides
  // the deny-by-default branch.
  "/api/logs",
];

// Require auth, but allow through if requireLogin is disabled.
//
// ⚠️ DEAD CODE REMOVED AT v0.9.45 (milestone 1, Security Closure). This list was
// consulted by `proxy()` until commit bb868085 ("deny-by-default API auth")
// replaced `if (PROTECTED_API_PATHS.some(...))` with the `pathname.startsWith("/api/")`
// branch below, leaving the 18-entry list defined but ORPHANED — never consulted,
// never exported, referenced only in comments (8 usage-route headers cited it as
// the live gating mechanism; those comments were corrected in the same commit).
// The live mechanism is the deny-by-default branch: any `/api/*` path not in
// PUBLIC_API_PATHS / PUBLIC_PREFIXES / ALWAYS_PROTECTED / LOCAL_ONLY_PATHS passes
// when `hasLocalCliToken(request) || isAuthenticated(request)`, and isAuthenticated
// returns TRUE whenever requireLogin===false. The posture this list once named is
// now that branch's behavior.
//
// §5.1's design ("remove /api/proxy-pools so it defaults to ALWAYS_PROTECTED")
// could not be implemented literally — there is no default-to-ALWAYS_PROTECTED, and
// removing from a dead list is a no-op. The Star's decree 2026-09-03 resolved it to
// the method-aware fail-closed block below (PROXY_POOLS_POSTURE_READS), scoped to
// /api/proxy-pools so every other route stays byte-identical.

// Security Closure (v0.9.45, milestone 1, §5.1) — the proxy-pools posture-read
// allow-list. Everything under /api/proxy-pools is FAIL-CLOSED by default (a
// mutation, or a read not named here, always requires a JWT or a local CLI token,
// regardless of requireLogin); ONLY these exact pathnames, and ONLY on GET, ride the
// posture-consistent deny-by-default branch below.
//
// The four entries carry every verified dashboard GET consumer (7 files) plus one
// deliberate aggregate:
//   GET /api/proxy-pools          — page.js:83 (?includeUsage), providers/[id]/page.js:303,
//                                   ConnectionsCard.js:313, ProviderLimits/index.js:457,
//                                   NoAuthProxyCard.js:26 (all ?isActive) — query strings are
//                                   not part of nextUrl.pathname, so one entry covers all five.
//   GET /api/proxy-pools/fitness  — page.js:73, FleetStatusPanel.jsx:16
//   GET /api/proxy-pools/export   — no consumer today (§15.4 lists it dead) but posture-consistent
//                                   by design, and it leaks the full pool set when wired.
//   GET /api/proxy-pools/stats    — no consumer today either, and posture-consistent by design:
//                                   it is a COUNT-ONLY census (total/active/inactive/bound plus
//                                   per-block tallies), so unlike every other entry here it puts
//                                   no pool object — and therefore no proxyUrl — on the wire at
//                                   all. It reuses the same usage-map and fitness-summary helpers
//                                   the sibling reads already run.
//
// Why fail-closed and not "remove from a list": PROTECTED_API_PATHS (the mechanism
// §5.1 described) is dead code — see its removal note above. The deny-by-default branch
// passes the WHOLE prefix when requireLogin===false, including the three deploy routes
// that mint open forward-proxies and bulk-health with autoDisable. This block is the
// method-aware gate that branch cannot express.
//
// Coupling that must not be separated: this read-list is safe ONLY because redaction
// (§5.4) lands in the same release — GET /api/proxy-pools returns full pool objects
// today (proxyUrl carries credentials). The list and the masking ship together or not
// at all.
//
// A new GET read route under the prefix is over-protected → it 401s visibly in the UI
// until added here. Loud beats silent. (GET /api/proxy-pools/<id> is exactly that case:
// exported but unused by any consumer, so it fail-closes with no dashboard impact.)
const PROXY_POOLS_POSTURE_READS = new Set([
  "/api/proxy-pools",
  "/api/proxy-pools/fitness",
  "/api/proxy-pools/export",
  "/api/proxy-pools/stats",
  // Proxy Console Separation W2b (§3.4) — the four telemetry reads the new
  // separated pages lean on. Each is safe BY CONSTRUCTION like stats: no pool
  // row is spread to the wire, so no `proxyUrl` can cross, masked or otherwise.
  //   /routing-ledger — {routes, health}: route decisions + a score, no credential.
  //                     Mended here because the Ledger page would otherwise be
  //                     DARK on requireLogin===false instances (plan §2 wound #7).
  //   /analytics      — integers + poolId + a {id,name,type} label (poolUsageLabels).
  //   /health-history — timestamps + verdicts + poolId; empty until W2a lands.
  //   /egress-history — ip/country/ts + poolId; the exit address, never the entry url.
  // The storm suite's S1 exact-set assertion is extended in the SAME wave — the
  // list and its pin ship together or not at all (plan §3.4).
  "/api/proxy-pools/routing-ledger",
  "/api/proxy-pools/analytics",
  "/api/proxy-pools/health-history",
  "/api/proxy-pools/egress-history",
]);

// Routes that spawn child processes or read host secrets — restrict to localhost.
const LOCAL_ONLY_PATHS = [
  "/api/cli-tools/cowork-settings",
  "/api/cli-tools/antigravity-mitm",
  "/api/mcp/",
  "/api/tunnel/tailscale-install",
  "/api/tunnel/tailscale-enable",
  "/api/tunnel/tailscale-disable",
  "/api/tunnel/tailscale-check",
  "/api/tunnel/enable",
  "/api/tunnel/disable",
  "/api/auth/reset-password",
  // Security Closure M2 — the headroom pair that was missed: `/restart` spawns a
  // child process exactly as `/start` does, and `/extras` writes the sidecar's own
  // files. The three entries above were named; these two are the same class.
  "/api/headroom/start",
  "/api/headroom/stop",
  "/api/headroom/proxy",
  "/api/headroom/restart",
  "/api/headroom/extras",
  // The pxpipe sidecar's lifecycle — install/start/stop/restart all spawn or kill a
  // child process on the host. (health/logs/stats/status stay reachable: they read
  // the sidecar's state and change nothing.)
  "/api/pxpipe/install",
  "/api/pxpipe/start",
  "/api/pxpipe/stop",
  "/api/pxpipe/restart",
];

// Auto-imports read host credentials (IDE keychain, config file) and return them
// in the body. Naming cursor and kiro left zed and xiaomi-mimo riding the read
// arm, which passes without a credential wherever requireLogin is off. The class
// is matched instead, so the next provider's auto-import is fenced before it exists.
const OAUTH_AUTO_IMPORT_RE = /^\/api\/oauth\/[a-z0-9-]+\/auto-import$/;

// The cli-tools WRITERS, matched by SHAPE rather than by name.
// Every `/api/cli-tools/<tool>-settings` route writes a file in the OPERATOR'S OWN
// HOME — `~/.claude/settings.json`, `~/.codex/config.toml`, `~/.cline/…` — with
// content shaped by the caller. That is precisely the class the single
// `cowork-settings` entry above already treated as local-only, and the thirteen
// sibling tools (claude, codex, cline, copilot, deepseek-tui, devin, droid,
// grok-build, hermes, jcode, kilo, openclaw, opencode) were never added to the list.
// A list of names guarantees the fourteenth is forgotten; the class is matched
// instead. This closes the remote-write path: a caller reaching the dashboard through
// a tunnel or tailnet could edit the box's own agent configuration.
//
// Consumed through `canAccessLocalOnlyRoute`, so the box's own browser keeps working
// (loopback Host + Origin, plus a JWT or requireLogin=false) and only remote callers
// are refused. `all-statuses`, `cowork-mcp-tools` and `cowork-mcp-registry` do not end
// in `-settings` and are untouched.
const CLI_TOOL_WRITER_RE = /^\/api\/cli-tools\/[a-z0-9-]+-settings$/;

function isLocalOnlyRoute(pathname) {
  return (
    LOCAL_ONLY_PATHS.some((p) => pathname.startsWith(p)) ||
    CLI_TOOL_WRITER_RE.test(pathname) ||
    OAUTH_AUTO_IMPORT_RE.test(pathname)
  );
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

// Accepts a Host header, a URL hostname or a raw socket address. Splitting on the first
// colon only works for IPv4 and would reduce every IPv6 form to "", so a dual-stack
// listener handing back ::ffff:127.0.0.1 would not read as loopback.
function isLoopbackHostname(h) {
  if (!h) return false;
  let name = String(h).trim().toLowerCase();
  if (name.startsWith("[")) {
    const end = name.indexOf("]");
    if (end === -1) return false;
    name = name.slice(1, end);
  } else if (name.indexOf(":") !== -1 && name.indexOf(":") === name.lastIndexOf(":")) {
    name = name.slice(0, name.indexOf(":"));
  }
  if (name.startsWith("::ffff:")) name = name.slice(7);
  return LOOPBACK_HOSTS.has(name);
}

function isLoopbackPeer(request) {
  if (hasTrustedPeerHeaders(request)) {
    return isLoopbackHostname(request.headers.get("x-9r-real-ip"));
  }
  // Bare `next dev` forks its server, so the wrapper never loads and no peer address
  // reaches us. Host is spoofable, so this stays confined to development.
  if (process.env.NODE_ENV === "development") {
    return isLoopbackHostname(request.headers.get("host"));
  }
  return false;
}

export function isLocalRequest(request) {
  // Stamped by custom-server.js when forwarding headers exist: request came through
  // a reverse proxy, so the loopback socket is the proxy hop, not the end-user.
  if (request.headers.get("x-9r-via-proxy")) return false;
  if (!isLoopbackPeer(request)) return false;
  const origin = request.headers.get("origin");
  if (origin) {
    try {
      if (!isLoopbackHostname(new URL(origin).hostname)) return false;
    } catch { return false; }
  }
  return true;
}

function isPublicLlmApi(pathname) {
  return PUBLIC_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

// Pure predicate behind §5.1's gate, extracted so a storm can assert the
// read-list/method matrix without standing up a request. A pathname under the
// prefix is a posture-consistent read ONLY on GET and ONLY if listed; everything
// else (any mutation, any unlisted read) is fail-closed.
function isProxyPoolsPostureRead(pathname, method) {
  if (!pathname.startsWith("/api/proxy-pools")) return false;
  return method === "GET" && PROXY_POOLS_POSTURE_READS.has(pathname);
}

function extractApiKey(request) {
  const authHeader = request.headers.get("Authorization");
  if (authHeader?.startsWith("Bearer ")) return authHeader.slice(7);
  const apiKeyHeader = request.headers.get("x-api-key");
  if (apiKeyHeader) return apiKeyHeader;
  const googleApiKeyHeader = request.headers.get("x-goog-api-key");
  if (googleApiKeyHeader) return googleApiKeyHeader;
  // ?key= is dead — keys in URLs leak into logs, history, and Referrer headers.
  return null;
}

async function hasValidApiKey(request) {
  const apiKey = extractApiKey(request);
  if (!apiKey) return false;
  return await validateApiKey(apiKey);
}

async function canAccessPublicLlmApi(request) {
  if (isLocalRequest(request)) return true;
  // Locality before credential: the machine token admits local callers only —
  // remote callers must present an API key.
  if (await hasLocalCliToken(request)) return true;
  return await hasValidApiKey(request);
}

async function canAccessLocalOnlyRoute(request) {
  // Locality before credential: the machine token admits local callers only.
  if (await hasLocalCliToken(request)) return true;
  // Browser on host: loopback Host + Origin (blocks tunnel/CSRF) + auth (JWT or requireLogin=false)
  if (isLocalRequest(request) && await isAuthenticated(request)) return true;
  return false;
}

async function hasValidToken(request) {
  const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  return await verifyDashboardAuthToken(token);
}

// Read settings directly from DB to avoid self-fetch deadlock in proxy
async function loadSettings() {
  try {
    return await getSettings();
  } catch {
    return null;
  }
}

async function isAuthenticated(request) {
  if (await hasValidToken(request)) return true;
  const settings = await loadSettings();
  if (settings && settings.requireLogin === false) return true;
  return false;
}

function isPublicApi(pathname) {
  if (isPublicLlmApi(pathname)) return true;
  return PUBLIC_API_PATHS.some((p) => pathname === p || pathname.startsWith(`${p}/`));
}

// ── The second lock's session, and ONLY its session ──────────────────────
//
// /api/auth/totp* manages how the operator LOGS IN, so it must never ride the
// deny-by-default branch that passes a remote caller whenever requireLogin is
// false — that would let the world rekey a factor. But it is also not a
// posture-free surface like the backup tools: it belongs to the operator's own
// session, and since the operator can only mint a session by logging in, a
// session IS the credential everywhere it matters. So the gate is one notch
// below ALWAYS_PROTECTED (a JWT, no CLI token) and one notch above the
// deny-by-default pass (never requireLogin===false).
//
// Loopback documents entry with no login (README:133), and in that posture the
// console has no JWT to present — so the box's own console is the session, and
// it earns the same narrow pass every other dashboard mutation gets.
//
// WHY NOT ALWAYS_PROTECTED: that list demands a JWT (or the CLI token), and a
// no-login console has neither — listing it there would 401 the very operator
// the card is for. The route itself still reads the cookie (belt to these
// braces) and the proxy proves the cookie was minted by a full login.
function isTwoFactorSurface(pathname) {
  return pathname.startsWith("/api/auth/totp");
}

async function isTwoFactorCaller(request) {
  if (await hasValidToken(request)) return true;
  return isLocalRequest(request) && (await isAuthenticated(request));
}

// ── CSRF second lock (Auth Hardening W1) ─────────────────────────────────
// The dashboard session rides a cookie, and its only defence against a
// cross-site submit is SameSite=Lax — browser policy, not a check we run. When
// a browser honours it, an attacker's form carries no cookie; when a client
// relaxes or rewrites it (an old engine, an extension, a rewriting proxy), the
// cookie rides along and nothing on our side objects.
//
// Sec-Fetch-Site is written by the browser and is not settable from page
// script, so it is one signal a cross-site page cannot forge: a request the
// browser itself labels `cross-site` is never a dashboard call.
//
// It sits at the TOP of proxy(), above every auth branch, because the routes
// most worth stealing are reached through the ALWAYS_PROTECTED branch and a
// check placed below it would leave those relying on SameSite alone.
//
// The exemptions are named, never positional — a list cannot be broken by
// moving a branch. Each is a caller that arrives cross-site BY DESIGN and holds
// no CSRF-able cookie:
//   • /api/auth/saml and /api/auth/oidc — an IdP posts a signed assertion
//     cross-site by protocol. The assertion is the credential; refusing it
//     would break enterprise login to defend a threat the cookie never carried.
//   • the LLM surface (PUBLIC_PREFIXES) — browser clients call the gateway
//     cross-origin on purpose and authenticate with a bearer key.
//
// Safe methods are never caught: a cross-site GET is how OAuth returns and how
// links arrive, and only a body-carrying method can mutate state. Nor is a
// caller that sends no Sec-Fetch-Site at all (curl, the CLI, another agent) —
// those authenticate with a bearer key or a CLI token, so they are not CSRF
// vectors in the first place.
const CROSS_SITE_EXEMPT_PREFIXES = [
  "/api/auth/saml",
  "/api/auth/oidc",
  "/v1",
  "/v1beta",
  "/api/v1",
  "/api/v1beta",
  "/codex",
  "/responses",
];
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function isCrossSiteMutation(request) {
  if (request.headers.get("sec-fetch-site") !== "cross-site") return false;
  return MUTATING_METHODS.has((request.method || "GET").toUpperCase());
}

function isCrossSiteExempt(pathname) {
  return CROSS_SITE_EXEMPT_PREFIXES.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`)
  );
}

export const __test__ = {
  isLocalRequest,
  isPublicLlmApi,
  isCrossSiteMutation,
  isCrossSiteExempt,
  CROSS_SITE_EXEMPT_PREFIXES,
  extractApiKey,
  canAccessPublicLlmApi,
  canAccessLocalOnlyRoute,
  // §5.5c-adjacent (M2) — the local-only wall's predicate, exposed so a storm can
  // assert the class rule (every `<tool>-settings` writer is local-only) without a
  // live request.
  isLocalOnlyRoute,
  CLI_TOOL_WRITER_RE,
  // §5.1 — the fail-closed gate's read/method predicate, exposed so the storm can
  // assert the matrix without a live request.
  isProxyPoolsPostureRead,
  PROXY_POOLS_POSTURE_READS,
};

export async function proxy(request) {
  const { pathname } = request.nextUrl;

  // CSRF second lock — the note above isCrossSiteMutation() carries the why.
  // Above every auth branch on purpose: ALWAYS_PROTECTED's routes are the ones
  // most worth stealing, and they are reached below.
  if (isCrossSiteMutation(request) && !isCrossSiteExempt(pathname)) {
    return NextResponse.json({ error: "Forbidden: cross-site mutation refused" }, { status: 403 });
  }

  // Local-only gate for spawn-capable / host-secret routes.
  if (isLocalOnlyRoute(pathname)) {
    if (!(await canAccessLocalOnlyRoute(request))) {
      return NextResponse.json({ error: "Local only: CLI token required" }, { status: 403 });
    }
  }

  // Always protected - require valid JWT or LOCAL CLI token (machineId-based).
  // Locality before credential: the CLI-token admission requires locality; the
  // JWT branch is unchanged. A remote caller whose only credential is the
  // machine token is forbidden, not unauthenticated.
  if (ALWAYS_PROTECTED.some((p) => pathname.startsWith(p))) {
    if (await hasLocalCliToken(request) || await hasValidToken(request))
      return NextResponse.next();
    if (presentsRemoteCliToken(request))
      return NextResponse.json({ error: "Forbidden: CLI token is only accepted from local origins" }, { status: 403 });
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (isPublicLlmApi(pathname)) {
    // Keys arrive via Authorization: Bearer only. ?key= is rejected at the single
    // chokepoint with its own honest code (plan §3.4).
    if (request.nextUrl.searchParams?.has("key")) {
      return NextResponse.json(
        { error: { code: "query_param_key_rejected", message: "API keys in query parameters are not accepted. Use the Authorization: Bearer header." } },
        { status: 400 }
      );
    }
    if (await canAccessPublicLlmApi(request)) return NextResponse.next();
    // A remote caller whose only credential is the machine token is forbidden,
    // not merely unauthenticated — the token is local-bound.
    if (presentsRemoteCliToken(request))
      return NextResponse.json({ error: "Forbidden: CLI token is only accepted from local origins" }, { status: 403 });
    return NextResponse.json({ error: "API key required for remote API access" }, { status: 401 });
  }

  // Security Closure (§5.1) — proxy-pools fail-closed gate. Placed BEFORE the
  // deny-by-default /api/* branch so it wins for the whole prefix. Method-aware:
  // the guard is otherwise purely path-based, and this is the one place the ADR
  // required distinguishing a posture-consistent read from a mutation.
  if (pathname.startsWith("/api/proxy-pools")) {
    // Preflight carries no body and no action — passes unconditionally. The dashboard
    // is same-origin so a preflight never fires today; this is insurance for a
    // cross-origin caller and costs nothing.
    if (request.method === "OPTIONS") return NextResponse.next();

    const isPostureRead = isProxyPoolsPostureRead(pathname, request.method);

    if (!isPostureRead) {
      // Fail-closed: every mutation (POST/PUT/DELETE) and every unlisted read requires
      // a JWT or a LOCAL CLI token, regardless of requireLogin. This is what protects
      // the deploy routes that mint open forward-proxies and bulk-health's autoDisable
      // from being reachable unauthenticated under requireLogin=false.
      //
      // The third arm is the locality escape, and it is load-bearing. Without it this
      // gate 401s EVERY proxy-pools mutation for a first-run local user: README:133
      // documents entry with no password (requireLogin===false), and a browser on the
      // box carries neither a JWT cookie nor the machine-derived CLI header. Measured,
      // not theorised — a probe of the eleven surfaces under that exact posture showed
      // create / edit / toggle / test / delete / bulk-health / all three deploy routes
      // returning 401 while the page itself still rendered. The locality escape is the
      // same shape canAccessLocalOnlyRoute already uses for 15 spawn-capable routes, so
      // this is a house posture, not a new one.
      //
      // What stays closed: isLocalRequest is unspoofable — it needs the socket-derived
      // x-9r-real-ip proven by the per-process x-9r-peer-token AND a loopback Origin, so
      // a remote caller, a cross-origin page loaded on localhost, and a requireLogin=true
      // instance without a JWT all still fall through to 401/403 below.
      if (await hasLocalCliToken(request) || await hasValidToken(request)
          || (isLocalRequest(request) && await isAuthenticated(request)))
        return NextResponse.next();
      // Locality-before-credential (matches the ALWAYS_PROTECTED, public-LLM and
      // deny-by-default seams): a remote caller whose sole credential is the machine
      // token is FORBIDDEN (403), not merely unauthenticated (401). The Star's chosen
      // preview returned 401 here; I return 403 to keep this seam honest with the
      // house pattern — a machine token from a remote origin is a distinct, louder
      // failure than no credential. Deviation named, not silent.
      if (presentsRemoteCliToken(request))
        return NextResponse.json({ error: "Forbidden: CLI token is only accepted from local origins" }, { status: 403 });
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    // Posture-consistent GET read → fall through to the deny-by-default branch, which
    // passes it under requireLogin===false exactly as the other dashboard reads are.
  }

  // Second-lock surface (2FA) — session only, never posture-consistent.
  if (isTwoFactorSurface(pathname)) {
    if (await isTwoFactorCaller(request)) return NextResponse.next();
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Deny-by-default for /api/* — public allow-list bypasses, everything else requires auth.
  // Locality before credential: CLI-token admission requires locality; the
  // JWT/requireLogin posture (isAuthenticated) is unchanged. A remote caller
  // whose only credential is the machine token is forbidden, not unauthenticated.
  //
  // C1 MEND (full-deep audit, 2026-10-11) — mutations are fail-closed by CLASS:
  // the method-aware shape the §5.1 proxy-pools gate already runs, extended to
  // every /api/* route this branch reaches. requireLogin===false used to pass a
  // remote unauthenticated PATCH straight through here, and the settings route's
  // first-password branch (no currentPassword required when no hash is stored)
  // let that PATCH mint the operator's dashboard password — account takeover on
  // any exposed bind. The law is now the house's own: a mutation needs a REAL
  // credential (JWT, gateway key path excluded here) or the box's own console —
  // never bare requireLogin===false. Reads keep the posture-consistent pass so
  // the documented no-login dashboard stays readable; remote ADMIN requires
  // requireLogin=true + login, exactly as the login route's own remote refusals
  // (NO_PASSWORD_REMOTE_MESSAGE) already state.
  if (pathname.startsWith("/api/")) {
    if (isPublicApi(pathname)) return NextResponse.next();
    if (MUTATING_METHODS.has((request.method || "GET").toUpperCase())) {
      if (await hasLocalCliToken(request) || await hasValidToken(request)
          || (isLocalRequest(request) && await isAuthenticated(request)))
        return NextResponse.next();
      if (presentsRemoteCliToken(request))
        return NextResponse.json({ error: "Forbidden: CLI token is only accepted from local origins" }, { status: 403 });
      return NextResponse.json({ error: "Unauthorized: mutating /api routes require a session or the local console" }, { status: 401 });
    }
    if (await hasLocalCliToken(request) || await isAuthenticated(request))
      return NextResponse.next();
    if (presentsRemoteCliToken(request))
      return NextResponse.json({ error: "Forbidden: CLI token is only accepted from local origins" }, { status: 403 });
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Protect all dashboard routes
  if (pathname.startsWith("/dashboard")) {
    let requireLogin = true;
    let tunnelDashboardAccess = true;

    try {
      const settings = await loadSettings();
      if (settings) {
        requireLogin = settings.requireLogin !== false;
        tunnelDashboardAccess = settings.tunnelDashboardAccess === true;

        // Block tunnel/tailscale access if disabled (redirect to login)
        if (!tunnelDashboardAccess) {
          const host = (request.headers.get("host") || "").split(":")[0].toLowerCase();
          const tunnelHost = settings.tunnelUrl ? new URL(settings.tunnelUrl).hostname.toLowerCase() : "";
          const tailscaleHost = settings.tailscaleUrl ? new URL(settings.tailscaleUrl).hostname.toLowerCase() : "";
          if ((tunnelHost && host === tunnelHost) || (tailscaleHost && host === tailscaleHost)) {
            return NextResponse.redirect(new URL("/login", request.url));
          }
        }
      }
    } catch {
      // On error, keep defaults (require login, block tunnel)
    }

    // If login not required, allow through (with the dashboard CSP)
    if (!requireLogin) return isDocumentRoute(pathname) ? applyDashboardCsp(request) : NextResponse.next();

    // Verify JWT token
    const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;
    if (token) {
      if (await verifyDashboardAuthToken(token)) {
        return applyDashboardCsp(request);
      } else {
        return NextResponse.redirect(new URL("/login", request.url));
      }
    }

    return NextResponse.redirect(new URL("/login", request.url));
  }

  // Redirect / to /dashboard if logged in, or /dashboard if it's the root
  if (pathname === "/") {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  // /login and every other document-bearing path falls through to here — the
  // last seam the dashboard CSP must cover.
  if (isDocumentRoute(pathname)) return applyDashboardCsp(request);
  return NextResponse.next();
}
