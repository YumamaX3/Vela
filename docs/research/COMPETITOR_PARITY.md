# Competitor Parity

> *Six harbors, one ledger. Every row names where it was read and how it was judged.*

Measured **2026-12-12** at Vela **v1.2.74** (`dffa7009`). Sourced from three instruments only:
a probe run this tide (`this tide`), the sealed plan's verified sounding (`plan 2026-12-12`),
or a direct upstream-source read (`upstream read`). A row with no source is **UNVERIFIED**.

## The references

| Harbor | URL | HEAD / version | Read how |
|-|-|-|-|
| 9router | https://github.com/decolua/9router | `1742745` · v0.6.1 | fresh clone `C:/tmp/vela-upstreams/9router` |
| 9router-go | https://github.com/luqman-v1/9router-go | `5eb25ea` · 1.9.19-exp.4 | fresh clone |
| VansRouter | https://github.com/Vanszs/VansRouter | `0451070` · v0.92.9 | fresh clone |
| SRouter | https://github.com/seaavey/SRouter | `2dc6254` · v0.2.0 (Rust) | fresh clone |
| AMRouter | https://github.com/ahwanulm/AMRouter | `a6f1a34` | fresh clone |
| 9router-mibp | https://github.com/mhiqrambg/9router-mibp-version | `ae2e5c7` · pkg 1.1.20 | fresh clone |

Vela also carries `source` (decolua/9router) and the sibling remotes in `git remote -v`, but
every read below used the fresh clones, never a README.

## The classification

**PRESENT** · correct and wired · **PARTIAL** · mechanism present, semantics or coverage short ·
**MISSING** · no implementation · **REGRESSED** · once worked, now broken ·
**UNSAFE** · reference has security/ops concerns · **UNVERIFIED** · not enough evidence.

## The matrix

### Providers

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| Provider registry tripod | PRESENT | 216 on disk = 212 imported + 3 hidden + 1 helper; 165 dialable (`this tide`) | all harbors carry a registry | none | — |
| `uiAlias` resolution from registry | PRESENT | `open-sse/services/model.js:21` (`this tide`) | VansRouter `freeTiers.js:54` | none | — |
| Wave B provider lanes | PRESENT | `meta`, `hive`, `desearch`, `opendesign-go`, `deeprelay`, `qwencloud`, `sensenova-intl`, `synthetic`, `sumopod`, `helbi`, `keenable`, `daoxe`, `openadapter`, `commandcode-goat`, `specstream`, `hcnsec` all on disk (`this tide`) | plan 2026-12-12 B1/B2 | none | — |
| `autoclaw` | MISSING | no registry file (`this tide`) | 9router-go `provider_registry.go:893`, OAuth + captcha | deferred — needs OAuth lane + captcha decision | medium |
| `qoder-team` | MISSING | no registry file; `qoder`, `qoder-cn` exist (`this tide`) | 9router-go | deferred | low |
| `specstream` as media shelf (no chat) | PRESENT | `open-sse/providers/registry/specstream.js` `serviceKinds: ["webSearch"]`, no `transport` (`this tide`) | 9router-go `provider_registry.go:1397` | none | — |

### Authentication

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| `postExchange` fatal contract (exchange flow) | PRESENT | `src/lib/oauth/providers/index.js:159-167` marks fatal (`this tide`) | VansRouter `providers.js:1571` (non-catch) | none | — |
| `postExchange` on device flow | PRESENT (mended this tide) | `index.js:204-215` also fatal, but windsurf/trae/zed/nous/github/gemini-cli/iflow/antigravity `mapTokens` read `extra?.…` and tolerate null, so a network flap kills a one-shot login | VansRouter `providers.js:1607-1616` (fatal only where the provider needs it) | split by provider: fatal opt-in (muse) vs best-effort default | medium |
| OpenCode Console device sign-in | PRESENT | `src/lib/oauth/providers/opencode-console.js` (RFC 8628), imported `index.js:40` (`this tide`) | decolua #8 + SRouter #5 | none | — |
| `claudeTlsClient` TLS replay | PRESENT | referenced in `open-sse/executors/default.js` (`this tide`) | decolua #2 | none | — |
| Signed-thinking persistence | PRESENT | `claudeThinkingStore` referenced in `open-sse/executors/claude.js` (`this tide`) | decolua #3 | none | — |
| Auth lock release probes | PRESENT | `open-sse/services/lockReleaseProbe.js`, `src/sse/services/auth.js` (`this tide`) | decolua #4 | none | — |
| Google AI Plan (`gaip`) | PRESENT | `open-sse/executors/google-ai-plan.js`, registry `google-ai-plan.js` (`this tide`) | decolua #1 | none | — |

