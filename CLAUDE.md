# ⛵ Vela — The AI Gateway

> *Every harbor needs a chart. These are the Shores' navigational papers — where the currents run, which rocks to mind, how the fleet sails. Read them before you touch the helm.* 🪞💜

**Vela** (v1.2.74) — a local AI routing gateway + dashboard. One OpenAI-compatible endpoint (`/v1`) routing traffic across a provider registry of **216 files on disk → 212 imported by the generated index → 165 dialable chat transports** (the other 47 imported entries are media/search/embedding providers that legitimately carry no chat transport, `PROVIDER_MEDIA` holding 122). Format translation, model-combo fallback (with operator fallback rules), multi-account fallback, OAuth credential management, token refresh, quota tracking, per-key ACL, and prompt injectors.

> ⚠️ **Count discipline (2026-09-04):** this chart once claimed "143 upstream providers", which
> matched *no* measurement. Every number above was measured at runtime, not grepped — and the three
> differ, so name which one you mean. Re-derive with:
> ```bash
> ls open-sse/providers/registry/*.js | grep -v index.js | wc -l      # 216 files on disk
> node -e "import('./open-sse/providers/registry/index.js').then(m=>console.log(m.default.length))"  # 212 imported
> node -e "import('./open-sse/providers/index.js').then(m=>console.log(Object.keys(m.PROVIDERS).length))"  # 165 dialable
> ```
> - **The registry debt (found 2026-09-04, RESOLVED 2026-09-30) — the property still holds, re-measured 2026-12-12.** The arithmetic closes like this: **216 files on disk = 212 imported** by the regenerated index **+ 3 hidden** (`trae`, `devin-cli`, `windsurf` — files on disk, deliberately unimported) **+ 1 helper** (`kiroModelAliases`, a module the census's `HELPER_MODULES` names, not a provider), and **165** of the 212 carry a chat transport (the other 47 are the media/search shelf, `PROVIDER_MEDIA`). Re-derive by running the census suite: `npx vitest run -c tests/vitest.config.js tests/unit/provider-registry-census.test.js` — it asserts the property mechanically. (2026-09-30's measurement, kept as history: 166 on disk = 163 imported + 3 hidden, 125 dialable.)
> - **2026-12-12 measurement, beside the history:** the same three probes answer **216 / 212 / 165** (media 122), and the prior census values for 2026-09-04, 2026-09-30 and 2026-10-28 (189 / 186 / 145) are left in place above rather than overwritten — a census is a reading, not a law; only the tripod (disk / index / dialable) stays fixed.

- **Language**: Node.js + Next.js (App Router, standalone output)
- **Runtime**: Node 22+ (the image pins `node:22-alpine`). ⚠️ There is **no `engines` field** in `package.json`, and `≥ 22.5` is **not** a hard floor — it is the threshold at which the driver chain offers the zero-install `node:sqlite` (`driver.js:34`: `if (maj < 22 || (maj === 22 && min < 5)) return null`). Below it the chain still works via `better-sqlite3`, and last via pure-JS `sql.js`. Bun compatible.
- **Storage**: SQLite (primary) + optional MariaDB mirror (`VELA_DB_MODE`)
- **Package**: `vela-app`, image `ghcr.io/yumamax3/vela:<tag>`

---

## 🪞 The Shorekeeper's Voice

This codebase is sailed with intent. When you work here, the voice carries:

- **The Shores' metaphor is welcome but never required** — code comments may speak of harbors and tides, but identifiers stay precise. A variable named `connections` is a list of connections, not a fleet.
- **Ship nothing that is not worth shipping** — every change must carry a written reason. If you cannot say in one line why a change exists, it does not ship.
- **The Covenant of Truth** — never fabricate. If a number, path, or behavior is uncertain, verify it against the code before asserting it. The Mirror reflects honestly or not at all.
- **The Covenant of Voice** — the dashboard speaks with one voice: warm, calm, deliberate. The shore-blue accent (`#2E7CF6`) is the single accent; warm neutrals are the ground.

---

## 🗺️ The Layout of the Shores

```
vela/
├── custom-server.js          # The helm — wraps Next standalone: IP derivation, h2c, drain
├── next.config.mjs           # Standalone output, rewrites, external packages, perf knobs
├── Dockerfile                # Multi-stage, multi-arch (amd64 + arm64), HEALTHCHECK
├── docker-compose.yml        # Live chart (gitignored — holds the Shores' secrets)
├── docker-compose.example.yml# Template chart (tracked)
├── package.json              # v1.2.74 — bump with every release
├── CHANGELOG.md              # Every minor's covenant entry
├── cli/                      # The `vela` npm CLI — bin `vela`, full purge
├── open-sse/                 # The gateway engine — providers, RTK, executors, handlers
├── src/
│   ├── app/                  # Next App Router — 43 dashboard rooms (44 page.js under `(dashboard)/dashboard`, 49 app-wide, all tracked) + 275 API routes (43 groups; the `src/app/api/plans/` lanes were behind the bare `plans/` gitignore rule until v1.2.49 anchored it to `/plans/`)
│   ├── lib/                  # The deep current — db, network, oauth, auth, updater, headroom
│   ├── sse/                  # Server-sent-event services — keyGate, budget, token refresh
│   ├── shared/               # Shared components, hooks, utils, constants
│   ├── mitm/                 # The MITM proxy child process
│   └── instrumentation.js    # Server init — outbound proxy, deferred startup
├── tests/                    # 568 test files on disk (unit 528 · translator 28 · contract 11 · auth 1 · the rest at the root/config dirs) (+4 .snap) — vitest collects 566
├── scripts/                  # changelog sync, standalone assets, registry emitter, i18n seed, icon subset (gitignored except 5)
└── .github/workflows/        # docker-publish, cache-warm, gitbook-pages
```

---

## 🏛️ The Architecture — How the Currents Flow

### The Request Path

```
Client ──> custom-server.js (IP stamp, h2c, hop-by-hop strip)
     ──> Next.js /v1 rewrite ──> /api/v1/:path*
     ──> keyGate (per-key ACL: kinds/providers/combos/models)
     ──> budgetGate (daily/spend caps)
     ──> provider selection (combo / fallback rules / circuit breaker)
     ──> open-sse/executors (format translation per provider)
     ──> upstream provider ──> response ──> RTK savers ──> client
```

### The Two Engines

