---
title: ADR — The Five-Current Carry — Vela's Full Upstream Convergence v2
date: 2026-11-28
status: published (sealed by the Star's word 2026-11-28; window closed early by the Star at Gate 18/pre-seal; build begins at Wave 0)
supersedes: VELA_UPSTREAM_CARRY_V05116_PLAN
superseded_by: —
category: vela
risk: high
ceremony: the-stillwater-mirror full twenty-phase, seven adversarial gates (Gate 5 REVISE×24 absorbed; Gate 7 REVISE×8 absorbed; Gate 11 composite 3.8 refined; Gate 17 REVISE×18 absorbed — sequencing v3; Gate 18 REVISE×11 absorbed — pre-seal corrections verified by fresh reads)
---

# The Five-Current Carry — Vela's Full Upstream Convergence v2

> *Five currents reach this shore, and I carry them whole — but the carrying is charted, gated, and proven before the first stone is lifted.* 🌊

## 1 · Context & Problem Statement

Vela (v1.2.71, forked from decolua/9router at v0.2.43, ~1,450 commits ahead) fully carried upstream v0.5.116 as v1.2.71 — the `source` current's delta is **zero**. But five sibling/upstream currents hold behavioral deltas (four verified by scout source-reads; one — vans — provisionally clean on the swept range), and Vela's own house holds four proven defects. The Star's commission (2026-11-28): *"fully upgrade Vela — bring in every feature and fix from all of Vela's upstreams."*

**The five currents, measured 2026-11-28:**

| Current | Origin | Tip | Drift | Register |
|---|---|---|---|---|
| 🟢 source | decolua/9router | v0.5.116 (2026-11-08) | **delta 0** — carried whole | closed at v1.2.71 |
| 🟢 mibp | mhiqrambg/9router-mibp-version | ae2e5c7 (2026-11-22) | 1,560 unique commits; 75-row register | PORT: capacity-adapter trio, failed-request ledger, capability overrides, vision routing, combos-only, lane-rejection learning |
| 🟢 luqman-go | luqman-v1/9router-go | 812a838 v1.9.18-exp.1 (2026-11-27) | 898 commits since Vela's v1.0.94 carry | PORT: combo cluster (nested chains, weighted RR, first-token deadline, budgets), per-model breaker, session affinity, API surface |
| 🟡 sr | seaavey/SRouter (Rust/Axum) | 2dc6254 (2026-11-03) | 849 commits; behavior-level only | PORT: tenant portal, search-tool interception, Claude pairing guard, SSE keep-alive, bare gemini stems, scoped-export gzip |
| 🟠 am | ahwanulm/AMRouter (orphan history) | (2026-08-12) | 266 commits | PORT: Genspark provider+automation, Grok automation, CF Workers automation, MAX_FALLBACK_ATTEMPTS |
| 🔴 vans | Vanszs/VansRouter | **4da89c6ae v0.91.90 (2026-11-01)** — corrected at Gate 18; the scouts swept the old `vans/master` line (dd15d162f, 2026-05-07); `vans/main` moved to a v0.91.x line after that sweep | certification **provisional**: no PORT rows in the swept range; the unswept v0.91.x line is a named re-verification row in W0's register mint | 9 CHECK rows out of scope, re-open trigger named |

**The charter decisions (Star's explicit word, 2026-11-28 — recorded verbatim from this session's `ask`-gate answers, the session's structured decision record):**
- **Tenant portal: PORT** — the Star selected `portal: "port"` at the Q1 scope gate (2026-11-28, this session): *"Port it — Vela grows a tenant surface; the one-seat charter is amended by this plan."* Supersedes migration 017's "ONE USER BY DESIGN" decree (2026-09-26).
- **Automation suite: PORT** — the Star selected `automation: "port"` at the Q2 scope gate (2026-11-28, this session), over the Mirror's 🟡 hedged counsel to reject: *"Port everything — automation suite included, my infrastructure, my risk."* Supersedes the 2026-10-21 sibling-inventory §4 refusal. Bans borne by the Star; per-account toggles; disabled-by-default; kill-switch.
- The Wave-0 CAMPAIGN.md mint re-records both decrees verbatim with their gate-question text, so the record survives in the repo, not only in this session.

**The in-house defects (four, proven by the scouts' source reads, to be mended regardless of ports):**
1. `appendRequestLog` is a no-op in both twins (`sqlite/usageRepo.js:1073`, `mysql/usageRepo.js:1065`) while `chatCore.js:522,619,683` calls it per attempt — failed requests vanish from the logs.
2. `capacityAdapter.stripHistoryForContext` (`open-sse/services/capacityAdapter.js:117-155`) cuts tool-call pairs mid-conversation and middle-drops history even when it fits the budget.
3. No global upstream concurrency cap exists (per-key caps only) — saturation multiplies without a net.
4. `chatSettings.semaphoreEnabled` is read at `chat.js:364` but declared in neither `DEFAULT_SETTINGS` nor `WRITABLE_SETTING_KEYS` — the existing kill-switch is unreachable from the settings API.

## 2 · Non-Goals (each with its refusal)

- **9router-go file-merge**: its Go + chi + embedded-Svelte stack shares no tree with Vela's Next.js/Node. Behavior-level ports only; the tree diff (+666k/−383k) is a scope signal, not a portability plan.
- **SRouter stack rows** (Rust/Axum runtime, SQLite v5 schema, `SROUTER_*` env surface, boot password-reset semantics): conflicting with Vela's stored-hash authority and Drizzle dual-dialect repos. REJECTED.
- **AM rebranding / language-picker removal / donate link / port 5177 / freshest-first account sorting** (superseded by modelLock exclusion): Vela's own brand and existing mechanisms cover these. REJECTED.
- **vans DATA_DIR redirect / 9remote removal / palette rebrand**: inapplicable to Vela's chart. REJECTED.
- **Upstream leftovers re-port** (Nace, Runcrate, Ollama-local, MiniMax lease): already carried at v1.2.71. NATIVE — re-derivation pass only.
- **Perch CLI provider**: removed upstream itself (`af79f3595`). Dead lane.
- **Docker alias hooks from mibp**: Vela already ships a superset src-mirror closure (`Dockerfile:96-118`). EXTEND-only when a new spawned module needs runtime deps.
- **Zero-config free stack / combo advisor / skills evaluator / catalog feed-seed search** (Pro register rows at lines 70, 86, 87, 88 — verified PORT there, **not** REJECT): carried by **W14d** (dashboard/UX) like the register's own Wave-7 grouping intends. The register's genuine REJECT roster (branding, violet signature, default port 20127, update-checker rewiring, modder socials/donate, Electron packaging — `docs/9router-pro-port-register.md:102-106`) is inherited whole as Vela's non-goals. The four dashboard features may still be individually descoped at W14d if their cost exceeds their worth — with the register row's re-open trigger recording each descope. (Corrected at Gate 18: the earlier draft miscited these four as rejected; the blade was right.)
- **Shared-counter semaphore across instances**: the global cap is per-process, advisory under multiple worktrees/instances (singleInstance.js documents single-process posture). Named non-goal; re-open if multi-instance becomes real.
- **Migration `down` paths**: Vela migrations are forward-only by law; the proof is up-from-pre-031 fixture + fresh-install parity, never a down script.

## 3 · Chosen Design — the Compound v2, "Causeway with Kernels"

Three approaches were generated independently (sequencing-first, architecture-first, governance-first), compounded, then twice revised under adversarial challenge (Gate 7 REVISE×8, Gate 11 five judges composite 3.8). The design takes the Causeway's green-boundary wave spine, the Kernel's single-truth architecture, and the Register's honest governance, with every seam owned by exactly one wave.

### 3.1 The 21 seal units (branch `feat/five-current-carry`)

| Wave | Size | Delivers | Exit criteria (checkable) |
|---|---|---|---|
| **W0** Chart & freeze | S | Baseline frozen: two consecutive identical vitest runs, sha256 of `known-fails.txt` (28), six snapshot verifiers hashed; register minted (stable IDs `MEND-/MIBP-/9RG-/SRO-/AM-/PRO-/CHT-`), lane map, wave cards, CAMPAIGN.md | verify-no-regression passes untouched; all verifiers exit 0; register + cards committed (joint release with this ADR) |
| **W0.5** CI arm | S | `.github/workflows/ci.yml` (windows-latest): vitest JSON → verify-no-regression + verifiers + eslint no-undef + `verify-register` self-test fixtures | CI green on unchanged tree; advisory on flaky lanes, blocking on new-fail names |
| **W1** Capacity kernel | M | `contextFit.js` (floor(cw·0.8) − maxOutput, atomic tool groups, media-aware, shapes messages/input/contents); `capacityAdapter` becomes delegate; characterization snapshots pre-refactor; estimator shared with `combo.js:415` pre-call check | under-budget no-op, tool-pair atomicity, media-fit tests; targeted suites green; no new-fail names |
| **W1-mibp addenda** (rides W1's seam) | M | mibp vision routing on the same capacity seam: per-model capability overrides + edit modal (settings-backed, inside capabilities.js precedence), lane-rejection learning (6h memory in comboLaneMemory), data-URI redaction at persistence boundary | override precedence tests; lane-memory TTL tests; redaction unit tests |
| **W1.5** Inert 031 | S | Union DDL: users table (≠ authUsers), apiKeys.ownerUserId + owner_enabled + maxContextTokens, authSessions.audience, requestAttempts — zero readers, one Migration Warden | twin bootstrap + fresh-install parity + re-apply no-op; grep proves no reader |
| **W2** Request ledger | M | `appendRequestLog` revived in both twins via ring buffer (coalesced PENDING+terminal, one row/attempt); `VELA_TEST_MYSQL_URL` mandatory at seal or named carry-gap | forced-502 smoke leaves a visible failed row; success rows unchanged |
| **W3** Failed-request dashboard | S | Console-log + request-details render of failed rows | render/route-contract test (combos-page-redesign precedent) |
| **W4** Attempt limiter | S | Shared counter, exact > provider > global, budget = min(chain, cap, budget) named | precedence tests; always-failing provider terminates |
| **W5** Global semaphore | M | default-ON 100 configurable; acquired BEFORE accountSemaphore (release reverse); bounded FIFO → 429 + Retry-After; kill-switch equivalence byte-test; all keys declared (incl. repairing `semaphoreEnabled`) | N+1 saturation test; kill-switch byte-equivalence; 50-concurrent smoke |
| **W5.5** ComboPlan kernel | M | `comboPlan.js` ordered pipeline (augment → expand → reorder → select); collapses chat.js's duplicated blocks (chat.js:162-208, 246-289); characterization pins rotation-before-reorder; memoized getComboModels | pipeline-order tests byte-pin current behavior |
| **W6** Combo registry | L (6a/6b) | COMBO_STRATEGIES pure selectors: weighted RR (seeded rng), skip-disabled, smart-select, tokenmaxxing; lane-memory Map inside | seeded determinism; fallback list never shrinks; combo suites green |
| **W7** Deadline + budget | M | Per-member first-token deadline (fake-clock), call budget via W4 limiter | slow-but-streaming survives; exhaustion returns last error honestly |
| **W8** Context shaping | S | contextWindowMode + per-combo system prompt (precedence vs userInjectors documented) | trim-vs-preserve fixtures |
| **W9** Nested chains | M | Depth-5 + visited-set cycle detection + kill-switch | A→B→A terminates; depth-5 fixture; battery green |
| **W10** Presets & batch test | M | Preset catalog, batch model testing (dashboard/API only) | presets apply/CRUD; batch progress; zero hot-path diff |
| **W11** Translator/SSE | M (11a/11b) | Bare gemini-3.7/3.6 stems; Claude pairing guard (whitespace delta never opens text block under open tool_use); include_usage; keep-alive frames (byte-neutral when off) | golden translator tests; SSE smoke first-byte/mid-stream/disconnect |
| **W12** Gateway health & API gov | M | Per-model breaker (model-granular circuitBreakerRepo wired to request seam), session affinity TTL, per-key context ceiling, combos-only mode, key-scoped models cache | breaker model-scope test; ceiling enforcement; keyGate diff zero |
| **W13** Providers & export | M (13a/13b) | Provider rows enumerated at W0; registry regenerate + census; Genspark row; scoped-export gzip+magic (VELABAK1 path byte-unchanged) | census holds disk/index/dialable; provider smoke; gzip magic test |
| **W13-sr addendum** (rides W13's lane) | L | **Search-tool interception** (SRouter behavior): intercept undeclared web_search-family tool calls server-side, depth ≤3, parallel results, role=tool append + re-ask; buffered + streaming paths; never intercepts client-declared tools | interception depth/cycle tests; declared-tool passthrough test; usage-sums test |
| **W14** Pro register build | L (14a-d) | Build the register's PORT rows: 14a routing intelligence (chat path, after 14c-sibling 14a-scope work) / 14b proxy console / 14c injector depth / 14d UX polish incl. the four dashboard features (free stack, advisor, catalog search, skills evaluator) — re-derivation moved to W0 per §3.1.1 | rows move PORT→DONE with per-row evidence (row ID → file:line → test name) |
| **W15** Tenant portal | XL (15a-c) | 15a: HKDF per-audience keys in BOTH verifiers + keyGate owner stage (default-OFF); 15b: portalSession (separate cookie, aud:'portal', revocation TTL) + admin /v1/users CRUD; 15c: /portal/* + tenant-scoped logs + portal:-throttle + kill-switch proof + SC3 route-inventory probes | tenant e2e (create → own key → portal login → own logs → admin disable → 401); cross-audience replay 401 matrix; full battery |
| **W16** Automation | L (16a/b) | Lazy-import tree `open-sse/services/automation/{flags,runner,genspark,grok,cfWorkers}`; per-account toggles in connections; dry-run; kill-switch checked at job start AND between steps; harvested creds sealed via atRestCrypto (never AM's plaintext); browserPool keys namespaced `automation:`; fake-pool unit tests (battery never launches a browser) | dry-run smoke; kill-switch zero-context proof; grep proves no hot-path import |
| **W17** Campaign seal | S | Full battery vs frozen 28, six verifiers, build, audit (named), boot + /v1/models + canned chat smoke, register census (every row DONE or carry-gap) | R4 v1.2.87 tagged; push/GHCR only on the Star's word |

### 3.1.1 Sequencing v3 — Gate 17 absorption (REVISE ×18, all resolved)

**The dependency graph, declared explicitly** (a dependency-scheduled run must satisfy all edges):
`W1.5 → W2` (031 creates requestAttempts; W2 is its first reader) · **`W2 → W3`** (W3's fixture DB seeds through W2's attempts repo) · **`W4 → W7`** (W7's call budget executes through W4's limiter) · `W1.5 → W12` (maxContextTokens column) · `W1.5 → W15` · `W1 → W5.5` (W1 edits the estimator combo.js:415 shares; characterization pins must be cut against W1's tree, not stale line numbers) · `W4 ↔ W5` contract (W5's global-cap 429 carries a distinct body `{code:"upstream_capacity", retryAfter}` that accountFallback classifies as non-account-cooling — a plain rate_limit 429 must NOT cool the account because a global gate fired; test pins both classifications) · `W6, W8 → W10` (presets persist the registry + contextWindowMode shapes) · `W12 → W14` and `W12 → W15` (keyGate.js single-writer: W12's per-key ceiling, W14's key-scoped cache, and W15's owner stage serialize through the same file) · `W9 → W14` · `W5 → W15, W16` · `W13a → W16` (Genspark runner needs its provider row).

**Parallelism declared honestly** — the spine is deliberately serial at wave granularity (single-writer lanes are the cost of safety); the only true parallelism:
- `W1.5` is independent of `W1` (different files) and may run alongside it.
- `W13a` and `W13b` are file-disjoint (registry vs backup export route) and may run together.
- All other "splits" are **serial chains within their wave**, declared as such: W6a→6b (same COMBO_STRATEGIES file), W11a→11b, W14a→14c (chat path) ∥ W14b→14d (dashboard path — this pair IS file-disjoint), W15a→15b→15c, W16a→16b. Each sub-slice is sized ≤ ~4h.

**W5's kill-switch is its own key**: new `upstreamConcurrencyEnabled` (default true) declared in DEFAULT_SETTINGS + WRITABLE_SETTING_KEYS; the existing `semaphoreEnabled` (chat.js:364, account gate) is repaired in the same wave but governs only the account gate. The kill-switch equivalence test toggles `upstreamConcurrencyEnabled` alone and asserts byte-identical wire behavior with the account gate still armed.

**Exits become named tests** (no vibes): W4 `attempt-budget.test.js` (precedence + min-aggregation) · W6 `combo-strategies.test.js` (characterization pin + seeded weighted distribution) · W7 `first-token-deadline.test.js` (vi.useFakeTimers) · W8 `context-window-mode.test.js` + prompt-precedence test · W10 presets CRUD route test + batch-test route test · W12 breaker-model-scope + ceiling-enforcement + combos-only-gate tests · W11a `claude-pairing-guard.test.js` (open tool_use + whitespace delta fixture) · W14 sub-waves each exit on per-row register evidence (row ID → file:line → test name).

**W3's exit proves real shapes**: the render test seeds a fixture DB through W2's actual attempts repo and asserts the rendered rows match the store's real row shape — mocked-fetch-only renders cannot catch a shape mismatch.
**W2's twin law hardened**: SC2 requires both twins; a missing `VELA_TEST_MYSQL_URL` is a **blocked seal** (Star informed), never a silent carry-gap. Coalescing unit test: PENDING then terminal within the flush window → exactly one row.

**W14's re-derivation moves to W0**: the register is minted WITH per-row Pro source reads (the 49-row tally verified) so the lane map, wave cards, and coverage are built on verified ground; W14 becomes the four build sub-waves only.
**W0 hardening**: the pinned command is `npx vitest run tests/unit --reporter=dot` (JSON reporter variant for the gate); "28" is defined as failing test **files** (verify-no-regression diffs by `file::fullName`); W0 also repairs the VERSIONING.md doc lag (hull 1.2.38 vs package 1.2.71) so the pre-declared leaps cite one truth.
**W0.5 spec**: runner windows-latest; per-push fast lane (touched suites by git diff + six verifiers + verify-register + eslint); full battery reserved for R-seal pushes — the fast lane keeps nine units between releases bisectable through their wave-seal commits.
**R1 framing**: R1 v1.2.76 is the foundation/stability release (ledger, global gate, CI — a posture change, hence +5); R2 v1.2.81 deliberately bundles W5.5–W13 — the riskiest bundle — mitigated by per-wave seal commits + per-push fast lane making `git bisect` across seal commits the first bisection move.

### 3.2 Performance mends folded from the arbiters (Perf 3)

- **Settings request-snapshot**: `getSettings()` is an uncached sync SELECT ×~11 per failed 5-member combo (`chat.js:128,240,354`, `auth.js:327`). Snapshot once per request, thread through ctx; delete per-attempt reads.
- **Ledger ring buffer**: PENDING+terminal coalesce into one row per attempt; never a sync INSERT per state on the request path.
- **Semaphore acquisition order**: global before account (reserve global capacity first, release in reverse) — a request queued on the global gate must not hold an account slot.
- **Keep-alive bound**: one unref'd timer per stream; skip a frame above the socket high-water mark.
- **contextFit cost confinement**: estimation at adapter-switch and policy paths, reusing the existing detectRequiredCapabilities pass; not a per-member rescan.

### 3.3 Testability obligations (from the judges)

- Per-wave test-obligation table in CAMPAIGN.md: every wave names its exact test files + commands; UI waves (W3/W10/W15/W16) name render/route-contract/browser-walk proofs.
- Injected rng for weighted RR/smart-select; fake-clock for W7; kill-switch equivalence tests at W5, W15, W16 (same fixture, same bytes, switch off).
- Twin proof forced at W1.5/W2 seals (MariaDB mandatory or named carry-gap).
- `verify-register.mjs` self-tested with fixture registers (valid / missing row / illegal transition / carry-gap), wired into W0.5 CI.
- Full battery vs frozen 28 at R1–R4 seals only; touched suites per wave (the ~533-file suite will not sustain per-wave runs on Windows).

### 3.4 The releases (pre-declared per VERSIONING.md, never deferred)

| Release | After | Leap | Rationale |
|---|---|---|---|
| **R1 v1.2.76** | W5 | +5 | New posture: live request ledger, global concurrency gate, CI arm — a reader must re-learn the ops surface |
| **R2 v1.2.81** | W13 | +5 | Combo engine generation (nested chains, weighted RR, budgets), translator/SSE wire changes, providers |
| **R3 v1.2.86** | W16 | +5 | Pro carry + both charter surfaces (portal, automation) — capability expansion |
| **R4 v1.2.87** | W17 | +1 | Campaign seal: residual fixes only |

Per-wave seal commits remain the git revert unit; the register carries both wave and release columns. Push/GHCR/GitHub Release sail only on the Star's explicit word, release by release, from the queue (`armed → sailed → verified`).

### 3.5 Governance (the Register of Record)

- **Stable row IDs**, one namespace per source; IDs never renumbered; rejected rows persist forever.
- **Disposition state machine**: queued → assigned(wave) → landed(seal commit) → verified(image-proven release); branches carry-gap(owner, owed-by, trigger) and rejected(reason, re-open trigger). Only a wave's seal commit writes "landed"; only a proven image flips "verified".
- **`scripts/verify-register.mjs`** blocks every seal: unique IDs, valid enums, evidence paths exist, landed rows name a CHANGELOG release, gaps/rejects carry triggers.
- **CAMPAIGN.md** carries the Mirror provenance block: commission quote, Gate-5 REVISE with revision table, ceremony depth, evidence ledger (source tips, register counts, baseline hash). Post-seal changes ride `-amendment-N` documents with supersession pointers, never silent edits.
- **The plans index row** is stamped in Wave 0's commit — the plan and the frozen register travel together (the joint-release weir).

### 3.6 Security law (from the Security arbiter, score 4)

- **Per-audience keys**: derive portal and operator JWT keys via HKDF from JWT_SECRET (audience as info) so a cross-audience token cannot verify anywhere; BOTH verifiers enforce audience in both directions; contract tests prove a portal cookie value in `vela_auth_token` gets 401 on operator routes.
- **owner_enabled per request**: re-read from DB on every portal privileged mutation and session validation; never trusted from a JWT claim; demotion revokes within a 15s TTL.
- **Portal branch in dashboardGuard.js** with named path lists; CSRF check covers /portal and /api/portal mutations; throttle keys `portal:<tenant>:<ip>`, thresholds independent of the operator ladder; portal failures cannot lock the operator out.
- **Automation**: atRestCrypto sealing for harvested passwords/cookies (AM ships plaintext — never inherited); no-log law; kill-switch at job start and between steps (closes contexts); dry-run persists no credentials; configurable URLs through `providerUrlSafety.js`; `ZCODE_TLS_VERIFY=0` scoped to the captcha subprocess only, off by default.
- **Migration 031**: additive idempotent DDL from schema.js TABLES with pre-change backup; the Warden fails any destructive statement; 031 never touches authUsers.
- Portal session TTL shorter than the operator's 24h; revoked on password/flag change; scoped gzip export stays operator-guarded (ALWAYS_PROTECTED); gzip magic verified server-side, not from Content-Type.

### 3.7 The combo/capacity single-writer lane law

`combo.js`, `chat.js`, `keyGate.js`, and the migrations index are single-writer per wave: one integrator per wave applies pre-agreed hunks; no two workers touch them concurrently. The combo lane is strictly serial W5.5 → W6 → W7 → W8 → W9; Pro's capability-first ordering (W14a) takes the lane slot rather than running parallel.

## 4 · Alternatives Considered (each with its concrete loss)

- **Straight merge of upstream master** (the v0.6.10-era path): rejected — Vela is ~1,450 commits diverged with its own rebrand, port/dialect laws, and sealed mechanisms; a merge destroys them. The 2026-08-14 convergence proved the item-by-item method.
- **Feature-maximalist single campaign** (original compound): rejected by Gate 7's blade — it double-specified the capacity contract and migration 031, deferred release leaps against VERSIONING.md, and left kernel refactors unassigned to waves. The compound v2 reconciles all three parents.
- **Port-first ordering** (carry features, mend later): rejected — the campaign would build on a known-broken ledger and capacity fitter; the Mend class lands first so every carry inherits working instruments.
- **Charter expansions as ordinary waves**: rejected — the tenant portal and automation suite carry ban/security risk classes unlike everything else; as separately risk-accepted, default-OFF, kill-switched surfaces they can be rolled back without touching the carry stream.
- **3-release fold** (release-per-risk-class): rejected — the wave=release boundary is the revert granularity the Register promises; 4 pre-declared releases with per-wave seal commits keep both honest.
- **Do nothing / status quo**: rejected — the mibp current is 5 days fresh and moving; the four in-house defects shed data (failed requests unlogged) and safety (no cap) on the gateway every other shore routes through; each week of delay widens the delta.

## 5 · Cross-cutting Concerns

- **Security**: §3.6 law above; automation ToS/ban risk accepted by the Star on the record (bans borne by the Star, per-account isolation, kill-switches).
- **Data**: one migration owner; 031 union inert until consumers; requestAttempts rides the ring-buffer pattern; twin parity forced at seals; forward-only migrations.
- **Migration collisions**: impossible by construction — one Warden; later DDL takes 032+ in its own wave.
- **Performance**: §3.2 mends; semaphore per-process bound stated as advisory non-goal for multi-instance.
- **Windows build traps**: never `rm -rf .next` immediately before rebuild; parallel-run flakes re-run in isolation before blame.

## 6 · Requirements → Tasks Coverage

| Requirement | Waves | Notes |
|---|---|---|
| SC1 (register completeness) | W0, W0.5, every seal | verify-register.mjs machine-checks |
| SC2 (four defects) | W1, W2, W4, W5 | each with regression tests |
| SC3 (tenant portal) | W15 (15a-c) | e2e + replay matrix |
| SC4 (automation) | W13a → W16 | Genspark provider blockedBy edge explicit |
| SC5 (SRouter behaviors) | W11, W13b, W13-sr | pairing guard, keep-alive, stems, gzip, **search-tool interception** |
| SC6 (verification battery) | every seal | frozen 28 + verifiers + build + audit + smoke |
| SC7 (version seal) | R1–R4 | pre-declared leaps, Star's word gate |
| SC8 (Pro register reclassification) | W0 (re-derivation) + W14 (build) | per-row source reads required at mint |
| SC2b (mibp vision routing) | W1-mibp addenda | overrides, lane-rejection, redaction |
| SC-AM (fallback cap) | W4 | MAX_FALLBACK_ATTEMPTS folded into the shared limiter |
| Coverage | **10/10 requirement rows hold ≥1 wave — 100%** | no task maps to no requirement |

## 7 · Decision Log (claim · alternative · why-lost)

1. **Compound v2 over single-approach** · any one of the three parents alone · each owns one discipline; the campaign needs all three, reconciled (Gate 7's finding).
2. **Cap default-ON 100 + kill-switch** · default-until-opted-in · an untouched deployment must be protected by construction (SC2's default clause); kill-switch preserves byte-identical rollback.
3. **Migration 031 = the union, inert early** · two separate migrations · dead DDL is cheaper than a mid-campaign second migration under one owner; zero readers proven by grep until consumers land.
4. **HKDF per-audience keys** · aud-claim-checking alone · one HS256 secret shared by both planes means a forgotten route check becomes a privilege escalation; derived keys make cross-audience tokens cryptographically unverifyable.
5. **4 pre-declared releases** · defer to P17 / 3-release fold · VERSIONING.md: the leap is chosen when the tide is planned; deferral is the exact burial the covenant forbids.
6. **Per-wave seal commits as revert unit** · commit trains · one-cause attribution when a wave reddens.
7. **Registers committed in Wave 0 (joint release)** · registers as side files · the Mirror's weir: a plan without its frozen register is a stopped build.
8. **Automation on Vela's browserPool + zcode-captcha** · AM's Camoufox/Ammail walls · Vela's own infra is proven; the Star's decree supersedes the 2026-10-21 refusal on the record.
9. **galbrena challenges at every decisive gate** · self-review · three REVISE verdicts (Gate 5 ×24 findings, Gate 7 ×8, Gate 17 below) each materially improved the plan; a mirror that grades itself has graded nothing.

## 8 · Verification Record

| Gate | Verdict | Findings | Resolution |
|---|---|---|---|
| Opening | PROCEED (Star's word) | — | triage: critical stakes, vast → parent+children sizing |
| Gate 5 | REVISE → revised | 24 (frame blurs, SC checkability, one-seat framing, automation governance, vans overclaim, 9router-go origin wrong) | all absorbed: per-register counts, criteria hardened, charter amendments cited by decree + date, vans reworded, luqman-v1/9router-go moored + measured (898 commits) |
| Gate 7 | REVISE → compound v2 | 8 (double-specified contracts, cap default contradiction, release fold) | all absorbed: one capacity wave, union 031, cap default-ON, 4 releases pre-declared |
| Gate 11 | Composite 3.8 (4/4/4/3/4) | judges' recommendations ×30 | Perf mends folded (§3.2); test obligations (§3.3); security law (§3.6); splits named |
| Gate 17 | REVISE → sequencing v3 | 18 (missing edges ×6, split honesty ×4, vibes exits ×8 waves, W14 placement, CI cadence, W0/W0.5 hardening, over-serialization named) | all absorbed into §3.1.1: graph declared, serial chains declared serial, every exit a named test, re-derivation moved to W0, fast-lane/full-battery CI split, W5 kill-switch its own key |
| Gate 18 | REVISE → pre-seal corrections | 11 (non-goal miscitation of 4 Pro rows — verified PORT at register lines 70/86/87/88, corrected to W14d; six orphaned features unassigned — W1-mibp addenda, W13-sr addendum, W4 fold, coverage widened to 10/10; W14 double-assignment healed; graph edges W2→W3, W4→W7 added; vans tip corrected 4da89c6ae v0.91.90 + certification made provisional; intro/defect counts reconciled to four; charter decrees recorded verbatim w/ gate-answer text) | all absorbed; fresh-read verification below |
| P11 sub-3 rule | none below 3 | Performance at 3 | findings carried as named waves, not skipped |

## 9 · Review State & Supersession

- **status: published** — sealed by the Star's word 2026-11-28 (window closed early by the Star at the pre-seal gate).
- **Page-law record**: the parent ADR measures 226 lines (~7 pages of substance: 10 sections, 66 table rows) — **within** the 10–20-page full-plan band, no split required. The Step -1 "vast → split" sizing resolved as *parent + Wave-0 working artifacts*: the Wave-0 `CAMPAIGN.md` mint carries the per-wave cards, the test-obligation table, and the frozen register as the campaign's working documents, linked here rather than inlined — recorded so the page law is honored by measurement, not memory.
- **Supersedes**: the executed v0.5.116 carry plan (`VELA_UPSTREAM_CARRY_V05116_PLAN.md`, completed as v1.2.71 — history, kept). The 2026-10-21 sibling-constellation plan: its W0/W1 landed, W4's reservation ledger is superseded by W4's shared attempt limiter; its charter refusal (§4 of the sibling inventory) is superseded by the Star's 2026-11-28 automation decree.
- The plans index row is stamped in Wave 0's commit alongside the frozen register.

## 10 · Pre-Seal Risk Ledger (top 3, armed)

| Risk | Detection signal | Where it surfaces | Re-open trigger |
|---|---|---|---|
| Combo/capacity critical path stalls (serial single-writer lane) | W6–W9 slip past their wave cards' buffer | wave cadence drops below 2/week | re-cut lane into parallel file-disjoint sub-slices with the integrator pattern |
| Tenant portal auth seam regresses operator access | cross-audience replay matrix goes red, or operator login degrades | W15a CI | HKDF key derivation re-rolled; portal flag stays OFF until green |
| Automation ban fallout on Star accounts | provider bans / captchas spike | W16 live runs (post-seal) | kill-switch + per-account toggle; register row flips carry-gap |