### Protocol compatibility, translation, streaming

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| `response.incomplete` → finish reason | PRESENT | `open-sse/services/emptyFailover.js:99`, `streamToJsonConverter.js:38-40`, `translator/response/openai-responses.js:543` (`this tide`) | 9router-go #12 | none | — |
| Responses JSON idle timeout → 504 | PRESENT | `runtimeConfig.js:60` `RESPONSES_JSON_IDLE_TIMEOUT_MS` 120s, `open-sse/utils/responsesJsonIdleTimeout.js` (`this tide`) | decolua `runtimeConfig.js:56`, `responsesJsonIdleTimeout.js` | none | — |
| Empty-stream gate (200 then die) | PRESENT | `open-sse/handlers/chatCore/streamingHandler.js:68` (`this tide`) | AMRouter `streamingHandler.js:57` `gateOnFirstProductiveOutput` | diff only for the missing delta | low |
| Codex `response.metadata` handshake | PRESENT | `open-sse/executors/codex.js:23-27` (`this tide`) | decolua #7 | none | — |
| SSE heartbeat frames | PRESENT | `open-sse/utils/sseHeartbeat.js` (`this tide`) | SRouter #3 | none | — |

### Model catalogs

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| MiniMax live discovery | PRESENT | `open-sse/services/minimaxModels.js` via `src/lib/modelsList.js:23` (`this tide`) | decolua #9 | none | — |
| CommandCode live catalog | PRESENT | `open-sse/services/commandcodeModels.js` via `modelsList.js:24` (`this tide`) | VansRouter #8 | none | — |
| TTS catalogs (Eleven v4 Turbo, Fish Drama 3) | PRESENT | `open-sse/config/ttsModels.js:120-128` (`this tide`) | decolua #18 | none | — |
| Kiro `TokenType` surface | PRESENT | `TokenType: API_KEY` / `EXTERNAL_IDP` headers on the executor and control plane (`open-sse/executors/kiro.js:262-292`, `open-sse/services/kiroControlPlane.js:146`, `src/lib/oauth/services/kiro.js:265-307`) (`this tide`, re-sounded) | decolua #13 | none | — |