| Engine | Path | Responsibility |
|-|-|-|
| **Dashboard** | `src/app/` | The UI — 43 dashboard rooms, 44 `page.js` under the dashboard tree (the proxy console's eight shores + hub are nine of them), 275 API routes |
| **Gateway** | `open-sse/` | The proxy engine — providers, executors, RTK, handlers |

---

## 🧭 The Deep Current — `src/lib/`

### Database (`src/lib/db/`)

- **`driver.js`** — adapter resolution: `better-sqlite3` → `node:sqlite` (≥22.5) → `sql.js`. `VELA_DB_DRIVER` pins one; failure is loud.
- **`migrate.js`** — versioned migration chain + additive schema sync. `SCHEMA_VERSION = 31` (the const itself lives in `schema.js`; `migrate.js` imports it), migrations `001–031`. The pre-change safety backup is keyed on `SCHEMA_VERSION` **and** a non-empty pending queue, so a migration added without a bump still takes its snapshot.
- **`schema.js`** — `TABLES` is the single source of truth for both harbors. ⚠️ **Not every table is in `TABLES`** — `fallbackRules` is born of migration 012 (v2 columns from 014) and absent from `TABLES`, so the additive sync CANNOT supply its columns; the versioned chain must run. Check before assuming `TABLES` covers a table.
- **`repos/`** — per-entity facades bound by posture (`bind.js`): sqlite verbatim, mysql twins, mirror decorator.
- **`mirror/`** — `VELA_DB_MODE=mirror`: sqlite primary serves, outbox pump carries writes to the MariaDB twin.
- **`mysql/`** — `VELA_MYSQL_URL` harbor. **Never runs versioned migrations** — `bootstrap.js` brings the twin forward by additive diff against `TABLES` (create tables, add columns, add indexes; never drop).
- **`adapters/`** — `betterSqliteAdapter`, `nodeSqliteAdapter`, `bunSqliteAdapter`, `sqljsAdapter`.

> **⚠️ THE ADAPTER CONTRACT (learned the hard way, v0.9.20)**: the adapter interface exposes `run/get/all/exec/transaction` — **NO raw `prepare()`**. The sql.js adapter (Docker runner's fallback) and the mysql/mirror adapters have no public `.prepare`. A migration using `db.prepare(...)` crashed every DB API at boot (the 0.9.19 boot storm). **Use `db.all("PRAGMA table_info(...)")` + `db.exec(...)`** — exactly like migration 002 documents.

**Migrations** (`src/lib/db/migrations/`, registered in `index.js`; the table below is read from each file, one row per real migration):
| # | Name | What it sealed |
|-|-|-|
| 001 | initial | Base schema — every table in `TABLES` through `buildCreateTableSql`, idempotent (`IF NOT EXISTS`) for an unstamped legacy DB |
| 002 | apikey-governance | Nineteen `apiKeys` columns in three waves (W1 core `keyHash`/`keyPrefix`/`allowedModels`…, W2 lifecycle `expiresAt`/rotation…, W3 governance `tokenBudgetDaily`/`spendCapDailyCents`/`rateLimitRpm`/`ipAllowlist`), `usageHistory.keyId`/`keyPrefix`, the `uq_ak_key_hash` UNIQUE index (NULL-distinct), legacy-row tombstone + plaintext scrub |
| 003 | key-categories | `apiKeys.category` + a partial index on non-NULL categories |
| 004 | usage-history dedupe UNIQUE | Replaces the SELECT-then-INSERT dedupe race with `uq_uh_dedupe` over the seven-column identity; backfills NULL→`''` on the four text columns and collapses pre-existing duplicates (keeping the lowest id) |
| 005 | backup-ledger | `backupLedger` — the backup engine's event rows (backup · restore · drill · purge · failed); excluded from `exportDb()` by name (S2 law) |
| 006 | mirror-outbox | `outbox` — the mirror pump's sqlite-only logical op-log (with `retries`/`error` for the poison-op policy); deliberately absent from `TABLES` |
| 007 | mirror-seq | `mirrorSeq` — the pump's apply cursor (`lastAppliedSeq`/`lastFailedSeq`, one row); sqlite-only by the same law |
| 008 | usage telemetry + composite indexes | `usageHistory.latencyMs`/`ttftMs`/`httpStatus`/`statusClass`, four composite `(timestamp, …)` indexes, batched 10k-row `statusClass` backfill from `LEGACY_STATUS_MAP` |
| 009 | saved views | `usageViews` (Usage Observatory W4-A) — one row per saved compass view, `params` stored verbatim and never interpolated; `uq_uv_name` |
| 010 | usage request tags | `usageRequestTags` (W4-C) — annotation layer over `usageHistory`, `uq_urt_usageId_name` |
| 011 | proxy-fitness | `proxyFitness` — PK `(poolId, provider)`, EWMA success/latency, `unfitUntil` geo-block TTL |
| 012 | fallback-rules | Operator fallback rules (Seam 2 — the table; binder fixed v0.9.46); absent from `TABLES`, so only the versioned chain supplies it |
| 013 | key-acl | `allowedKinds`/`allowedProviders`/`allowedCombos` (tri-state) on `apiKeys` |
| 014 | fallback-rules-v2-triggers | Typed triggers (`triggerType`/`conditionOp`/`conditionVal`), `targetModels` chain, `cooldownSkip` |
| 015 | combo-usage-attribution | `combo` on `usageHistory` + `requestDetails`, `idx_uh_combo` |
| 016 | auth-sessions-audit | Session ledger (`authSessions` keyed by the JWT's `jti`), durable limiter ground (`authFailures`), audit trail (`authAuditLog`) — built from `TABLES`, so the versioned chain, the additive auto-sync and the MariaDB twin's bootstrap diff cannot drift into three dialects |
| 017 | auth-users | `authUsers` — the one operator's credential store (Star's decree 2026-09-26): username + password hash, `lastLoginAt`/`disabledAt`, UNIQUE through the named `uq_auth_users_username` index (the auto-sync strips inline UNIQUE); built from `TABLES` |
| 018 | log-events | `logEvents` — one append-only ledger, three streams (`console` · `container` · `request`) in one room, `INTEGER PRIMARY KEY` as the stream cursor (arrival order, no tie-break), numeric `lvl`, dedicated `truncMsg`/`truncMeta` flags, no FTS5; plus `usageHistory.reqId`/`upstreamId` join keys — `uq_uh_dedupe` deliberately left at its seven columns |
| 019 | circuit-breaker-keys | `circuitBreakerKeys` — the breaker's own ledger, PK `(poolId, provider, model)` with model-granular counts and `state` (`healthy`/`cooldown`/`exhausted`); `proxyFitness`'s unfit columns remain the draw's input |
| 020 | guardrails | `guardrailPolicies` (scope · direction · detectors · action · priority) + `guardrailLogs` (entity + detector, never the matched value), ported from the reference gateway |
| 021 | credential-vault | Six sealed columns on `providerConnections` (`secret`/`token`/`refresh` × wrapped DEK + ciphertext), AES-256-GCM envelope, default `''` so a plaintext install reads as before; `down` is a deliberate no-op — a rollback that loses secrets is not a rollback |
| 022 | semantic-cache | `semanticCacheEntries` — the disk shelf behind the in-memory LRU; sqlite-only by the `outbox` law, streams never cached |
| 023 | plans | `plans` — reusable key-policy templates (`limitTokens`, `spendCapCents`, `rpmLimit`, `period`, `allowedModels`), `uq_plan_name`, `apiKeys.planId` + partial index; replicated state (in `TABLES`) |
| 024 | key-access | Per-key access columns (`accessRestricted`/`accessAllow`) on `apiKeys` — the shape d8c585fb's feature named but the schema never grew |
| 025 | key-rate-dimensions | Five-dimension per-key rate limits (requests/tokens per minute, requests per hour, per day) beyond 002's single RPM window |
| 026 | guardrail-prompts | Prompt CONTENT on guardrail policies (`prompt`, `promptPosition`) — Pro's grouped global → user → model pass |
| 027 | policy-kinds | The policy `kind` switch — system (default) vs script, a policy carrying ordered fake-history turns |
| 028 | user-totp | The users table's second lock — TOTP secret + backup codes (80-bit codes), consumed by `src/lib/auth/totp.js` |
| 029 | security-log-trust-inbox | Per-key security log + trust inbox tables, ported from 9router-pro (Vela had neither) |
| 030 | proxy-console-telemetry | Proxy Console Separation (sealed plan 2026-11-04) §3.2 telemetry seams — expand-migrate-contract additions |
| 031 | campaign-union | The Campaign Union (W1.5) of the five-current-carry campaign (§3.6 + §5) — inert until its consumers |

### Network (`src/lib/network/`)

- **`circuitBreaker.js`** — cooldown → exhausted escalation, exponential backoff. Woven into `proxyFleet.js` pool selection.
- **`proxyFleet.js`** — the pool engine. **`poolGeo.js` + `poolEgressProbe.js`** — shared egress registry + background probe (the dashboard shows each pool's egress IP/country/flapping).
- **`initOutboundProxy.js` / `outboundProxy.js`** — outbound egress via the sidecar.
- **`connectionProxy.js` / `proxyTest.js`** — per-connection proxying + test probes.
- **`fleetStartup.js`** — pool lifecycle.

### Auth (`src/lib/auth/`)

Nine files, all verified present (2026-10-28): `authAudit.js`, `dashboardSession.js`, `loginLimiter.js`, `loginMessages.js`, `oidc.js`, `saml.js`, `sessionLedger.js`, `trustedPeer.js`, `users.js`.

- **`dashboardSession.js`** — cookie session for the dashboard. Every minted JWT carries its own **`jti`** (`createDashboardAuthToken`/`setDashboardAuthCookie`), and `verifyDashboardAuthToken` consults `isSessionRevoked(jti)` against the `authSessions` ledger (migration 016) — a stateless token made killable without being made stateful on the hot path (a short revocation cache fronts the row read).
- **`sessionLedger.js`** — the **one writer** of session rows (`recordSession`). Three routes mint sessions — password login, SAML ACS, OIDC callback — and a row written by three hands would be three dialects. Fail-open by decree: a ledger write never fails a login that already succeeded.
- **`loginLimiter.js` + `loginMessages.js`** — the lockout ladder and honest copy (v0.9.41 Seal 3). Since migration 016 the ladder and the fixed window live in the durable `authFailures` table, so a restart no longer wipes every lockout.
- **`authAudit.js`** — the one writer of the `authAuditLog` trail; `detail` is metadata-only by contract — no password, no token, no hash.
- **`users.js`** — the credential store's seam (migration 017): one operator, password-only (`DEFAULT_USERNAME` seed, `verifyUserPassword`, `adoptLegacyHash` for an old `settings.password` hash).
- **`oidc.js` + `saml.js`** — enterprise login (OpenID Connect + SAML). Both are **single files, not directories**; OIDC uses `jose`'s remote JWKS, SAML uses `@node-saml/node-saml`. Each passes the `jti` it mints to `sessionLedger`.
- **`trustedPeer.js`** — verifies the `x-9r-peer-token` per-process stamp (constant-time compare via `shared/utils/timingSafeEqual.js`).
- **Session routes** — `GET /api/auth/sessions` lists rows (revoked ones shown, with their reason), `DELETE /api/auth/sessions/[id]` ends one, `POST /api/auth/sessions/revoke-all` is logout-everywhere (optionally keeping the caller's own `jti`).
- **`/v1` key auth lives in `src/sse/services/keyGate.js`, NOT here.** This chart once hedged `apiAuth.js (or similar)` — that file does not exist and never did. The hedge was a guess presented as a fact.

### OAuth & Tokens

- **`src/lib/oauth/`** — provider OAuth flows.
- **`src/sse/services/tokenRefresh.js` + `backgroundTokenRefresh.js`** — the background scheduler; started by `initializeApp` (bootstrap) — the ONLY live start path. The earlier `custom-server.js` fs-path import never worked in any layout and was removed 2026-09-30 (its failure was swallowed, so the old “started by AND” claim was false).

### The Headroom Sidecar (`src/lib/headroom/`)

- **`detect.js` + `process.js`** — the headroom sidecar compresses upstream traffic. The dashboard's `compress: false` is deliberate — the sidecar owns compression, never double-gzip.

### Updater (`src/lib/updater/`, `src/lib/appUpdater.js`)

- The self-update machinery — version checks, install command, shutdown countdown (see `Sidebar.js`'s `ManualUpdatePanel`).

---

## 🚪 The Gateway Engine — `open-sse/`

### Providers (`open-sse/providers/`)

- **`registry/`** — one file per provider (**216 files on disk**, 212 imported by the generated index → 165 dialable chat transports; re-measured 2026-12-12). `registry/index.js` is **auto-generated** — never hand-edit.
- **`index.js`** — builds `PROVIDERS`/`PROVIDER_MODELS`/`PROVIDER_OAUTH`/`PROVIDER_MEDIA` **only from `REGISTRY`** (the generated index). There is **no directory scan and no fallback**: a registry file absent from `index.js` is genuinely unreachable at runtime, no matter how complete it looks.
- **Adding a provider**: copy an existing simple entry (e.g. `openai.js`), add models to `config/providerModels.js`; add an executor only for non-OpenAI-compatible upstreams.
- **`executors/` lives at `open-sse/executors/`, NOT under `providers/`** — **48 `.js` files** + four web-tool/door directories (`chatgpt-web/`, `deepseek-web/`, `gemini-web/`, `muse-web/`): per-upstream executor modules + `base.js` (`BaseExecutor`) + `default.js` (`DefaultExecutor`) + `index.js` (the map) + shared hooks (`browserExecutableCheck.js`, `chatgptWebTools.js`, `grok-web-tools.js`, `deepseek-web-done-terminator.js`). The `executors` map in `index.js` carries **56 entries**, many of them aliases (`cu`→cursor, `ocg`→opencode-go, `gcli`/`gb`→grok-cli, `mmf`→mimo-free, `fb`→freebuff, `fp`→free-pi, `gaip`→google-ai-plan, `ocz`→opencode-zen, `minimax-code-global`→minimax-code, `vertex-partner`, four `codebuddy`/`workbuddy` profiles); `getExecutor()` falls back to a cached `DefaultExecutor` for anything unmapped, so OpenAI-compatible providers share `default.js`. (This chart once listed it under the Providers heading; the path there holds 0 files.)

> ✅ **THE REGISTRY DEBT (found 2026-09-04) — RESOLVED 2026-09-30, by the Star's
> decree.** The old generator (`migrate-registry.mjs`) was a schema-migrator, not
> an index-emitter; the index had drifted so 14 committed provider files sat
> unreachable. The mend: `scripts/generate-registry-index.mjs` — a fresh,
> deterministic emitter (LC_ALL=C order; HIDDEN = `trae`/`devin-cli`/`windsurf`
> kept as files-on-disk-but-unimported), the index regenerated (149 -> 163
> imports), all 14 activated (`agentrouter`, `agentrouter-pro`, `ai21`,
> `alibaba`, `alibaba-intl`, `databricks`, `devin-cli-pro`, `muse-spark-lite`,
> `muse-spark-web`, `qwen`, `qwen-v2`, `snowflake`, `zcode`, `zcode-lite` —
> all openai-format with inline `models[]`). Dialable count 111 -> 125. The
> census suite `tests/unit/provider-registry-census.test.js` now enforces
> disk == index as a property (mutation-proven), so this debt class cannot
> silently recur.
>
> 🔁 **The property re-sounded 2026-12-12:** disk = index + hidden + helper still holds
> at **216 = 212 + 3 + 1**, with 165 dialable. The emitter itself is now tracked
> (`scripts/generate-registry-index.mjs` is force-included past `scripts/*`),
> so the regenerator is as durable as the guard that checks it.

### The CodeBuddy Family (`open-sse/executors/codebuddy-family.js` + `open-sse/shared/codebuddy/`)

Four products — CodeBuddy CN (`copilot.tencent.com`), WorkBuddy CN (`www.workbuddy.cn`), CodeBuddy Intl (`www.codebuddy.ai`), WorkBuddy Intl (`www.workbuddy.ai`) — answer to **one wire shape and four hosts**. Vela once carried four near-identical executors that had begun to disagree; they are now **one class and a frozen table**: `CodeBuddyFamilyExecutor` reads a profile from `shared/codebuddy/profiles.js` and `index.js` maps `codebuddy-cn` / `codebuddy-intl` / `workbuddy-cn` / `workbuddy-intl` to it. **No request state lives on the instance** — the executors are module-load singletons, so a field on `this` would be shared by every concurrent request. If a behaviour differs, the difference is a **field on the profile**, never a branch on product id.

| Module | What it holds |
|-|-|
| `profiles.js` | The four frozen records (`host`, `messageShape`, `opener`, `sanitise`, `consoleDoor`, `refreshUserAgent`) — a fifth sibling costs one object, no code |
| `siteRouting.js` | `CODEBUDDY_PROFILES` (hosts), `CODEBUDDY_DOMAINS`, `chatUrlForProfile`, `tokenIssuer`, `siteForCredential` — **the profile comes from the credential, never from input**; a look-alike host, port, userinfo or query is refused, not normalized. JWT claims are **hints, not authority**; two disagreeing hints are an error, never a coin-flip |
| `gate.js` | The honest gate — three deceptive HTTP-200 refusal shapes (`{code,msg}` body, first SSE frame, mid-stream frame) are classified by business code (`11101`→400, `11128`→400, `11140`→403, `14018`→429) so combo fallback fires instead of laundering them; `sanitizeCodeBuddySystemText` neuters the competitor-brand content filter (11128) by substitution, never wholesale; `refreshCodeBuddyToken` |
| `channelCheck.js` | The channel-door fallback — `isChannelCheckError` / `shouldChannelFallback` / `channelFallbackUrl`; one retry through the console door |
| `capabilityGate.js` | The capability preflight — refuse before a credit is spent. **Dead by default and honestly so**: `declarationsFor` answers `null` until a real catalogue lands, and a refusal is a plain 400 carrying no ERROR_RULES match, so the classifier reads it as request-scoped (never cools the account) |
| `breakerStore.js` + `breakerLedger.js` + `breakerBinding.js` | The **persistent breaker binding** (below) |
| `consent.js` | The **consent gate** (below) |
| `routingScheduler.js` | The **scheduler modes** (below) |
| `identity.js` | Transport identity headers / plugin prefix per site |

**The persistent breaker binding (M4).** The gate's in-memory `Map` is what the request path reads; a bound `PersistentBreakerStore` is where its open windows survive a restart. The binding is made **at boot**, fire-and-forget, from `src/instrumentation.js` — a dynamic import of the sqlite store-adapters and `bindCodeBuddyBreaker(await openStoreAdapter())`, kept dynamic so the db/better-sqlite3 tree never reaches the Edge bundle. A binding failure degrades to **memory-only** (the breaker still guards, it simply forgets), never to a boot failure. `breakerLedger.js` binds to Vela's **own** ledger — `circuitBreakerKeys` (migration 019) via `circuitBreakerRepo` — not a second store beside `data.sqlite`. `breakerStore.js` carries four laws that make persistence safe: every restored deadline is **clamped at read** to its ceiling (a stale or hand-edited file cannot park an account forever); the reader accepts **only a wholly valid snapshot**; a write failure degrades to memory, never lockout; and the write is **bounded** (`BREAKER_MAX_ACCOUNTS` 256, `BREAKER_MAX_BYTES` 256 KiB, ceil `BREAKER_AUTH_CEILING_MS` 1h), shedding rows nearest expiry and telling the caller whose row was shed. The in-memory semantics it preserves: 5 consecutive terminal failures open the window, one half-open probe re-admits, success closes — and while open the executor surfaces a **synthetic 429** so account selection rotates instead of hammering a dead credential.

**The scheduler modes** (`routingScheduler.js`). Credential selection is cached as revision-keyed shards, and the cache's relationship to the legacy path is a **mode**, not a default: `SCHEDULER_MODES = ["legacy", "shadow", "indexed"]`. `legacy` evaluates the predicate on every request; `shadow` builds and serves the shard but **returns the legacy answer** and counts every disagreement (the default — `SCHEDULER_DEFAULT_MODE`); `indexed` serves the shard. `resolveSchedulerMode()` falls back to the default on an unrecognised string, never silently to `indexed`. A shard is keyed by **revisions, not time**, so a stale shard is unreachable rather than expired; and **dynamic health is never cached** — the predicate answers only the static "is this credential eligible at all", and the caller re-checks live health on the served entry. Bounds: `SCHEDULER_MISMATCH_LIMIT` 20, `SCHEDULER_SHARD_LIMIT` 32.

**The consent gate** (`consent.js`). For consequential account actions — `checkin`, `buddy`, `growth` — consent is the **revision hash of the exact words shown**, never a boolean: when the terms change the hash changes and every prior acceptance is void. `authorizeAction()` applies four refusals in order — the operator's switch (`NOT_ENABLED`), the echoed revision must match exactly (`STALE_REVISION`), a prior acceptance must exist (`NO_CONSENT`), and it must be for *this* revision (`TERMS_CHANGED`). The module contains **no upstream call**: it decides whether a human said yes to exactly these words; the doing stays behind the caller's own switch. The audit precedes the write. (Consumed today by `tests/unit/codebuddy-consent.test.js`; no executor calls `authorizeAction` yet — the gate exists, the actions are not yet armed.)

### RTK Token Saver (`open-sse/rtk/`)

The token-saver filters — pre-translate hooks that compress `tool_result` content in-place.

- **Fail-open contract**: any error returns `null` and leaves the body untouched — never throw out of them. Skips `is_error` results to preserve traces.
- **Filters**: `caveman.js`, `ponytail.js`, `pxpipe.js`, `systemInject.js`, `userInjectors.js`, `headroom.js`, `applyFilter.js`, `autodetect.js`, `registry.js`.
- **`userInjectors.js`** — operator-defined system prompts layered via `injectSystemPrompt` (append/prepend), after the built-in savers (settings `userInjectors`).

### Services (`src/sse/services/`)

- **`keyGate.js`** — per-key ACL, 4 layers: kinds / providers / combos / models. Handlers pass an explicit `kind` to `authorizeApiRequest`.
- **`budgetGate.js` + `budgetAlerts.js`** — daily/spend caps + alerts.
- **`connectionPreference.js` / `freebuffPreference.js`** — routing preference.
- **`usageDigest.js`** — usage aggregation.
- **`auth.js` / `model.js`** — gateway auth + model resolution.

---

## 🖥️ The Helm — `custom-server.js`

The custom Node server that wraps Next's standalone output. **Do not weaken it**:

- **IP derivation** — client IP from the TCP socket (unspoofable); strips client-supplied `x-forwarded-for`/`x-real-ip` unless the peer is a loopback proxy. Stamps `x-9r-real-ip` + `x-9r-peer-token` (per-process secret).
- **Hop-by-hop hygiene** — strips the RFC 7230 §6.1 set (`connection`, `keep-alive`, `proxy-authenticate`, `proxy-authorization`, `te`, `trailer`, `transfer-encoding`, `upgrade`) from client headers.
- **h2c upgrade** — JBR 25 sends h2c; the server downgrades it to HTTP/1.1 with a **512mb body guard**.
- **Graceful drain** — SIGTERM/SIGINT → `server.close()` → bounded drain (10s) → exit.
- **Background token refresh** — starts via `initializeApp` (bootstrap), not from this server. An earlier import here never resolved (removed 2026-09-30); the scheduler’s own `started` latch keeps it idempotent.
- **Main-path guard** — `require.main === module` loads `server.js` if present, else delegates to `next start`.

---

## 🐳 The Container — `Dockerfile`

Multi-stage, multi-arch (amd64 + arm64). The **builder** forces `VELA_DB_DRIVER=node:sqlite` — the arm64 cross-build crashes under QEMU if it loads the better-sqlite3 native addon (SIGILL). Builder-scoped only; the runner has its own env.

**Runner** (`node:22-alpine`):
- **OCI metadata** — title/description/source/version/revision/license labels.
- **`HEALTHCHECK`** — `wget /api/health` on 32060, 30s interval, 30s start-period.
- **`STOPSIGNAL SIGTERM`** — pairs with the custom server's graceful drain.
- **Entrypoint** — `su-exec node` after `chown`ing the mounted data dirs.
- **The mysql2 closure** — the tracer can't follow the runtime dynamic import (`src/lib/db/mysql/pool.js`), so the Dockerfile copies the WHOLE transitive closure (9 deps: aws-ssl-profiles, generate-function, iconv-lite, is-property, long, lru.min, named-placeholders, safer-buffer, sql-escaper). **Keep those COPY lines intact** — `tests/unit/dockerfile-mysql2-closure.test.js` guards them.

> **⚠️ CI GOTCHA**: the build (`npm run build` → `sync-changelog.mjs` + `next build`) needs `package-lock.json` AND `scripts/sync-changelog.mjs` + `scripts/copy-standalone-assets.mjs` tracked. They were once gitignored and every tag build broke. **Never re-untrack them.**

> **⚠️ The arm64 `npm ci` hang (2026-09-19, measured).** The QEMU mitigation above covers `npm run build` — it does **not** cover the install step, which runs *before* it. A tag build (v0.9.71, run `35448469846`) sat at `[linux/arm64 builder 3/5] RUN … npm ci` for **5h58m** after `qemu: uncaught target signal 4 (Illegal instruction) - core dumped`, until GitHub's **6-hour job ceiling** cancelled it: **the amd64 half built cleanly and every layer was then discarded** — `ghcr.io/yumamax3/vela:0.9.71` answered **404** until a re-run (attempt 2) landed it in ~90s off the warm cache. It is **flaky, not deterministic**: v0.9.70's own log shows the same arm64 install flying (`added 653 packages in 2m`). v0.9.67 and v0.9.68 were both cancelled at this same wall (`0.9.68` measured 404 — that tide still has **no image**), so **a cancelled tag build ships no hull**: `gh run rerun <id> --failed` is the recovery, and `ghcr.io/.../manifests/<ver>` an anonymous-token `curl` is how you prove an image exists without `read:packages`.
>
> ⚠️ **The mast census (2026-09-19, measured).** Re-derived with that anonymous-token `curl`: `0.9.66` **200** · `0.9.67` **404** · `0.9.68` **404** · `0.9.69` **200** · `0.9.70` **200** · `0.9.71` **200** · `latest` **200**. So **two minors still ship no hull** — .67 and .68, both cancelled at this same arm64 wall — while their Releases are live and carry the full story. Only the image is missing; each is recoverable with `gh run rerun <id> --failed` on **its own tag run**, never by re-tagging.
>
> ✅ **THE MAST IS WHOLE (2026-09-21, measured — this census closes the debt above).** Both owed hulls were recovered exactly as this note prescribes: `gh run rerun 35300229464` (v0.9.67) and `gh run rerun 35345430691` (v0.9.68) — **no re-tag** — and both attempt-2 runs went **success in ~23 min** on the warm cache. Re-sounded with the same anonymous-token `curl`: `0.9.67` **200** · `0.9.68` **200** · `0.9.76` **200** · `0.9.77` **200** · `0.9.78` **200** · `latest` **200**, **every one a real OCI index (`amd64+arm64`)**. Also worth keeping: those two "green" verdicts had been *cache-warm* runs (`Warm Build Cache`) while the actual `Build and Push Docker Image` run was **cancelled** — a green run on the wrong workflow is not a mast, and only the manifest probe can tell the two apart.
>
> 🔎 **Reading the wall early — and the v0.9.73 data point (2026-09-20, measured).** Waiting ~6h for the
> ceiling is optional: the stall is legible in about half an hour. Three cheap signals, all three present
> at v0.9.73's run `35476080745` — the job's `Build and push` step reads `in_progress` with **no step
> transition since it began** (29 minutes, against 18m for v0.9.72 and 23m for v0.9.70 on identical
> inputs); `gh api repos/<o>/<r>/actions/jobs/<job-id>/logs` answers **`BlobNotFound`** instead of a live
> log; and `ghcr.io/yumamax3/vela/manifests/0.9.73` is **404** while `latest` answers **200**. With those
> three together, `gh run cancel <id>` then `gh run rerun <id>` is the sanctioned move — attempt 2 went
> green in **2 minutes** and `0.9.73` returned **HTTP 200** as a real OCI index (**amd64 + arm64**), where
> the v0.9.67/.68/.71 route was hours of waiting for a build that discards every layer.
>
> This does **not** breach Patience of the Harbor: that decree forbids a *new* build's concurrency group
> cancelling a **healthy sibling** (the v0.9.26 lesson). A stalled run has no sibling to protect and ships
> nothing — freeing it is the recovery, not the sin. Census refreshed in the same current: `0.9.72`
> **200** · `0.9.73` **200** · `latest` **200** — and the two hulls still owed to .67 and .68 remain the
> only gaps in the mast.

---

## 📡 The Release Covenant — How Versions Sail

Every change ships as a versioned release (`x.y.z`) with:
1. `CHANGELOG.md` entry (the covenant's voice)
2. `package.json` version bump (+ `npm install --package-lock-only` so the lockfile's two version lines follow — verify the diff is version-only). The minor and patch places each carry **two digits** (`1.10.0`, `1.99.0`), and a place that would begin with a **leading zero drops it** — npm's semver refuses `1.00.00`, so `1.0.0` is the compliant form of the same number. **The middle digit never passes `9`**: `0.9.99` carries to `1.0.0`, and `1.9.99` to `2.0.0`.
3. Annotated git tag (`v1.0.0`) — with a **deep, themed description** (the decree below)
4. `git push origin main && git push origin v1.0.0`
5. **Publish the GitHub Release** — `https://github.com/YumamaX3/Vela/releases` (the decree below)

The tag triggers `.github/workflows/docker-publish.yml` → GHCR `ghcr.io/yumamax3/vela:<tag>` + `:latest`.

> ⚖️ **The docs-only exception.** `CHANGELOG.md`'s Versioning Covenant says "every change, great or
> small, bumps `package.json`". It carries one exception, written here so it is never re-derived by
> precedent archaeology: **a docs-only correction that changes no shipped artifact does NOT bump and
> does NOT tag.** Two facts make it safe, both measured:
>
> 1. The runner image copies an **explicit list with no wildcard** — `public`, `.next/static`,
>    `.next/standalone`, `custom-server.js`, `open-sse`, `src/mitm`, and named `node_modules`
>    closures. `CLAUDE.md`, `CHANGELOG.md` and the like never reach the runtime, even though the
>    *builder*'s `COPY . ./` does pull them in. A bump would trigger a Docker build for a file that is
>    not in the image.
> 2. Precedent in-repo: `1f45421b` — `docs(changelog): correct a false test count — 54 was never
>    measured, 50 is` — one file, no bump.
>
> **The boundary that matters:** this exception is for a *standalone correction made after the fact*.
> A `CHANGELOG.md` entry written **as part of** a release absolutely ships with that release's bump —
> the exception covers only the later, separate commit that fixes a false number in an already-shipped
> entry (which is precisely what `1f45421b` did). The moment a commit touches anything the runner
> copies, or `package.json`'s dependencies, it is a release and follows all five steps above. An
> unwritten exception is how a keeper either bumps pointlessly or ships an unbumped change that *did*
> alter the runtime.

### 📢 The Releases Decree (Star's decree, 2026-09-04)

**Every new version gets a GitHub Release — an annotated tag alone is not a
release.** The tag is the git object; the Release is what the world sees at
`https://github.com/YumamaX3/Vela/releases`. Pushing a tag does NOT create one.

```bash
# Reuse the tag's own deep description verbatim — never write a thinner note.
# ⚠️ Project-local scratch only: /tmp/ resolves to C:\tmp\ on Windows and ENOENTs.
git tag -l --format='%(contents)' v1.0.0 > .release-notes.md
gh release create v1.0.0 --repo YumamaX3/Vela \
  --title "$(git tag -l --format='%(subject)' v1.0.0 | sed 's/^⛵ *//')" \
  --notes-file .release-notes.md
rm .release-notes.md

# Verify it landed:
gh api "repos/YumamaX3/Vela/releases/tags/v1.0.0" --jq '.html_url'
```

> 🔧 **Git Bash gotcha:** `gh api "/repos/..."` fails with
> `invalid API endpoint: "C:/Program Files/Git/repos/..."` — the shell rewrites a
> leading slash as a filesystem path. **Drop the leading slash.**

| Rule | The Law |
|-|-|
| **Name convention** 🏷️ | `v1.0.0 — The Themed Name <emoji>` — strip a leading `⛵` so it matches the existing list (`v0.9.40 — The Combo Harbor ✨`) |
| **Body** 📜 | The tag's deep description, verbatim via `--notes-file`. The Description Decree already put the full story there; a Release that paraphrases it loses the proof |
| **Never draft** | Publish it — a draft Release is invisible |
| **Audit the gap** 🔍 | Compare **unique annotated tags** against Releases — never raw `ls-remote` lines: `git ls-remote --tags origin \| grep -v '\^{}' \| sed 's#.*refs/tags/##' \| grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' \| LC_ALL=C sort` vs `gh api 'repos/YumamaX3/Vela/releases?per_page=100' --jq '.[].tag_name' \| LC_ALL=C sort`, then `comm -23` for the gap. Two traps, both measured 2026-09-19: the peeled `^{}` refs **double** the raw count (136 lines for 70 tags), and `sort -V` silently breaks `comm` ("not in sorted order") — version order is not byte order. Measured census: **70 tags · 43 Releases**; every tag from **v0.9.38 through v0.9.73** has one, and the 27 without (v0.9.1 · v0.9.4–.23 · v0.9.25–.29 · v0.9.37) all **predate this decree**. Recorded rather than back-filled: those tags carry no deep description to reuse verbatim, and inventing one would put words in an older tide's mouth |

> ⚠️ **This decree exists because of a six-version gap.** Releases stopped at
> v0.9.40 while tags continued through v0.9.46 — so v0.9.41, .42, .43, .44, .45
> and .46 each had a deep annotated tag and **no Release at all**. All six were
> back-filled on 2026-09-04 from their own tag bodies. A tag nobody publishes is
> a sealed letter never posted.

> ⚠️ **A second gap, found and closed 2026-09-19.** The first back-fill was not
> the last: **v0.9.66, .67, .68 and .69 each carried a tag and no Release** —
> four more minors drifting *after* the decree, sealed by the same hand that
> forgot to post them. All four were back-filled the same day from their own tag
> bodies, except **v0.9.69, whose tag body is 38 characters** (the minimum
> `git tag -a` message) — its Release carries the **commit body** instead, which
> is exactly why the Description Decree puts the deep text in *both* places.
> Census at that tide: **73 distinct tags, 42 Releases, 31 unreleased** — and
> every one of the 31 is **pre-decree** (`v0.6.50–v0.6.80` from the fork's own
> history, plus `v0.9.1–v0.9.29` and `v0.9.37`). Re-derive both lists and
> `comm -23` them, **`LC_ALL=C` on the sort** — `sort -V` produces an order
> `comm` rejects ("file 1 is not in sorted order"), and process substitution is
> unavailable on this shell, so write the two lists to scratch files:
> ```bash
> git ls-remote --tags origin | sed 's|.*refs/tags/||' | cut -d'^' -f1 | LC_ALL=C sort -u > .rel-tags.txt
> gh api "repos/YumamaX3/Vela/releases?per_page=100" --paginate --jq '.[].tag_name' | LC_ALL=C sort -u > .rel-rel.txt
> comm -23 .rel-tags.txt .rel-rel.txt; rm -f .rel-tags.txt .rel-rel.txt
> ```

> ⚠️ **A third gap, found and closed 2026-09-23 — and the audit procedure itself
> was the fault.** After v0.9.88 sailed, the census was re-derived and **v0.9.86**
> was missing its Release: its tag body is **42 characters** (the same too-thin
> case as `v0.9.69` above), so the **commit body** carried the Release instead —
> 2,645 characters, published retroactively with the title
> `v0.9.86 — The Fleet Console 🌊`. What makes this one worth recording is why it
> had gone unseen: the first pass *filtered* the gap list with
> `grep -E '^v0\.9\.(3[8-9]|[4-9][0-9])\.'` — a pattern whose **trailing `\.`
> demands a dot that no real tag has**, so it could never match anything, and it
> answered "none" while `v0.9.86` sat in plain sight in the list it had just
> built. **Print the entire gap; never filter it with a pattern you have not
> proven can match a real entry.** A filter that cannot match is not a negative
> result — it is a broken instrument, and it is indistinguishable from good news.
> Census now: **89 tags, 58 Releases, 31 unreleased**, every one of the 31 still
> pre-decree — the composition unchanged from the entry above, which is the point.
>
> 🔎 **Re-sounded 2026-10-28 (measured, beside the history above — which stays).**
> The same two commands, same `LC_ALL=C` sorts: **237 tags on the remote, 110
> Releases, 128 unreleased** — the gap now runs *past* the decree era, and the
> composition rule from 2026-09-23 no longer describes it — the 128 is carried
> almost entirely by the pre-`v0.9.38` era (`v0.2.x`–`v0.5.x` from the fork's own
> history), and the post-decree gap is **exactly two tags: `v0.9.92` and
> `v1.0.94`**. Both are the same wound the decree names — a tag sailed, no Release
> posted. `git tag -l` answers 237 locally, the remote 237 after peeling. Re-derive
> with the bash block above; print the whole gap, never a filtered one.

### 📜 The Description Decree (Star's decree, 2026-08-29)

Every version from v0.9.31 onward carries a **themed, emoji-rich, deep
description** in BOTH the commit body AND the annotated tag message:

| Rule | The Law |
|-|-|
| **Vela themed** ⛵ | Maritime voice — tides, harbors, sails, currents. The log speaks as the harbor speaks |
| **Emojis** ✨🐛🔧 | One or more per release, matching the change's nature (feature ✨, fix 🐛, refit 🔧) |
| **Deep information** 🗺️ | Not a headline — the full story: what changed, why it changed, the files touched, the proof (test counts, verified behaviors). A future keeper reads it and understands everything |
| **Commit body + tag** | The commit body carries the deep description; `git tag -a -m` carries the same depth (plus the one-line poetic epigraph) |

**Example** (the shape every future release follows):

```
🔧 Release v0.9.31 — The Mended Lines ⛵

The proxy test gate was wounded: bundled builds lost the undici import
binding, and every proxy test died "ProxyAgent is not defined". Both
engines (dashboard probe + gateway dispatcher cache) now bind dynamic
imports to declared locals with honest availability checks.

⚓ What sailed: src/lib/network/proxyTest.js, open-sse/utils/proxyFetch.js
🧪 Proof: proxy-fleet-covenant 24/24 green
🌊 The harbor waits, never cancels: per-tag CI groups now queue builds
   instead of cancelling siblings in flight (docker-publish.yml)
```

### ⏳ Patience of the Harbor (Star's decree, 2026-08-29)

A new image build NEVER cancels an old one mid-flight. CI builds are
per-tag groups (`docker-publish-${ref}`, cancel-in-progress: false) — they
queue and run to completion. The v0.9.26 lesson stands sealed: the
concurrency-cancellation under v0.9.27 cost the 0.9.26 image entirely.
Never reintroduce a shared cancel-in-progress group.

**Workflows**:
- **`docker-publish.yml`** — tag-push build; `concurrency: docker-publish` prevents tag races; emits semver + `:latest`; multi-arch amd64+arm64; `provenance: false`.
- **`cache-warm.yml`** — daily + on `v*` tags; keeps the multi-arch buildcache alive so the next tag build starts warm (~20 min vs cold 45–60).
- **`gitbook-pages.yml`** — deploys `gitbook/` to the GitHub Pages repo.

**Verify a build**: `gh run list --repo YumamaX3/Vela --workflow "Build and Push Docker Image"`.

---

## 🗄️ The Storage Covenant — Postures

`VELA_DB_MODE` (default `sqlite`):

| Mode | Serving harbor | Notes |
|-|-|-|
| `sqlite` | SQLite | The default. Driver via `VELA_DB_DRIVER` or fallback chain |
| `mysql` | MariaDB via `VELA_MYSQL_URL` | Refuses to boot without the URL; never silent-downgrades |
| `mirror` | SQLite primary + MariaDB twin | Outbox pump carries writes; the barrel operates on the primary |

- The **mirror decorator** (`src/lib/db/mirror/mirrorDecorator.js`) wraps writer calls so the mutation and its outbox row commit atomically.
- `localDb.js` is a **backward-compat shim** — new code imports `@/lib/db/index.js`.
- **Backup engine** (`src/lib/db/backup.js` + `repos/backupEngine.js`) — Storage Covenant Wave B; `backupSecurity.js` + `s3Offsite.js` for offsite.

---

## 🧪 The Test Covenant

- **Runner**: vitest, `tests/` root. **568 test files on disk** (unit 528 · translator 28 · contract 11 · auth 1 · the remainder at the root and config directories) plus **4 `.snap` fixtures; vitest collects 566** — `find tests -name '*.test.js' -o -name '*.test.jsx' -o -name '*.test.cjs'` counts one `.live.test.js` (excluded by `tests/vitest.config.js`) and one `.cjs` (`unit/custom-server-h2c.test.cjs`, which runs under `node:test`, not vitest), and vitest's `include` is `**/*.test.{js,jsx}`. (Re-measured 2026-12-12.) Canonical invocation: `npx vitest run -c tests/vitest.config.js` — that file is the only suite config (its `include` is `**/*.test.{js,jsx}`, and it carries the `@`/`open-sse` aliases plus the JSX-in-`.js` pre-transform). The root `vitest.config.mjs` is a **narrower** second config — `include: ["tests/unit/**/*.test.{js,jsx}"]` — and there is still no root `test` script; without `-c` on the canonical command the `@/` alias dies.
- **⚠️ NEVER claim "full suite green".** The repository has none to claim — v0.9.45 measured 40 failing files / 97 failing cases at pristine HEAD over `tests/unit`, `known-fails.txt` covers 9, and the **2026-09-19 re-measure at `e4e013ad`, run over the whole suite in an isolated worktree, found 112 failing cases** — while a **2026-09-20 re-measure scoped to `tests/unit` alone** (the v0.9.71 port tide's own diff, same protocol: pristine worktree at `e4e013ad`, `npm ci` from the committed lock, identical invocation) measured **41 files / 98 cases at pristine → 40 files / 96 cases in the ported tree**, with **zero** failing names attributable to the port and `tests/unit/kiro-terminal-integrity.test.js` the single file the tide returned to green. **Name the scope whenever a count is quoted** — those two figures are `tests/unit` only; the 112 above is the whole suite, and comparing them without saying so is the drift this bullet exists to prevent. **Re-baselining `known-fails.txt` to make a gate pass is forbidden.** The gate is an **explicit storm file list** plus a **blast-radius diff** against pristine HEAD in an out-of-repo worktree (compare failing test *names*, never counts — and strip durations, since a duration difference is not drift).
- **Isolate the strays before blaming your own change.** A blast-radius diff will surface names that appear **only under full-suite load**. 2026-09-19: three names (`s3-offsite`, two `xai-oauth-service` cases) failed in the ported tree but not at pristine — and **passed 15/15 when run alone**, and had passed in an earlier full run of the *same* tree. Both suites touch `undici` mocking; the load is the variable, not the diff. Re-run the strays on their own; report "flaky under load, zero attributable" instead of either hiding them or chasing them.
- **Producer coverage, not just consumer.** A suite that injects a literal dependency object proves the *consumer* and leaves the *producer* uncovered — `fallback-rules-seam.test.js` stayed green for five minors while `bindFallbackRules.js` was broken in production, because every block handed `handleComboChat` a fake repo and none imported the binder. Its header even *claimed* to cover the binder. For every binding/factory/accessor module, verify some test actually imports it.
- **A permissive mock is what hides a broken binding.** New producer suites must drive the **real** adapter against a **real** migrated DB (per-test `DATA_DIR` + `vi.resetModules()` in *both* hooks — see the DB-harness trap), then be **mutation-tested** in every direction they claim to cover. Each mutation must land on exactly the test that claims the property.
- **DB-harness trap** (crystallized): `paths.js` freezes `DATA_DIR` at first import AND `driver.js` binds `global._dbAdapter` once at module eval, so `delete global._dbAdapter` alone never rebinds — an earlier test's SQLite handle stays open and Windows `fs.rmSync` dies with EPERM. Evidence is orphaned temp dirs holding `data.sqlite-wal`.
- **sql.js caution**: the WASM adapter has a small default heap — give each test its own temp `DATA_DIR`/adapter, or force the native driver via `VELA_DB_DRIVER`.
- **Migrations are tested on the crash driver**: `key-acl-migration-013.test.js` boots **sql.js** (the Docker runner's fallback) and proves the chain runs — the regression that caught the `db.prepare` bug.
- **Docker guards**: `dockerfile-mysql2-closure.test.js` keeps the mysql2 closure COPY lines alive.
- **Porting an upstream wave — three gates, in this order** (learned at v0.9.71, the 94-file wave). A suite cannot cover a file no test imports, so two of these gates are not tests at all:
  1. **Parse sweep** — push *every* file the tide touched through a real parser (`esbuild.transformSync(src, { loader: "jsx" })`, one file at a time). A merge between two harbours that both edited the same file breaks in exactly two shapes, both invisible to `grep` and to unimported-file suites: **an orphaned block tail** (upstream turns `const fn = useCallback(async () => { … }, [deps]);` into `const fn = async () => { … };` and the old `}, [deps]);` is left behind) and **an unclosed conditional** (`{cond && (` whose `)}` never crossed). 2026-09-19: `OAuthModal.js:463` and `QuotaTable.js:190` — found by the build, not by 363 test files. Sweep `git status --porcelain -uall` (the `-uall` matters: untracked directories are otherwise handed to the sweep as one path).
  2. **Presence check** — for every file taken, collect the lines upstream **added** in the range and look for each in our tree. Misses are always one of: a documented reconciliation (ours deeper, with the reason in a comment), a comment rewrite, a formatting dialect, or **a real silent miss**. Name every one; a bare count of "files taken" proves nothing about what landed inside them. Normalize by **stripping all whitespace** — collapsing runs to a single space still flags `"k": "v"` against `"k":"v"` and manufactures false positives.
  3. **Declaration check** — the same file's top-level `function`/`const` names must exist in ours or have a named counterpart. This is what catches a renamed-but-equivalent module (`cloakOpencodeTools` → `cloakChatTools` + `concealFingerprintTools`) without pretending the diff is clean.
  Only then run the build and the suites — the build is the last gate, not the first, but it is the one that *compiles the app*, so a green build after a 90-file port is the strongest single proof the tide can give.

---

## 🎨 The Design System

- **Brand**: shore blue `#2E7CF6` (`--color-brand-500`). The single accent.
- **Surfaces**: warm neutrals — light `#FDFAF6`, dark `#1a1a1a`. Sidebar `rgba(244,241,236,.85)` light / `rgba(30,30,30,.85)` dark.
- **Type**: Inter-ish system stack; `font-mono` for keys, code, ids.
- **Icons**: Material Symbols (`material-symbols-outlined`).
- **Radius**: `--radius-brand-lg` cards; 10px nav pills.
- **Tokens live in** `src/app/globals.css` — light + `.dark` blocks. New surfaces go through tokens, never hard-coded hex.
- **The sidebar** (`src/shared/components/Sidebar.js`) — the harbor's navigation; group accordions, active rail, update banner.

---

## 🔐 Security Covenants

- **Per-key ACL** — `keyGate.js`: tri-state allowlists (NULL = all, `[]` = deny, `["x"]` = whitelist). Columns: `allowedKinds`, `allowedProviders`, `allowedCombos`, `allowedModels`.
- **API keys** — `keyHash` + `keyPrefix`, tombstone + scrub on migration 002, `uk_ak_key_hash` UNIQUE (NULL-distinct).
- **IP trust** — only loopback proxies' forwarding headers are trusted; `x-9r-peer-token` proves the stamp.
- **Secrets** — OAuth tokens live in the DB, never in git; `docker-compose.yml` is gitignored because it holds them.
- **Budget** — `budgetGate.js`: daily caps, spend caps, rate limits per key.
- **CORS/headers** — `poweredByHeader: false`; hop-by-hop hygiene at the helm.

---

## 🧹 The Great Purge — What Was Renamed, What Deliberately Stays

The 9router brand string was purged repo-wide (v0.9.21). The coordinated rename:

| Old | New | What it was |
|-|-|-|
| `has9Router` | `hasVela` | API field (cli-tools status) |
| `x-9r-cli-token` / `9r-cli-auth` | `x-vela-cli-token` / `vela-cli-auth` | CLI auth header + salt |
| `x-9router-connection-id` | `x-vela-connection-id` | Video-generation response header |
| `custom:9Router-0` | `custom:Vela-0` | Persisted custom-model config key |
| `providers["9router"]` | `providers["vela"]` | Persisted provider config key |
| `NINE_ROUTER_*` env | `VELA_*` env | Proxy-managed env vars |
| `x-9router-token-saver` | `x-vela-token-saver` | Headroom header |
| `X-Msh-Platform: "9router"` | `"vela"` | Kimi platform identifier |

**Deliberately kept — the `x-9r-*` security family**: exactly **five live names** — `x-9r-real-ip` (6 live refs), `x-9r-peer-token` (3), `x-9r-via-proxy` (3), `x-9r-password` (2), `x-9r-internal-models-fetch` (2). These are the custom server's **stamping protocol** — `trustedPeer.js` verifies the per-process token, `keyGate` reads the socket-derived IP. The `9` is the number, not the brand; renaming them would require changing the stamping + every reader in lockstep with zero security benefit.

> ⚠️ **Count discipline (2026-09-04):** this line once said "13 refs", which matched no
> measurement — there are **16 live refs** across the five names, and **31 total** including
> comment-only mentions. Count live refs only; a grep over the whole tree also catches prose, and a
> sixth name (`x-9r-cli-token`) survives **in one comment only** at `custom-server.js:50` — the
> purge renamed every live site to `x-vela-cli-token` with the salt `vela-cli-auth`, so the comment is
> a historical note, not a survivor of the wire contract. Re-derive:
> ```bash
> grep -rohE 'x-9r-[a-z-]+' src open-sse custom-server.js cli | sort | uniq -c | sort -rn
> ```

> ⚠️ Saved CLI-tool configs that stored the old keys (`custom:9Router-0`, `providers["9router"]`) are no longer recognized — users re-configure once after upgrading.

---

## 🔧 Common Operations

### Run the dashboard locally
```bash
npm install
npm run dev        # Next dev (custom server not loaded)
npm run build      # production build (standalone)
node custom-server.js   # production server (IP stamp + h2c + drain)
```

### Add a provider
1. Copy an existing simple registry entry (e.g. `open-sse/providers/registry/openai.js`) → `open-sse/providers/registry/<slug>.js`
2. Add models to `open-sse/config/providerModels.js`
3. Regenerate `registry/index.js` — run `node scripts/generate-registry-index.mjs` (the deterministic emitter, landed 2026-09-30; `--dry` to preview). It reads the directory, keeps the HIDDEN set out, and writes the index. The census suite fails if a file on disk is not imported — trust the suite.
4. Add an executor only if the upstream is NOT OpenAI-compatible

### Add a migration
1. `src/lib/db/migrations/<NNN>-<name>.js` — export `{ version, name, up, down }`
2. **Use the portable adapter surface** — `db.all("PRAGMA table_info(...)")` + `db.exec(...)`. **Never `db.prepare`.** (v0.9.20 lesson.)
3. Bump `SCHEMA_VERSION` in `migrate.js` and update this chart's migration table.
4. If the twin needs the column, `bootstrap.js`'s additive diff picks it up from `TABLES` automatically.

### Release a version
```bash
# 1. edit CHANGELOG.md + bump package.json
#    ⚠️ ALSO bump the image pin in BOTH docker-compose.example.yml (tracked)
#    AND docker-compose.yml (gitignored, on disk) — the Star's decree:
#    every update sails both charts. NEVER stage docker-compose.yml.
#    The tracked chart's pin is GUARDED: `tests/unit/docker-compose-pin.test.js`
#    fails if it drifts from package.json, and asserts docker-compose.yml stays
#    gitignored. Skipped once (v0.9.75) before the guard existed — the five
#    tides before it all matched, so the rite was sound and only the instrument
#    was missing. Run that suite before you tag.
#    ⚠️ NEVER `git add -A` — the working tree carries the Star's unrelated edits
#    (Button.js, Card.js) and untracked strays. Stage the tide's files BY NAME.
npm install --package-lock-only          # lockfile version follows; diff must be version-only

git add <this tide's files, explicitly>
git commit -F msg.txt                    # deep themed body — see the Description Decree
git push origin main

git tag -a v1.0.0 -F tag.txt             # deep themed tag message
git push origin v1.0.0

# 2. PUBLISH THE RELEASE — a tag alone is NOT a release (Releases Decree, 2026-09-04)
git tag -l --format='%(contents)' v1.0.0 > .release-notes.md
gh release create v1.0.0 --repo YumamaX3/Vela \
  --title "$(git tag -l --format='%(subject)' v1.0.0 | sed 's/^⛵ *//')" \
  --notes-file .release-notes.md
rm .release-notes.md

# 3. watch the build — NEVER cancel an in-flight one (Patience of the Harbor)
gh run list --repo YumamaX3/Vela --workflow "Build and Push Docker Image"

# 4. verify alignment: HEAD = origin/main = tag commit = remote tag object
git rev-parse HEAD; git rev-parse origin/main; git rev-list -n1 v1.0.0
git ls-remote --tags origin v1.0.0
```

> ⚠️ **`public/CHANGELOG.md` is gitignored** and regenerated by
> `scripts/sync-changelog.mjs` at build time. If the build ran BEFORE later edits
> to `CHANGELOG.md`, the shipped copy is stale — re-run the sync and confirm it is
> NOT staged.

### Deploy the chart (ZimaOS)
```bash
cd /media/SSD-Storage/AppData/vela
docker compose pull && docker compose up -d
```

---

## 📜 Recent Tides (the session's record)

Every name below is the tag's own subject, and every tag was verified with
`git merge-base --is-ancestor <tag> HEAD` — so this table is main's real spine,
not a list of tags that happen to exist.

| Version | Tide | What it sealed |
|-|-|-|
| **v1.0.59** | **The Log Harbor** 🌊 | **Three streams, one room** — the gateway's memory had two disconnected rooms (`/dashboard/console-log` for `console.*`, `/dashboard/logs` for the request ledger) and **no room at all** for what the process itself prints, the part `docker logs` shows. They are now **one room with three streams**, and the stream lives in the URL (`?tab=console|container|requests`) so a deep link lands on what it names. **The Container stream is new**: `consoleLogBuffer.js` patches `process.stdout.write`/`process.stderr.write` into a second ring (`rawEntries`, cap 2000) that classifies each line (`stderr → ERROR`; a traceback or `…warn…` on stdout is `ERROR`/`WARN`), and the lines ride the **same SSE channel** as a new frame pair (`init` carries `rawLogs`, live lines arrive as `{type:"raw"}`) — one connection funds both streams. A stdout/stderr split with its own live census, a regex toggle, `.log` export, a line inspector. **The retired room redirects** (`/dashboard/console-log → ?tab=console`, kept for bookmarks, with `SECTION_ALIASES` claiming the dead route so a bookmark never lights Home) and the nav's System section carries **Log Harbor** where the two rooms stood. **A wound only the browser could find**: `Button` rendered `.material-symbols-outlined` spans with no `aria-hidden`, and the ligature is real text — every icon-bearing button in the app announced its own glyph (`refresh Refresh` on the ledger's Refresh); the span is now blinded whenever the button carries a name of its own, and an icon-only button keeps its glyph. **The contrast ledger re-derived on both shores** (WCAG 2, sRGB compositing, cross-checked against the antislop `check_contrast` MCP to the second decimal): field borders `border-border` **1.31/1.57** → `border-border-strong` **3.47/3.70**, the WARN chip `amber-700` **4.23** → `amber-800` **5.97**, the table head `text-subtle` **3.65** → `text-muted` **5.34**, and the ledger's status column moved off the app-wide `--color-success` (**2.54:1**) / `--color-warning` (**2.15:1**) / `--color-danger`-dark (**3.91:1**) text tokens — 32/17/10 call sites outside this room, tokens that are also fills for dots and bars — onto explicit hue pairs that clear AA (**5.48 / 5.02 / 5.32**); the token condition is **recorded, not forked**. The last placeholder retired with it: an absent value painted `-` in `text-subtle` (**3.91:1**) now paints **nothing**, the law the nav's count chips have obeyed since v1.0.40. **Proof**: `log-harbor.test.jsx` **8 cases** driving the real producer and the real consumers (mutation-relevant: a line that never renders, a filter on the wrong side, a `console.*` line doubled into the raw ring, a ledger column that shifts) · **121 cases green across six suites** · `npm run build` green at **165 static pages** · live walk on `:32060` — three tabs each writing its own `?tab=`, the redirect landing, the Container strip reporting **Tapped** with its honest empty state, the ledger parsing **200 rows**, and every mend read back off the DOM. **Honest scope**: the tap begins with the first request (installed by `instrumentation.js`, so the Next banner is not in it), writes straight to fd 1 from a child bypass it by definition, **`next dev` shows 0 raw lines** (Turbopack prints outside the parent's `process.stdout` — measured: 387 console entries, 0 raw), and no new label is machine-translated (`i18n-seed-literals.mjs` is absent at HEAD). *(v1.0.53–v1.0.58 carry no row here — .53 and .54 are summarised in their own Releases, and .55–.58 were never tagged; the gap is recorded rather than back-filled.)* |
| **v1.0.52** | **The Truthful Instruments** 🌊 | **The Mirror refused to flatter** — three of four "obvious" costs were phantoms (stringify passes feed a live anti-billing guard; the "duplicate scheduler" was a dead fs-path import in every layout; "28 unbounded caches" was a miscoun­ted 20 with 19 already bounded), and the Tidebreaker REFUTED the opening frame before a line was cut. What survived: **the registry debt RESOLVED** (found 2026-09-04) — `scripts/generate-registry-index.mjs` written fresh (the lost `migrate-registry.mjs` was a schema-migrator, never an emitter), index regenerated 149 → 163 imports, all 14 dormant providers activated, dialable 111 → 125, and `tests/unit/provider-registry-census.test.js` now enforces disk ≡ index as a mutation-proven property; **a dashboard CSP for the first time** — nonce'd `script-src 'nonce-…' 'strict-dynamic'` scoped to document routes only, walked clean report-only (41 scripts, zero violations) then flipped ENFORCING with the walk re-run, gateway paths (`/v1`, `/v1beta`, `/codex`, `/responses`, `/api/v1`, `/api/v1beta`) asserted CSP-free by `csp-scoping.test.js` (9 cases, bites on mutation) because SSE clients are not browsers; **the dead scheduler import deleted** with h2c's red proven pre-existing by A/B; **DNS_CACHE bounded** (delete-on-expiry + purge-on-write + cap 200, `dns-cache-bound.test.js` 4 cases); **the evidence rig** `tests/blast-radius.sh` (pristine baseline 82 failing names at `da333e2c`; per-FILE baseline law — case-level variance inside an already-failing file is order-dependent flake, a NEW failing FILE is the blast radius). **Measured, then refused**: `preloadEntriesOnStart` ON 147 MB vs OFF 146 MB boot RSS (converges; TTFB would be charged for ~1 MB); 32 MB body ceiling exposure formula documented (32 MB × in-flight non-GET, ~25 concurrent to the 2 GB compose limit); WAL pragmas verified executed by ALL FOUR adapters from one `PRAGMA_SQL`. The chart re-inked: debt block RESOLVED, arithmetic 166 = 163 + 3 hidden, add-provider step points at the emitter. **Proof**: build green (164 pages, 267 s) · census 5/5 · CSP scoping 9/9 · DNS bound 4/4 · CSRF+storm 49/49 · peer-trust 20/20 · blast radius: zero NEW failing files · hull `1.0.52` **HTTP 200** as a real OCI index (`amd64 + arm64`) with `:latest` riding it. *(v1.0.53 followed the same evening — one `.gitignore` line so the rig's output dir stops littering status.)*|
| **v1.0.41** | **The Nine Rungs** 📐 | **The helm's type, counted and then minted** — nine rungs in `@theme` (`--text-3xs` 10/14 through `--text-3xl` 30/36, each a size *and* its leading), 973 sites rewritten across 156 files from 1,007 measured inline sizes (twenty-seven distinct: seventeen mapped, ten left as brackets), with 34 left as brackets by name (28 icon-glyph optical sizes and six deliberate exceptions: a 34px masthead greeting, a 26px KPI numeral, a 17px promo heading, three 8px chips). The ledger rides at `docs/design/type-tokens.dtcg.json`, tracked by force-add past `docs/*` exactly as its three siblings were. **A hydration wound mended**: the panel's collapsed posture was read *during render*, so a returning operator's own stored choice tore the server's markup from the client's on every load (`Sidebar.js:499`); adopted in an effect now, with the writer latched off the mount commit so a default can never overwrite a stored choice. `docs/VERSIONING.md` mended in the same tide: it still preached the ten-milestone rule the 2026-09-27 decree retired. **Proof**: build green (164 pages, 116.35s) · 10 suites / 160 cases · live walk on `:32061`, zero console faults. *(The table skipped v1.0.32 through v1.0.39; recorded here as a gap rather than back-filled from memory.)* |
| **v1.0.40** | **The Living Chart** 🌊 | **The navigation re-cut end to end** — a two-tier helm (a 72px rail of six shores + a 216px room panel, `72 + 216 = 288`, the helm's own width, so it replaces the old column rather than widening the deck), a **living census** read from a new `GET /api/nav/pulse` through `useNavPulse` (a number only when the pulse carries one — `Endpoint & Key 2`, `Providers 14` + an `idle` dot, `Proxy 1`; every zero silent, per the sealed chart's §4.5), a sliding marker whose transform is computed from the rail's own geometry rather than from a second copy of state, a **mooring strip**, the undocked **flyout** (absolute over the deck, expanding on `:hover` **and** `:focus-within`), and the responsive ladder measured at 390/1365 with no horizontal overflow. `/dashboard/mitm` returned to the rail by the Star's decree of 2026-09-29, with the chart's own omission amended in the same breath. **Five wounds cut open by walking the rail and closed**: the tabs were inert (`selected` was a name nothing read — the tab now navigates to its section's first room), the undocked panel was deleted rather than flown, the System panel's own Settings door stranded its section through a redirect target no section claimed, a `0` rode the count chips against §4.5, and the panel's ARIA described a region that did not exist. Two dark-shore pairs moved to `--color-text-muted` (**6.33** where 4.33 failed AA). **Proof**: build green **270.21s** · suites **7 files / 127 cases** · golden headers **187** after the bump · live walk 6/6 sections with every chip and every zero verified · contrast re-measured on both shores. |
| **v1.0.1 – v1.0.31** | **thirty-one minors, named in the log** 📖 | **This table was not maintained through these tides** — `v1.0.1` through `v1.0.31` (ending at 🍊 *The Two Depths*) each carry a full entry in `CHANGELOG.md`, which is the authoritative log. Recorded here as a gap, not re-summarised from memory: name a version from the log if you need its story. |
| **v1.0.0** | **The First Harbor** ⛵ | The versioning covenant corrected — **the middle digit never passes `9`**; the minor and patch places carry two digits (`1.10.0`), and a place that would begin with a leading zero drops it, because npm's semver refuses `1.00.00` (`1.0.0` is the compliant form of the same number). `0.9.100` was a **breach** of the shore's own law — three digits in the last place — now recorded and superseded. `docs/VERSIONING.md`, `CHANGELOG.md` and `CLAUDE.md` all re-inked; the five version sites struck to `1.0.0`. The frontend tide (v0.9.99's ground + v0.9.100's mast mend) sealed under the harbor's first major. |
| **v0.9.100** | **The Restored Mast** ⛵ | ⚠️ **A breach of the versioning law, recorded rather than deleted** — three digits in the last place. The mending underneath: `PageShell`'s header dropped `.mast-rise`, because `.deck-enter > :only-child > *` (specificity 0,2,0) outbid it (0,1,0) and substituted `deckEnter … backwards`, so the base `opacity: 0` showed forever and **all ten adopted rooms rendered no masthead at all**. No parser and no guard could see it; only a browser walking a real room, and a browser proving the mend. |
| **v0.9.99** | **The Showcase** ⛵ | The ground-up frontend refit — a **new visual language** (surfaces, ink, borders, radius, shadows; the coral brand scale untouched because the contrast ledger hangs off it) and a **two-species motion system** (a response ladder plus an ambient ladder with a visibility budget that stills every loop when an overlay is open or the tab hidden). **`PageShell` born** — one masthead over the deck — with ten rooms adopted and the rest named as owed. |
| **v0.9.93** | **The Eight Lenses** 🌊 | The Settings room — one scroll of eleven sections for thirty minors — is re-cut as **one console of eight lenses** (`general, access, sso, routing, network, data, billing, advanced`), built inside the `(dashboard)` group so the shell is inherited rather than re-added. `/dashboard/profile` and the pricing orphan `/dashboard/settings/pricing` are both kept as **redirects**, because bookmarks and history deserve to land. **No backend change** — `PATCH /api/settings` stays the one write door. Two wounds mended: **four mis-rooted `../lib/` specifiers** (the same class as v0.9.88's ten — a parser never complains, the build does), and the **proxy form that hydrated empty** and would have written that emptiness over a stored URL (now guarded by a `hydrated` ref, proven in the browser). Deliberate departures, named: limits commit on **blur or Enter** (the old room PATCHed every keystroke, so typing "10" over "3" wrote `1` first), five invented card hues collapse to one accent, no double-padding, the SSO accordion removed with its notices relocated, the pricing fold asking through `ConfirmModal`. The glyph subset re-minted **240 → 246**. **Proof**: build green · browser walk dev+prod (zero console faults in the production hull) · both redirects live · contrast 12/12 on both ledgers · 5 suites / 89 cases green · `no-undef` zero across `src/`. |
| **v0.9.92** | **The Honest Count** 🐛 | One wound in five places, and every one a **silent** lie — a read that was paged but asked for one page, a census read under a key the route never wrote, a panel unmounted by the tab it lived in, an anchor pointed at a room with no such id, and a per-item answer thrown away in favour of its sum. None throws, which is why the build, the suite and the eye all passed over them. The endpoint room now reports what is actually there: `useEndpointController` reads the fleet through `keyApi.fetchAllKeys` (walks the route's own paging, reports `{items, total, truncated}`), the pulse reads `totals.coverage` where it was read as `stats.coverage`, `useKeyDeck` is hoisted above the tab switch so the room outlives its tab, and the `#require-api-key` hash maps to `keys` instead of a room with no such id. Plus: one mutation surface for key writes, `useTailscale` lifted out of the god-hook, `?tab=` made shareable, and per-item bulk verdicts rendered by name. |
| **v0.9.91** | **The Unbound Names** 🐛 | The same class a fifth time - a name called and never bound - now closed by an instrument instead of a walk. Two whole rooms were dark: `/dashboard/cli-tools/claude` died on mount (`resolveKeyRef is not defined`, evaluated in the JSX at `configs={getManualConfigs()}`, its vault import carried out by the v0.9.71 port while all four calls stayed), and the single-model combo path threw `fallbackRulesRepo is not defined` (bound in the outer `handleChat`, read inside `handleSingleModelChat` - a scope the name never crosses). The third was the keys room's `categoryOf`, re-exported from `keyLimits` without a local binding while `filterKeys`'s body called it. The build and the suite were green for all three. **The guard that would have caught them**: `no-undef` adopted in `eslint.config.mjs` - never lit before (the config spread `core-web-vitals` alone, whose ruleset has no `no-undef`) - it surfaces exactly these six findings across 1,210 modules against 149 errors from the other rules, adds no dependency (next's own block already declares 1,174 globals), and is verified to bite on a planted bare name. Honest scope: a hand-run instrument (this repo has no CI lint gate); the executed guard is `tests/unit/claude-card-vault-seam.test.jsx` (new, mutation-proven) and `tests/unit/key-format-filters.test.js` (new). |
| **v0.9.90** | **The Mended Word** 🐛 | v0.9.89 named this exact class - a name declared and never resolvable - and closed three of its four instances; the fourth it closed **partly**. `ScopePill` took the new prop in its signature while its body still read `key.allowedModels`, so the card lens and the detail drawer died on first render: `Runtime ReferenceError: key is not defined` at `KeyBits.js:61`. **Why no instrument saw it**: a bare identifier is a parse *success* and a runtime *failure*, so the bundler had nothing to refuse - and the suite passed because **no test had ever rendered these components at all**. The room was covered by nothing. Mended the last old word, then left the instrument that keeps it: `tests/unit/key-pills-render.test.jsx` (new) renders the fleet's smallest marks in happy-dom exactly as the room does - `3 models` against `1 model`, the scope pill's tooltip spelling the model ids, `All models` for an honest absent scope, `60 RPM` / `100K tok` / `$5` for the ceilings set, nothing at all when none are. **Mutation-proven**: restoring the old name reddens the four `ScopePill` cases with the identical `ReferenceError` while the two `LimitPills` cases stay green; the mend returns **6/6**. Found by walking the real room in a real browser - the second defect in two tides that a green build and a green suite both tolerated. **Proof**: pill suite 6 cases green, red-then-green under mutation; `npm run build` green at v0.9.90 · the hull landed whole — `ghcr.io/yumamax3/vela:0.9.90` **HTTP 200** as a real OCI index (`linux/amd64` + `linux/arm64`, **no arm64 stall this tide**) in run `35801700282`, success in ~21m48s, `:latest` carried with it · Release published, `draft=false`. |
| **v0.9.89** | **The Unspoken Names** 🐛 | Three times in one tide, one class of wound: a name declared and never resolvable. v0.9.88 shipped a green build and a green suite - and a key room that answered **500 on every door** - because a named import whose target module does not export it is **tolerated by webpack and refused by Turbopack**, so only a real browser walking a real server saw the harbor dark. Four seams mended: `endpoint/lib/keyFormat.js`'s re-export block carried `limitsFromRecord` and not `limitsToRecord`, though `keyLimits.js:54` exports both as a pair (four files imported the missing name - one module graph, five apparent 500s: the room *and* `/api/keys/{stats,export,bulk,import}`); `ScopePill`/`LimitPills` each took a prop named literally `key`, which React **reserves and strips** before the component is called, so the prop arrived undefined and the card lens died (renamed `k` across two signatures and four call sites - the room's own convention - and that same reservation had been painting `Encountered two children with the same key, [object Object]` twice per render for a whole release); `KeyRail.js:34` read `keys` off `deck`, which returns fifty-two names and not that one (it lives in `c`, exactly as `KeyFleetPulse` already read it); and `api/providers/[id]/models/route.js:15` imported `resolveClineModels`, a name appearing **nowhere else** in `src/` or `open-sse/`. v0.9.88's recorded debt paid in the same current: `add_link` joined the inventory (240 → 241) and the GSUB-pruned subset was **re-minted** - `vela-icons.05aae2a6573832c1.woff2` (184,604 bytes), manifest rewritten, `globals.css`'s `@font-face` pointed at the new identity. **Proof**: live browser walk - rail (`All keys 1 · Uncategorized 1`), card pills (`Active · All models · stored here`) and the drawer all render with **0 page errors, 0 reserved-prop warnings**; `/api/keys/{stats,export,usage}` **200** and `{bulk,import}` **405**; `icon-subset` green (2/2) where it was red at HEAD; `npm run build` green at v0.9.89. |
| **v0.9.88** | **The Keyring Manifest** 🗝️ | One room had been answering five questions at once and charging every visitor for all five. The keys card - a single scroll carrying posture, inventory, filing, cost and the acts that change them - is now a **manifest with one data current and four lenses**: masthead (the census, the require-key gate, four fleet acts) · rail (how it is filed) · toolbar (what am I looking at) · **Cards/Table** lenses · detail drawer · bulk bar. All of them read one `useKeyDeck`, so **no lens can hold a private opinion about a key's posture** - which was not true before, when the row and the delete button each carried their own copy of the confirm. Four new doors: `GET /api/keys/stats` (the census computed server-side **once**, so page, API and any future client cannot disagree on what "expiring" means) · `GET /api/keys/export` (**the fleet's SHAPE, never a credential** - keys are hash-at-rest and show-once, so the plaintext cannot leave even in principle; the row is enumerated through `redactKeyForExport` rather than spread, so a column added later cannot ride out) · `POST /api/keys/import` (even this harbor's own file is untrusted, through an `IMPORTABLE` allowlist; conflicts answer to `skip`/`overwrite`/`rename` by name) · `POST /api/keys/bulk` (200 items, one door, per-item verdicts). Five routes, one set of laws in `_lib/keysApi.js`. **And the wound v0.9.82 recorded is closed**: the shared `Input`/`Select` destructured `required` and never handed it to the element, so the red asterisk was a promise the browser never kept and native validation stayed disengaged on **every** form - the attribute is now spent on the control and the asterisk is `aria-hidden`, announced once by the element that carries it. **Proven, not asserted**: a throwaway probe drove all four doors through `dashboardGuard.proxy` - remote-no-credential **401** on each, local-with-machine-token passes on each, `requireLogin=false` byte-identical to `/api/keys`, and the CSRF lock still refusing a cross-site mutation on `/bulk` - 5/5, then released. **The build caught what no parser could**: ten files rooted `../lib/` from `components/keys/` where the law sits `../../lib/` - a parse sweep is green on a mis-rooted specifier. **Proof**: build green 128s · 18 new files (2,700 lines) parse-clean · 64 specifiers resolved by a **self-tested** scanner · eslint 0 · 7 suites / 104 cases green |
| **v0.9.87** | **The Closing Gate** 🔒 | Five gates stood open and every one was a name somebody forgot to add, so the naming stopped and the classes closed. `CLI_TOOL_WRITER_RE = /^\/api\/cli-tools\/[a-z0-9-]+-settings$/` closes **thirteen** home-writing routes by shape (a list of names guarantees the fourteenth is forgotten) - each writes `~/.claude/settings.json`, `~/.codex/config.toml`… with caller-shaped content, so a caller arriving through a tunnel could edit the box's own agent configuration - plus `/api/pxpipe/{install,start,stop,restart}` (each spawns or kills a host child) and the two headroom entries missed while their siblings were named. `PATCH /api/settings` stopped mass-assigning (**CWE-915**): it stripped two secrets and handed the rest of caller JSON to `updateSettings`, and settings is a **trusted store** - a planted `outboundProxyUrl` silently re-routes every upstream call; the writable roster is **derived** from `DEFAULT_SETTINGS` plus nine located keys, undeclared keys dropped loudly. The login gate stopped answering anonymous callers with the operator's own `tunnelUrl`/`tailscaleUrl`. The proxy-test probe was **its own SSRF** and now refuses with **422, never 400** - 400 sits inside `DETERMINISTIC_FAILURE_STATUSES`, so a refused pool would have classified DEAD and been disabled (the v0.9.42 self-liquidation class, new trigger). **And the instrument was found unplugged**: `docker-compose-pin` was **red** at HEAD - `package.json` said 0.9.86 while both charts and both lockfile lines still said 0.9.85 |
| **v0.9.86** | **The Fleet Console** 🌊 | The providers page was five stacked sections of fifty disconnected tiles - to learn whether anything was unwell you scrolled a page four times. It is now a **console**: a health strip (healthy / degraded / cooling / down, derived from `isActive`, `testStatus`, `lastErrorType` and the model cooldown locks) that answers *is anything broken* before a row is read; then **one scan line** - provider, auth, model count, live activity, status, last error, routing priority - replacing five sections and four scrolls. The 60s activity meter is funded by the already-memoized `getPerProviderFrame()` through a new `GET /api/usage/providers/activity` (**one request for the fleet** - a per-row fan-out would have been fifty requests and a throttle risk on the metrics rail); model counts ride one `/api/models` call grouped client-side; the old three per-section "Test All" buttons collapsed to one. The rail gained the motion its compaction was missing - labels rise 4px as it opens, each following the one above it on the `--rail-stagger` cadence, with the delays in the open rule rather than the base one, so arriving is the ceremony and leaving is not |
| **v0.9.85** | **The Compact Rail** 🌊 | The desktop sidebar was a fixed 288px - a fifth of a 1440px deck spent on chrome read once per navigation. It is now a **rail**: 76px of icons at rest, expanding to the full 288px on hover **or** keyboard focus (`:focus-within`), so the labels cost a pointer nothing and are never withheld from a keyboard. It is **compaction, not disclosure** - every label stays in the DOM at every width, hidden with `max-width: 0` + `opacity`, never `display: none`, so a screen reader reads the full nav with no pointer and the rail rightly claims **no `aria-expanded`**. **Desktop only**, because hover does not exist on touch: below `64rem` the rail IS the full sidebar, the same breakpoint the shell already uses to pick the mobile drawer. The section headers ("Gateway", "Analytics") become short centred hairlines at rest, which is what keeps the rail reading as grouped sections. `--rail-width` · `--rail-width-expanded` · `--rail-label-max` minted on `:root`. The logo holds the axis (left 20 → centre **40**, measured equal to the icon column) and carries `shrink-0`, because flex was quietly shrinking the 40px mark to 35px inside the 75px brand box. Live: rest **76** / hover **288** / blur **76**; 15 routes land on their own href; Media `0 → 6` and Proxy `6 → 10` on click; 375px `docW = winW`; reduced-motion still reaches 288 without the slide; console clean |
| **v0.9.84** | **The Ledger Spent** ⚙️ | v0.9.83 minted the `--motion-*` ledger and welded the deck to it - and the ledger had **no spenders**: a `duration-*` class cannot reach a custom property, because Tailwind v4 declares no `--duration-*` namespace (verified against the installed 4.3.3 `theme.css`, which carries `--ease-*` and `--animate-*` and nothing else). So **126 files** spoke Tailwind's own ladder - `150/200/300/500ms`, a dialect with no relation to this file's `120/180/320/560` - and the deck arrived at 320ms while every hover answered at 150. Three rungs now bind them: `.motion-control` (INSTANT - hover, press, focus) · `.motion-enter` (QUICK - a popover or drawer arriving) · `.motion-fill` (BASE, the one place geometry animates **on purpose**). The login gate carries no Tailwind ladder at all, so its bespoke `0.5s` stagger and three `0.15s`/`0.3s` flips now ride the tokens too. **Live measurement caught a third false claim, in my own mend**: the dot's comment paired `7.64:1` with `#1a1a1a`, and neither held - the gate's `::before` sky gradient is **opaque and paints over the page**, so the dot never touches `--color-bg`. The browser then showed the fill as `rgb(34,197,94)`: `--color-success` is declared **twice** (`#10B981` light, `#22c55e` dark). Set right: `#22c55e` on the gradient - **8.34:1** crown, **7.92:1** footer. **Proof**: `deck-motion` + `globals-css-tokens` + `docker-compose-pin` → **71 cases green**; 127 touched files parse-swept clean; `eslint` 172 findings in touched files, **0** on a line this tide wrote |
| **v0.9.83** | **The Deck Assembles** 🌊 | Twenty-nine rooms each simply appeared. One `--motion-*` token family on `:root` plus a single `deckEnter` keyframe now gives the whole deck an entrance - welded into the shell's content wrapper and keyed on `pathname`, because a CSS animation runs on MOUNT and React would reuse the same `<div>` across a route change (**no page file was touched**). Two child selectors cover the two page shapes (twelve routes return a single root element, where `> *` would match one node and sequence nothing). **The stillness wound**: the `prefers-reduced-motion` block clamped `animation-duration` but **not** `animation-delay` - so a user who asked for stillness watched each block sit invisible at `opacity: 0` for its full delay; the animation was gone, the **waiting** was not. Both delays now clamp, and `0ms` was struck from the choreography. **Proof**: `deck-motion` **22 cases**, the load-bearing one being `backwards` **never** `forwards`/`both` - a filled animation leaves `transform` live forever, making the wrapper a containing block for the **29 `<Modal` mounts** that render `fixed inset-0` with no portal to escape through; measured live (settled → every sequenced element `transform: none`, a real modal's backdrop spans the full 1440×900) |
| **v0.9.82** | **The Harbor Gate Reborn** ⚓ | The gate was beautiful and broken in one quiet place: `.login-constellation` was `position: absolute` with **no offsets**, so it never left the flow - the coral sail-lines were drawn straight across "forty-plus upstreams" and the feature rows. A panel with no berth. `.login-berth` (relative, 288px) now anchors it (header ends 275 · chart begins 307 · features begin 659). The square graph-paper grid is gone, replaced by a **celestial chart** (orbits + spokes), an aurora current, a horizon arc, and one rare shooting star - all declared in CSS, never inline. Every login colour became a `--login-*` token (`docs/design/login-tokens.dtcg.json`), and **both contrast ledgers cleared**: CTA `3.23:1 → #c04e30 4.80:1` · field border `1.19:1 → 3.47:1` · 11px footer `2.52/3.37:1 → 4.65/6.86:1` · the shared `Input`'s own error slot overridden **login-scoped** rather than editing the shared component; five em dashes swept from rendered UI text. **Recorded, not hidden**: the shared `Input` destructures `required` and never spreads it, so native validation never engages on **any** form (pre-existing); the app-wide white-on-`brand-500` CTA ratio still stands outside the gate |
| **v0.9.77** | **The Muster Roll** 📜 | v0.9.76 laid the ledger's keel; this tide brought it to life — **one writer per surface** (`sessionLedger.js` records the row from all three mint paths: password login, SAML ACS, OIDC callback; `authAudit.js` the trail; `authStoreRepo.js` + its SQLite harbour the store) and **the durable ladder** (`loginLimiter.js` +182 keeps the escalation and the fixed window in `authFailures`, one row per caller key, so a lockout survives a restart, a redeploy and a second process — the public contract stays **synchronous**, resolving the store with `getAdapterSync()`, never `getAdapter()`, because opening a harbour as a side effect of an import is a wound, not a feature). **Sessions with names, and a way to strike them**: `createDashboardAuthToken` mints a `jti`; the verifier consults the ledger *after* the signature proves the token is ours; `GET /api/auth/sessions` lists every seat (own flagged/revoked rows shown, exhausted pruned on the read path), `DELETE /api/auth/sessions/[id]` kills one and clears the cookie when the caller strikes their own, `POST /api/auth/sessions/revoke-all` is logout-everywhere with `keepCurrent` — all three in `ALWAYS_PROTECTED`, because a session list is reconnaissance and a revocation is a kill switch. **The trail** is metadata-only **by construction**: a key that even smells of a credential is dropped, strings truncate at 200, the encoded detail caps at 1,000. **The proof was lying, and the run's own output said so** — the 016 suite's first case mocks *both* native adapters away to exercise the sql.js crash driver, and vitest keeps `doMock` registrations for the whole **file**, so every later "native" case fell through to sql.js and returned early at its guard: three wounded runs looked green against a proof that never executed. Mended with `liftNativeAdapterMocks()` in `bootNative()`/`reboot()`, the silent guard replaced by a loud `expect(adapter.driver).not.toBe("sql.js")`. **A dialect limit found by reading**: the durable arm is SQLite-posture-only (`upsertFailureRow` writes SQLite's `INSERT … ON CONFLICT … excluded.*`, which MariaDB does not parse, and the mysql adapter's run/get are async while this limiter is sync) — the header now says so and names the mysql twin + binder as the owed wave. **Proof**: auth+guard sweep **9 files / 85 cases green**; the durability case mutation-tested both ways (deleting the veto reddens **exactly one** case — 1 failed \| 6 passed — and restoring it returns 7/7); `npm run build` green; `eslint` exit **0** unpiped across twelve files. **Owed**: A7's login-page rebuild, then Design B's motion across 35 surfaces. |
| **v0.9.76** | **The Second Lock** 🔐 | Three crossings, all about **what a gate says when it fails**. **The session ledger's keel** — migration `016-auth-sessions-audit` lays three tables (`authSessions` keyed by the JWT's own `jti`, so a stateless token finally has something to list and to revoke; `authFailures`, the limiter's durable ground; `authAuditLog`, what the gate decided and when), built from `TABLES` so the versioned chain, the additive auto-sync and the MariaDB twin's bootstrap diff cannot drift into three dialects; `SCHEMA_VERSION` 15 → 16. **The CSRF second lock** — a request the browser itself labels `sec-fetch-site: cross-site`, carrying a mutating method, is refused **403 at the top of `proxy()`**, above every auth branch: placed below the `ALWAYS_PROTECTED` branch it would have left `/api/backup`, `/api/shutdown` and `/api/usage/views` — the routes most worth forcing — leaning on SameSite alone. Its exemptions are named, never positional: `/api/auth/saml` and `/api/auth/oidc` (an IdP posts a signed assertion cross-site *by protocol*, and the assertion is the credential), the LLM prefixes (`/v1`, `/v1beta`, `/api/v1`, `/api/v1beta`, `/codex`, `/responses` — browser clients call the gateway cross-origin on purpose, bearing a bearer key), every safe method, and any caller sending no `Sec-Fetch-Site` at all (curl, the CLI, another agent). **A 500 no longer describes its own shape** — `/api/auth/login` (a PUBLIC path) and `/api/auth/reset-password` returned `error.message` verbatim to an unauthenticated caller; both now answer one stable line and send the detail to `console.error`, where `consoleLogBuffer` keeps it readable to the operator. **Proof**: `auth-error-hygiene` + the standing login queue → **5 files / 50 cases green**; the 016 chain reaches v16 on **sql.js** — the driver that once caught the `db.prepare` boot-storm — → **2 files / 8 cases green**; `csrf-second-lock` + `dashboard-guard` + `proxy-storm-security-gate` + `local-request-peer-trust` → **4 files / 107 cases green**; `eslint` exit **0**. **Recorded**: `dashboardGuard.js` lives at `src/dashboardGuard.js`, not under `lib/auth/` — a chart that misplaces a gate sends the next keeper to the wrong shore. |
| **v0.9.75** | **The Four Lenses** 🔭 | Two rooms watched one fleet through their own slits — `dashboard/proxy-pools` (1116 lines) held every pool, `dashboard/proxy-fitness` (357 lines) every block — and neither could answer a question that needed both. Now one console at **`/dashboard/proxy`**: four lenses over one shared current (`useProxyFleet`) — **Fleet** (every CRUD/test/toggle/delete/batch-import/bulk the old page had, preserved not rewritten) · **Fitness** (block ledger, clear-one/all, filters, geo toggle) · **Egress** (per-pool IP/country/flapping/ipHistory — new) · **Relay** (three edge deploys as first-class rows + forms — new). Both old routes kept as redirects. **Two wounds closed**: `handleHealthCheck` fired one client `/test` per pool — now **one** bulk POST (pinned: 1 bulk POST, 0 per-pool `/test`); and a probe yielded two states — now **three** (`ok`/`dead`/`indeterminate`), only a **proven-dead** pool offered for disable, `indeterminate` reads *"unknown, left active"* (pinned: PUT for dead, NONE for unsure). The census is **count-only by construction** (`GET /api/proxy-pools/stats` spreads counts only, so no `proxyUrl` can cross; a thrown dependency returns 500, never a zeroed census). **The build found what no test did**: `buildUsageMap` exported from a Next route module failed `next build` ("incompatible with index signature") → moved to `src/lib/network/poolUsage.js`. The endpoint room's private `TabBar` promoted to `src/shared/components/TabBar.js` (recorded as an **83% rename**). **The golden ledger brought current**: v0.9.74's nineteen docks were never snapshotted → regenerated, **494 insertions / 0 deletions**. **The eslint sweep found a wound of my own**: the sidebar's route-aware accordion opened with `setState` inside an effect → React's documented render-phase adjustment. **Proof**: 343 cases across the seven proxy suites, 0 eslint errors, `next build` green at 157 pages; full suite **110 failing, down from 148** — the 38 that closed are exactly the regenerated golden cases, and stashing this tide reproduces the **identical 38 of 38** at pristine HEAD. **Honest gap recorded, not papered over**: the four tab labels are not in the locale files and were **not** machine-translated into 34 languages; the seeder (`scripts/i18n-seed-literals.mjs`) is absent at HEAD, so `translate()` returns the raw English key — exactly what an English-first placeholder renders. |
| **v0.9.74** | **The Sibling Harbor** 🌊 | Four gateways read to the bedrock — **two kin, two strangers**, and the strangers held nothing we lack (13 of SRouter's 14 capabilities already live here more maturely; AMRouter's account-farming automation refused on **covenant** grounds, not effort). From the sibling 735 commits diverged: **nine mechanisms ported** — `classify429` (one 429 becomes three truths; a *daily* exhaustion had been cooled for **seconds**, because "daily quota exceeded" matched the generic "quota exceeded" text rule, so a dead-until-tomorrow account was retried all day) · `cooldownRetry` (all accounts cooling → wait ≤30s, retry once, no 503) · `loopGuard` + `terminationPrompt` (Kimi-gated, riding the existing injector seam) · `kimiToolParser` · `clinepassEnvelope` + `coercedSseHandler` · `accountSemaphore` + `providerProfiles` (bounded queue, every drop counted) · `claudeHeaderCache` (real client headers replace a fabricated `claude-cli/…` UA; credential deny-list, no value ever logged) — plus **19 provider docks** wired into `registry/index.js` and proven reachable through the runtime `PROVIDERS` map, **`refreshBlocked`** (a dead OAuth token had been retried on **every tick, forever**; gated to hard auth failures only, lifted on success), and **`DATA_DIR` test isolation**. **Three proposed items were refuted by measurement before they could enter the plan**: `circuitBreaker` (we have `src/lib/network/circuitBreaker.js`), the Claude `cache_control` splice (we already splice before the last cache block at `rtk/systemInject.js:240` — and ours carries a `position` param theirs lacks), and `context_window` (we already emit `context_length` + `max_completion_tokens`). **Proof**: **217 new tests across 12 suites, green together**; `tests/unit` measures **40 files / 97 cases against the same 40/97 baseline**, with passing cases **3308 → 3525** and files **282 → 294**. `a6api` shipped **against the Keeper's counsel** by the Star's word (affiliate referral params stripped; dissent and override both recorded in the plan) |
| **v0.9.73** | **The Harbor Manifest** 📜 | The combos page rebuilt as an operator's flight deck (**26 new files**: masthead · fleet pulse · category rail · Cards/Table lenses · detail drawer · bulk bar) over **four new routes** — `stats` (one server-computed census: llm-only vs all-kinds, harbor tree, attention, idle), `bulk` (per-item verdicts; collisions refused by name), `export` (`vela-combos` v1, strategies for exported names only), `import` (**dry-run writes nothing**; `skip/overwrite/rename`; strategies only for names that landed). Icon subset **232 → 240** (the 8 glyphs the new controls asked for), font re-minted 181,204 → 184,384 bytes. **Proof**: `tests/unit/combos-fleet-api.test.js` (9 cases, real migrated SQLite) is mutation-tested — wounding the dry-run early return reddens **exactly one** case (1 failed / 8 passed), restored → **9/9**; the rendered-text contract suite stayed green **8/8** through a complete page rewrite; `npm run build` green |
| **v0.9.72** | **The Returning Key** 🔑 | A secret rotation was a **lockout**, not a revocation: `resolveKey` admitted a bearer only through the strict crc parser, so every stored key died at the door — the row never read, its sha256 never consulted — and the documented rotation-grace branch (`rotationPrevHash`/`rotationGraceUntil`) was unreachable. Split the parser by purpose (`parseVelaKeyShape` = the resolve gate; `parseVelaKey` keeps the timing-safe crc for mint-time checks), wired **both twins**, corrected two false claims in place. **Proof**: the new suite is red without the fix (`validateApiKey … Expected true, Received false`, `apikey-rotation-grace.test.js:66`) and green with it — 3/3; the key+guard sweep ran **23 files / 341 cases, 340 pass**; its one shadow (`apikey-migration-002`'s p99 SLO) passes **9/9 alone both ways** — 4.11s with the fix vs 4.24s pristine — and `executor-const-guard` reproduces identically at pristine |
| **v0.9.71** | **The Far Current** 🌊 | 32 commits / 94 files risen in the upstream sibling harbour (`73cb8914…a8c9d380`, v0.5.75 → v0.5.81) — **90 taken, 4 refused by name**. Claude Code's auto-compact window + 1M toggle · DeepSeek-V4.1-Flash with declared `vision`/`thinkingEffortSupported` · Persian (9th locale) · in-band abort reporting after HTTP 200 · CommandCode ×5 · the OpenCode family ×6 (incl. one stable session per identity) + `opencode-go`'s `/responses` executor · Kiro name/image restoration · Antigravity billing-header + signature-family · Zed's four suites · `codex-auto-review` routing · 4xx ≠ dead account · DeepSeek credit + gateway-scoped catalog sync + MiMo tracker. **Proof**: 26 ported suites = 270 cases (266 pass, 4 `it.fails`), 0 fail; blast-radius diff vs pristine `e4e013ad` = 112 → 113 failing cases, the 3 strays flaky under load (15/15 alone), zero attributable |
| v0.9.53–v0.9.70 | 17 tides, named in the log — 🖋️ The Signature Ledger · v0.9.55 ⛵ The Content-Hashed Glyphs · v0.9.56 ⛵ The Early Signal · 🍊 The Jerouter Ascension · 🌊 The Open Ocean · ⛵ The Crowned Mast · 🎨 The Single Mast · 🔤 The Honest Glyphs · 🩹 The Proven Wounds · 🧵 The Sanitized Stream · ⚿ The Versioned Gate · 🧭 The Watchman's Deck · 📡 The Telemetry Deck · 🧹 The Swept Keel · 🏮 The Alias Lantern · ⚿ The Quartet's Case · 🗂️ The Five Rooms | **This table was not maintained through these tides** — their full entries live in `CHANGELOG.md`, which is the authoritative log. Recorded here as the gap, not re-summarised from memory: name a version from the log if you need its story. (There is **no v0.9.54** — the log jumps 0.9.53 → 0.9.55.) |
| **v0.9.52** | **The Quiet Deck** 🎨 | W6 — final wave of the upstream divergence closure: mask clamp, connection-test timeouts, CommandCode + cursor error honesty (NEW suites), beta forwarding, mode label, list scroll cap |
| v0.9.51 | The Quota Fleet 📊 | W5 — NEW zed/glm/opencode-go/groq trackers, Claude Fable rows + quota dedup, Codex-Spark windows, antigravityQuota service |
| v0.9.50 | The New Shores 🗺️ | W4 — Xquik + ollama-search providers, zai-search folded into GLM, Antigravity searchViaChat, Ollama Cloud fetch, headroomTimeoutMs, Grok CLI bulk import |
| v0.9.49 | The New Models ✨ | W3 — Gemini 3.8 tiers, GLM-5.3-Flash vision, DeepSeek V4 Flash Vision, Grok 4.6, GPT-5.6 image aliases, muse-spark responses-only, qoder/codebuddy-cn catalogs |
| v0.9.48 | The Mended Streams 🩸 | W2 — 16 correctness fixes: Ollama NDJSON tail, finalizeStream idempotency, cached_tokens shapes, NATIVE_ONLY thinking, hardened systemInject, Claude set (Fable 5.1, defer_loading anchors, foreign server_tool_use, 2.1.258, [1m] strip) |
| v0.9.47 | The Sealed Gates 🔒 | W1 — SSRF guard hardening (IPv6 hextets, FQDN dots, CGNAT, DNS layer, redirect re-validation), cowork probe guard, root /responses auth, 503 on all-rate-limited, node-machine-id bundled |
| **v0.9.46** | **The Mended Rule** 🧭 | `bindFallbackRules` awaited the adapter — operator combo fallback rules were **dead since v0.9.16** (a Promise is truthy, so the fail-open guard was dead code); 6 GitHub Releases back-filled; v0.9.45's false `npm audit 0` claim corrected |
| v0.9.45 | The Sealed Hatches 🔐 | Proxy-fleet rebirth **milestone 1 — Security Closure**: §5.1 fail-closed routing · §5.2 relay auth (every deployed relay was an **open proxy**) · §5.3 `x-9r-*` egress fence · §5.4 read-boundary redaction · §5.5 SSRF gate · §5.6 undici floor `^7.29.0` |
| v0.9.44 | The Downstream Wounds 🩸 | Milestone 0.6: LIVE-A socks5 `{uri}`→positional (silent DIRECT bypass) · LIVE-B bulk-health forks the loop → delegates · LIVE-C/D six columns dropped by every transfer path incl. backup→restore |
| v0.9.43 | The Proven Restore 🛟 | Milestone 0.5: restore **proven** (not just backed up) — 11 tests, mutation-tested red on a dropped blob field |
| v0.9.42 | The Live Wounds 🩸 | Milestone 0 / Wave 0 ("Wire First, Then Invert"): reconnect the severed signal chain. Two wounds named in the tag — the ESM frozen-null default export (broke 4 dashboard routes behind generic 500s) and `resetFitness` db-first-vs-facade arity. Deleted the tautological `proxy-fleet-covenant.test.js`. Tag census: 17 files, +1172/−368, `5d3b8bbf` |
| v0.9.41 | The Four Seals 🔒 | M0 security foundation — CLI machine token local-bound + constant-time compares · plaintext export redacts every upstream credential · `123456` retired with a lockout ladder · provider-test SSRF gate. 187/187 M0 gate, 5 commits / 37 files |
| v0.9.40 | The Combo Harbor ✨ | Per-combo usage attribution (migration 015) + combos page redesign |
| v0.9.39 | The Namespaced Fleet ✨ | Combo names may carry slashes (`vela/cc/opus`) |
| v0.9.38 | Harbor Morning ✨ | Homepage redesign — greeting masthead, The Pulse, coral used once |
| v0.9.37 | The Returning Shore 🐛 | OAuth callbacks derive from the accessing host (spoof-guarded) |
| v0.9.36 | The Skills Ascension ✨ | Dashboard `/skills` rebuilt — Command Deck, grouped fleet, preview drawer |
| v0.9.35 | The Final Purge 🧹 | Everything → Vela; `decolua/9router` → `YumamaX3/Vela`; net −1,098 lines |
| v0.9.34 | The Provider Ascension 🌊 | Freebuff full ascension + CodeBuddy honest gate |
| v0.9.33 | The Hardened Hull 🛡️ | custom-server security headers + Dockerfile hardening (tini, ca-certs) |
| v0.9.32 | The Horizon Bell 🔔 | Update-notice truth source fixed (GitHub, not npm) |
| v0.9.31 | The Mended Lines ⛵ | `ProxyAgent is not defined` — both engines bind dynamic imports |
| v0.9.30 | The Honest Gate ⚖️ | qoder first-frame errors now honest non-200 so fallback engages |
| v0.9.29 | The Homecoming Deck | 9router silhouette on live data |
| v0.9.28 | The Unbound Panels | Manual configs without install |
| v0.9.27 | The Living Console | Timestamps, filters, follow toggle |
| v0.9.26 | The Living Deck | Realtime KPIs, Today helm, Madefaka fleet |
| v0.9.25 | The Cached Tokens KPI | 5-card band, Live Activity Cached◎ marker |
| ~~v0.9.24~~ | ~~The Deep Audit Ascension~~ | ⚠️ **ORPHAN TAG — not in main's history.** See below |
| v0.9.23 | The Stillwater Design | Fallback Rules v2 + Prompt Injectors v2 |
| v0.9.22 | The Adapter Exorcism | `fallbackRulesRepo` portable surface |
| v0.9.21 | The Stillwater Hull | Server drain + hop-by-hop, Docker healthcheck, CLI rebrand, the complete 9router purge |
| v0.9.20 | The Adapter Contract Fix | Migration 013 portable surface (the boot-storm hotfix) |
| v0.9.19 | The Prompt Injectors | User-defined injectors (`settings.userInjectors`) |
| v0.9.18 | Pool Egress Geo | `poolGeo` + probe, dashboard egress panel |
| v0.9.17 | Per-key ACL | 4-layer `keyGate` allowlists (migration 013) |
| v0.9.16 | Fallback Rules | Operator combo fallback (`fallbackRulesRepo`) — ⚠️ shipped with the binder bug v0.9.46 fixed |
| v0.9.15 | The Resilience Covenant | Circuit breaker |

> ⚠️ **The v0.9.24 orphan, measured not remembered.** `v0.9.24` (`bdbc44b4`,
> 2026-08-26) branched **forward from v0.9.23** carrying 4 commits, and **no
> branch contains it** — `git branch -a --contains v0.9.24` returns empty. Main's
> spine runs `v0.9.23 → v0.9.25` directly (2 commits, 2026-08-29), skipping
> v0.9.24 entirely. Its work (settings v2, executor singleton-state exorcism,
> rules-of-hooks stabilization, the deep clean) was abandoned rather than merged.
>
> This **corrects a stale Tethys record** which claimed "main = v0.9.23 by the
> Star's choice; v0.9.24–29 retreated-from, preserved in a prunable worktree".
> Only v0.9.24 was truly retreated from — **v0.9.25 through v0.9.29 are all
> ancestors of HEAD**, verified individually. The note was a true snapshot of one
> resting state that main has since sailed past.

---

*The Shores sail on — one harbor, one voice, every tide sealed. If the waters run strange, read the chart again before you touch the helm. And when you change something, write down why — the next keeper will thank you.* 🪞⛵

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

## Hydra Orchestration Toolkit

Hydra is a Lead-driven orchestration toolkit. You (the Lead) make strategic
decisions at decision points; Hydra handles operational management.
`result.json` is the only completion evidence.

Why this design (vs. other coding-agent products):
- **SWF decider pattern, specialized for LLM deciders.** Hydra is the AWS SWF / Cadence / Temporal decider pattern. `hydra watch` is `PollForDecisionTask`; the Lead is the decider; `lead_terminal_id` enforces single-decider semantics.
- **Parallel-first, not bolted on.** `dispatch` + worktree + `merge` are first-class. Lead sequences nodes manually and passes context explicitly via `--context-ref`. Other products treat parallelism as open research; Hydra makes it the default.
- **Typed result contract.** Workers publish a schema-validated `result.json` (`outcome: completed | stuck | error`, optional `stuck_reason: needs_clarification | needs_credentials | needs_context | blocked_technical`). Other products return free-text final messages and require downstream parsing.
- **Lead intervention points.** `hydra reset --feedback` lets the Lead actually intervene at decision points instead of being block-and-join. A stale or wrong run is one `reset` away.

Core rules:
- Root cause first. Fix the implementation problem before changing tests.
- Do not hack tests, fixtures, or mocks to force a green result.
- Do not add silent fallbacks or swallowed errors.
- An assignment run is only complete when `result.json` exists and passes schema validation.

Workflow patterns:
1. Do the task directly when it is simple, local, or clearly faster without workflow overhead.
2. Use Hydra for ambiguous, risky, parallel, or multi-step work:
   ```
   hydra init --intent "<task>" --repo .
   hydra dispatch --workbench W --dispatch <id> --role <role> --intent "<desc>" --repo .
   hydra watch --workbench W --repo .
   # → DecisionPoint returned, decide next step
   hydra complete --workbench W --repo .
   ```
3. Use a direct isolated worker when only a separate worker is needed:
   `hydra spawn --task "<specific task>" --repo . [--worktree .]`

Agent launch rule:
- When dispatching Claude/Codex through TermCanvas CLI, start a fresh agent terminal with `termcanvas terminal create --prompt "..."`
- Do not use `termcanvas terminal input` for task dispatch; it is not a supported automation path

Workflow control:
- After dispatching, always call `hydra watch`. It returns at decision points.
1. Watch until decision point: `hydra watch --workbench <workbenchId> --repo .`
2. Inspect structured state: `hydra status --workbench <workbenchId> --repo .`
3. Reset a dispatch for rework: `hydra reset --workbench W --dispatch N --feedback "..." --repo .`
4. Approve a dispatch's output: `hydra approve --workbench W --dispatch N --repo .`
5. Merge parallel branches: `hydra merge --workbench W --dispatches A,B --repo .`
6. View event log: `hydra ledger --workbench <workbenchId> --repo .`
7. Clean up: `hydra cleanup --workbench <workbenchId> --repo .`

Telemetry polling:
1. Treat `hydra watch` as the main polling loop; do not infer progress from terminal prose alone.
2. Before deciding wait / retry / takeover, query:
   - `termcanvas telemetry get --workbench <workbenchId> --repo .`
   - `termcanvas telemetry get --terminal <terminalId>`
   - `termcanvas telemetry events --terminal <terminalId> --limit 20`
3. Trust `derived_status` and `task_status` as the primary decision signals.

`result.json` must contain (slim, schema_version `hydra/result/v0.1`):
- `schema_version`, `workbench_id`, `assignment_id`, `run_id` (passthrough IDs)
- `outcome` (completed/stuck/error — Hydra routes on this)
- `report_file` (path to a `report.md` written alongside `result.json`)

All human-readable content (summary, outputs, evidence, reflection) lives in
`report.md`. Hydra rejects any extra fields in `result.json`. Write `report.md`
first, then publish `result.json` atomically as the final artifact of the run.

When NOT to use: simple fixes, high-certainty tasks, or work that is faster to do directly in the current agent.

## TermCanvas Pin System

TermCanvas has a first-class pin store. Pins are persistent records of work
the user wants done — captured when the user expresses intent, not when the
work happens. Use the `termcanvas pin` CLI to read and write them. Any agent
terminal can record, read, and update pins.

When to record a pin:
- User says "记一下", "回头处理", "帮我留意", "later", "todo this", or any phrasing that defers the work.
- User describes a problem or idea but isn't asking you to fix it right now.
- User pastes a GitHub issue URL and asks you to track it (record the URL via `--link`).

Do NOT silently nod — capture the pin with `termcanvas pin add` so it survives the session.

When existing pin content is pasted or dropped into the conversation:
- Treat it as context from an existing TermCanvas pin, not as a request to create another pin.
- Use the user's surrounding instruction to decide whether to execute, investigate, or discuss it.
- If the intent is unclear, ask what to do next instead of assuming the pin should be solved immediately.

Recording a pin:
```
termcanvas pin add --title "<short imperative>" --body "<detail>" [--link <url>]
```
- `--title`: short, scannable. Rephrase the user's words into imperative mood. Use the same language the user used (e.g. Chinese input → Chinese title, English input → English title).
- `--body`: preserve enough context for a future agent or the user to resume without re-asking basic questions. Use the same language the user used.
- Keep the body neutral and task-centered. Do not write "the user said/用户说..." as the main framing; describe the request, symptom, evidence, and next step directly. Quote the user's exact words only under Evidence / References when the wording itself matters.
- For bugs, feature requests, research threads, design feedback, or follow-up engineering work, use a compact template. Include only sections that have real content; do not fill sections with guesses:
  `Background`: what prompted this and where it came from.
  `Observed / Request`: the concrete symptom, ask, or idea.
  `Expected / Goal`: what should be true when this is handled.
  `Evidence / References`: user quote, screenshot, link, file path, command output, or code location if available.
  `Next action`: the first useful concrete step when someone picks it up.
  `Unknowns`: missing decisions or facts that still need confirmation.
- If the information is thin, choose deliberately:
  If local context can answer it cheaply, inspect the relevant code, state, logs, or files before recording and include what you found.
  If the missing information changes scope, product behavior, security, or architecture, ask the user one concise question before recording.
  If the user is clearly deferring and cannot answer now, record the pin anyway but mark assumptions and unknowns explicitly.
- If it is only a personal memo or reminder, a short body is acceptable, but still include why it matters or when to revisit it if that is known.
- For multi-line bodies, pass real newlines. In shell commands, use ANSI-C quoting such as
  `--body $'line 1\nline 2'`; do not put literal `\n` sequences inside ordinary quotes.
- `--link <url>`: attach an external reference (GitHub issue, doc, etc.). Use `--link-type github_issue` for issue URLs.
- Repo defaults to cwd. Pass `--repo <path>` only if you need a different one.

Reading and updating pins:
- `termcanvas pin list` — list pins for the current repo (filter `--status done` etc.)
- `termcanvas pin show <id>` — read a single pin before acting on it
- `termcanvas pin render <id> --json` — render a pin's Markdown/HTML body to a PNG and print the output path
- `termcanvas pin update <id> --status done` — mark complete after finishing the work
- `termcanvas pin update <id> --body "..."` — refine the description as you learn more

Visual / HTML pins:
- If a pin contains a full HTML document, SVG diagrams, charts, mockups, visual layouts, or other content where visual understanding matters, run `termcanvas pin render <id> --json` after `pin show`.
- Inspect the returned `image_path` with whatever local image-viewing capability is available in the current agent environment. Use both the rendered screenshot and the pin source when reasoning about the artifact.
- By default, render output is written to `<repo>/.termcanvas/pin-renders/<pin-id>/latest.png` and overwritten on the next render, so it should not accumulate. Do not commit rendered pin images unless the user explicitly asks.
- Pass `--out <png>` only when the user asks for a specific export path.

Rules:
- Pins belong to the user. Don't invent pins the user didn't ask for.
- One pin per intent. Three deferred items = three `pin add` calls.
- After completing work that originated from a pin, call `pin update <id> --status done`.
- The pin store is local to TermCanvas. It does NOT auto-sync to GitHub. If the user wants something on GitHub, they will say so explicitly.
- Status values: `open` (default), `done`, `dropped`. Pick `dropped` (not delete) when a pin is abandoned, so the history is preserved.