### Combo strategies and routing

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| Smart Router combo strategy | PRESENT | `open-sse/services/combo.js:383-398` (`smart`, policies, stickiness) (`this tide`) | VansRouter #11 | none | — |
| Account round-robin | PRESENT | plan 2026-12-12 (E2 ALREADY-HAVE) — `src/sse/services/auth.js` `selectConnection` | VansRouter | none (Star's tree untouched) | — |
| Capacity-aware selection | PRESENT | `open-sse/services/capacityAdapter.js` referenced by the plan's sounding | 9router-go, VansRouter | none | — |

### Proxy infrastructure

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| Per-connection proxy binding | PRESENT | `proxyPoolId` read across providers UI + API routes (`this tide`) | VansRouter #V | none | — |
| Proxy fleet + fitness + egress | PRESENT | `src/app/api/proxy-pools/` (17 routes), `src/lib/network/` (`this tide`) | VansRouter | none | — |

### API keys, ACL, quotas

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| Per-key ACL (kinds/providers/combos/models) | PRESENT | `src/sse/services/keyGate.js`; migration 013/024 (`this tide`) | VansRouter, SRouter | none | — |
| Key quotas (5 dimensions) | PRESENT | migration 025 `key-rate-dimensions` (`this tide`) | SRouter #6 (admission) | none | — |
| Key fleet API (stats/export/import/bulk) | PRESENT | `src/app/api/keys/` (7 routes) (`this tide`) | SRouter | none | — |

### Usage, logs, analytics

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| Request attempts ledger | PRESENT | `src/lib/db/requestLedger.js` (Star's in-flight tree), `logs/attempts` route | 9router-go | none — Star's tree | — |
| Usage provider list hides hidden providers | PRESENT (mended this tide) | `src/shared/utils/usageProviders.js` + `tests/unit/usage-provider-list.test.js` (7/7, mutation-proven) | mibp `src/shared/utils/usageProviders.js` | landed | — |
| Log pipeline (events/stream/stats/export) | PRESENT | `src/app/api/logs/` (6 routes) (`this tide`) | 9router-go live logs | none | — |

### Search integrations

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| Search interception | PRESENT | `open-sse/services/searchIntercept.js` (`this tide`) | SRouter #2 | none | — |

### Coding-agent / CLI

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| ACP lanes | PRESENT | registry `agy-acp.js`, `opencode-acp.js` (`this tide`) | 9router-go #15/#16 | none | — |
| CLI presets (cli-tools) | PRESENT | `src/app/api/cli-tools/` (27 routes), dashboard `cli-tools` pages (`this tide`) | decolua, VansRouter | none | — |
| `free-pi` provider | PRESENT | `open-sse/providers/registry/free-pi.js`, `executors/freepi.js` (`this tide`) | 9router-go #18 | none | — |

### Observability

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| Audit OTLP seam | PARTIAL | `src/lib/observ/auditOtlp.js` exists; no consumer found in `src` (`this tide`) | 9router-go #22 | wire or record as seam-only | low |

### Database and migrations

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| Migration chain | PRESENT | `SCHEMA_VERSION = 31`, migrations `001`–`031` (`this tide`) | all | none | — |
| Campaign Union tables | PRESENT, inert | migration 031 (`this tide`) | SRouter #1 | consumers held (E1) | low |

### UI/UX

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| Dashboard rooms | PRESENT | 44 `page.js` under `(dashboard)` (`this tide`) | AMRouter, VansRouter | none | — |
| Theme system | PRESENT | `src/shared/constants/themes.js` register (7 ids + `system`), `[data-theme]` overrides in `src/app/globals.css`, widened GeneralTab picker, pre-paint scheme law (`this tide`) | AMRouter | none | — |

### Security

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| MITM CA key `0600` | PRESENT | `src/mitm/cert/keyPermissions.js`, `rootCA.js:92` (`this tide`) | VansRouter #9 | none | — |
| Dependency floors (node-forge, undici) | PRESENT | `package.json` node-forge ^1.4.4, undici ^7.30.2 (`this tide`) | decolua #21 | none | — |
| no-undef gate | PRESENT | `eslint.config.mjs:35` | mibp | none | — |

### Testing and release

| Capability | Verdict | Vela evidence | Reference evidence | Action | Priority |
|-|-|-|-|-|-|
| Lockfile verifier | PRESENT | `scripts/verify-lockfile-npm10.mjs` wired in the Dockerfile builder before `npm ci` (`this tide`) | mibp G1 | none | — |
| CI fast lane | PRESENT | staged `.github/workflows/ci.yml` (Star's index) | mibp | none — Star's | — |
| Test battery | PRESENT | 570 files on disk, vitest collects 568 (`this tide`, post-seal) | all | none | — |

### Performance and deployment

| Capability | Verdict | Reference | Note |
|-|-|-|-|
| Deployment (Next standalone + Docker + compose) | PRESENT (`this tide`: Dockerfile, compose, custom-server) | all | Rust/Go re-platforms refused by design |
| Performance benchmarks | UNVERIFIED | 9router-go | not measured this tide; no claim made |

## Refused with reason

- **AMRouter signup farm** (Camoufox/2Captcha/Ammail harvesting, Turnstile capture) — covenant; Star precedent v0.9.74.
- **AMRouter `freemodel`/genspark executors** — client-identity impersonation / harvested cookies.
- **Go daily check-in claim loops; `123456` default-password fallback** — covenant / security.
- **VansRouter WARP egress rotation, public free-proxy auto-import, `allowRemoteNoApiKey`, egress-bench rotation** — unproven-200 WARP, MitM-by-listing, keyless remote door.
- **Mibp `custom-server-hooks.mjs` seam + full-src Docker overlay** — Vela deleted the fs-path import deliberately (2026-09-30).
- **SRouter Rust engine + specta; 9router-go single binary + embedded Svelte** — architecture refusals, not feature refusals.

## What this tide changed

- `src/shared/utils/usageProviders.js` (new) + `src/shared/components/UsageStats.js` (rewired) +
  `tests/unit/usage-provider-list.test.js` (new, 7 cases) — the usage provider list now hides
  hidden providers from BOTH sources, with the guard mutation-proven.
