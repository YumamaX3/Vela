# Full Upstream Carry — decolua/9router v0.5.110 → v0.5.116 into Vela

> **superseded_by: `2026-11-28-five-current-carry`** — executed in full as v1.2.71 (2026-11-13, commit f5f841eec); the delta this plan carried is closed. The next carry tide lives in the Five-Current Carry ADR. Kept as history, never edited.

## Context

The Star's ask: "full port every fixes, new features, everything from 9router all latest commits." The delta is measured and fetched: **60 commits** (`v0.5.109..source/master`), **163 files** (70 new, 93 diverged, 0 identical), ~8,748 insertions / ~1,063 deletions, three release marks — v0.5.111 (2026-10-26), v0.5.112 (2026-10-28), v0.5.116 (2026-11-08, commit `1339107e`). Vela stands at v1.2.66; `source` remote points at the fresh master locally. End state: every upstream fix and feature ported in Vela's dialect, upstream's own tests adapted and green, registry census re-derived, sealed as v1.2.71 with a local annotated tag.

## Governing laws (read before Wave 1)

1. **Path-substitution law**: upstream `open-sse/translator/{concerns,formats,request,schema,index.js}` → Vela `open-sse/transformer/translator/{...}` — same sub-structure and filenames (verified). Every other upstream path maps 1:1 into Vela's tree.
2. **Dialect law**: never copy upstream code verbatim. Read the Vela-native sibling first, port the *behavior* in Vela's dialect — Vela comment law (why, not what), `alias` **and** `uiAlias` both present, explicit `authModes`, Vela `serviceKinds`/`thinkingConfig` shapes. Where upstream is weaker, Vela goes further.
3. **Diverged-file method**: for each diverged file, read `git diff v0.5.109 source/master -- <file>`, then re-apply those hunks' *behavior* onto Vela's current file. Never `git checkout` an upstream file wholesale.
4. **Baseline-before-blame**: capture the full unit-suite failing set before Wave 1 touches anything. Failures present in the baseline are named at the end, never chased.

## Waves

Port each wave's tests immediately after its source: `git show source/master:tests/...` → adapt import paths (translator tests re-path per law 1) → `npx vitest run <file>` must pass.

### Wave 0 — Baseline (S)
- `npx vitest run tests/unit --reporter=dot` — record the failing set to a scratch note (do not commit).
- `git fetch source --tags` will reject some old tags (upstream force-moved them — benign); the three new tags are already fetched by name; fetch `v0.5.116` by name for the record.

### Wave 1 — Translator fixes (M)
Upstream `open-sse/translator/` → Vela `open-sse/transformer/translator/`. Twelve files, commits mapped:
- `concerns/message.js` + `index.js` + `request/claude-to-openai.js`: a61b5a6f (retain Claude cache markers for DashScope targets).
- `concerns/paramSupport.js`: 7ef6df56 (opencode-go current inference endpoint), ced0cf6e (NVIDIA NIM reasoning-alias normalization).
- `concerns/thinkingUnified.js`: 626a0684 (preserve explicit DeepSeek thinking budgets), f3e1f716 (Claude 5.5 thinking rules on Copilot dotted ids), b114fa9f portion.
- `concerns/usage.js`: b114fa9f portion (commandcode CLI v1.88.5 data bridge).
- `formats/claude.js`: 633c82f5 (Claude reasoning on opencode-go Messages transport), 0ad0a722 (adaptive thinking for Haiku 5.5 passthrough).
- `formats/gemini.js`: 7ba1d1ca (concrete MIME for remote images), 8db1f4ae (protobuf type predicates on schema items/properties).
- `index.js`: cff5328b (preserve thinking intent on OpenAI tool-result turns).
- `request/gemini-to-openai.js`: ef2af4de (preserve all Gemini tool results and follow-up parts).
- `request/openai-to-claude.js`: 95009651 (convert image_url parts inside tool messages to Claude images).
- `request/openai-to-commandcode.js`: b1effa03 + b114fa9f (CLI 1.88.0/1.88.5 headers).
- `schema/blocks.js`: a3039ab1 (drop tool_reference blocks naming stripped tools).
Tests: thinking-tool-result-turns, deepseek-thinking-budget, dashscope-claude-cache, github-claude-5-5-thinking, gemini-request-tool-results, gemini-schema-array-items-predicate, tool-result-image-url, commandcode-headers, commandcode-to-openai, param-support, openai-to-commandcode (update diverged), bugs-gemini-cursor-commandcode (update).

### Wave 2a — Executors & chat core (L)
- `open-sse/utils/proxyFetch.js`: 963787f7 (stop reusing dead keep-alive sockets). Test: proxy-keepalive-dead-socket.
- `open-sse/utils/toolDeduper.js`: a3039ab1 companion hunks. Test: multimodal-drop-lock (update).
- `open-sse/handlers/chatCore/nonStreamingHandler.js`: 56db466 (reject SSE errors in non-streaming responses). Test: nonstream-sse-error.
- `open-sse/handlers/imageGenerationCore.js` + `imageProviders/codex.js`: 896ef10c (GPT Image 2.6 models), a6d3cdbf (handle upstream image tool failures), 783c9325 (native OAuth image generation), fbac1220 (drive image_generation from gpt-6-sol). Tests: codex-image-models, codex-image-usage-persistence, codex-native-image-generation, codex-gpt6-lite, image-generation (update).
- `open-sse/executors/kiro.js`: 333d249d (stop splicing unserved regions into hostnames). Test: kiro-api-key-endpoint-routing (update).
- `open-sse/executors/opencode.js` + `utils/opencodeFingerprint.js` + new `open-sse/services/opencodeTlsClient.js`: 483c10f5 (normalize colliding fingerprint tool definitions), 95dafae3 (alias tool names containing "terminal" on free tier), ce060c79 (restore free tier via TLS client Hello), e70ea24d (Fix OpenCode). Tests: opencode-fingerprint, opencode-session (update), opencode-tls-client.
- `open-sse/executors/opencode-go.js` + `services/usage/opencode-go.js`: 5cd4a756 (Kimi K3.1 Pro), 7ef6df56/633c82f5 transport behaviors. Tests: opencode-go-kimi-k3.1-pro, opencode-go-transport-routing, opencode-go-usage, opencode-go-session, opencode-go-deepseek-thinking-injection, opencode-go-muse-spark-responses (update), opencode-go-models (update).
- `open-sse/executors/minimax-code.js` + new `open-sse/services/minimaxCodeLease.js` + `services/minimaxCodeUsage.js`: 85d73bd6 (lease auth via desktop named-pipe broker) + new dashboard `MinimaxLeaseButton.js`. Test: minimax-code-lease.
- `open-sse/executors/commandcode.js` + new `open-sse/shared/commandCodeHeaders.js` + `services/usage/commandcode.js`: b1effa03, b114fa9f (headers + data bridge + new `src/app/api/oauth/commandcode/auto-import/route.js`). Tests: commandcode-usage (update), oauth-commandcode-auto-import, commandcode-kimi-k3-1-pro.
- `open-sse/lib/deepseek-pow-hash.js`: d7bb71ce (noble-hashes port). Test: deepseek-v41-flash-upstream-id.
- `open-sse/rtk/headroom.js`: 86adae35 (preserve native Claude PDFs and tool history). Tests: headroom-claude-documents, headroom (update), headroom-chat-core (update).
- `open-sse/handlers/fetch/index.js`: 93bec5d8 (honor requested Jina and Tavily output formats). Test: web-fetch-formats, jina-reader-fetch (update).
- `open-sse/executors/default.js`, `base.js`, `handlers/chatCore.js`: carry remaining upstream hunks per law 3. Tests: econnreset-repro, cli-launcher-process (CLI side lands in Wave 4).
- CodeBuddy reconciliation (do NOT add upstream's `executors/codebuddy-intl.js` — Vela's `CodeBuddyFamilyExecutor` covers both lanes via `open-sse/executors/index.js:83-84`): diff upstream behavior 3ca04639 (preserve client system prompts, sanitize CLI agent identity) and 3fd925ab (plugin request/conversation id headers) against `open-sse/executors/codebuddy-family.js` + `open-sse/shared/codebuddy/`; port gaps into the family. Tests: codebuddy-intl-system-prompt, codebuddy-channel-headers, codebuddy-block-backoff (update).

### Wave 2b — Media: TTS, embeddings, quotas (L)
- Ollama local: 10cd6c08 (embedding provider adapter — new `open-sse/handlers/embeddingProviders/ollamaLocal.js`, registry + index updates) and 31a9d262 (Ollama Local TTS "Phonon" — new `open-sse/handlers/ttsProviders/ollamaLocal.js`, new `src/lib/ttsVoices.js`, `open-sse/config/ttsModels.js`, `src/shared/constants/ttsProviders.js`, `src/sse/handlers/tts.js`, `handlers/ttsProviders/_base.js` + `index.js`). Tests: ollama-local-embeddings, ollama-local-tts, embeddingsCore (update).
- TTS voices auth: a4069daf (list public voices without dashboard self-fetch auth) — `src/app/api/media-providers/tts/voices/route.js`, `src/app/api/v1/audio/voices/route.js`, `src/dashboardGuard.js` (read the full dashboardGuard diff before touching — port only what carries). Test: audio-voices-internal-auth. Dashboard: TtsExampleCard, GenericExampleCard.
- Antigravity quota: 8a833631 (separate Gemini 4 Argon quota) — `open-sse/services/usage/antigravity-weekly.js`, `src/sse/services/antigravityQuota.js`, `services/usage/google.js`, dashboard `usage/components/ProviderLimits/utils.js`. Tests: antigravity-quota-routing, antigravity-weekly-quota, antigravity-weekly-dashboard.

### Wave 3 — Providers & registry (M)
- New providers: `open-sse/providers/registry/nace.js` (f7f6f5ed, System One lane — asset `public/providers/nace.png` copies verbatim) and `runcrate.js` (b9c27225). Write both in Vela dialect (law 2).
- Registry updates: sensenova b9c34543 (sensenova-6.8-flash + glm-5.3), codex acb3c080 (GPT-6.1 Terra), commandcode a3bdaf6d (Kimi K3.1 Pro), deepseek 2924e055 (send the upstream model id the API accepts), ollama-local/opencode-go per Wave 2 needs, codebuddy-cn/intl per Wave 2a reconciliation, `registry/index.js` — **regenerate via `node scripts/generate-registry-index.mjs`, never hand-edit**.
- `open-sse/providers/capabilities.js`, `pricing.js`, `thinkingLevels.js` (763fb687: effort max for GPT-5.6/GPT-6 on OpenAI-compatible nodes), `services/provider.js`: carry upstream hunks per law 3. Tests: capabilities (update), provider-thinking-config (update), openai-compatible-gpt6-max-effort, nace-systemone-provider.
- Bulk-add: a199d777 (treat `LLM|id|secret` as opaque token, not `name|key`) — `src/shared/utils/bulkAdd.js`. Test: bulk-add-names (update).
- CLI tools: 69d51c0c (Add All Active Models includes no-auth/alias/custom), 50dcaa0c + 72cb589e (keep hand-set Pi model across Apply; stop resetting caps) — `src/app/api/cli-tools/pi-settings/route.js`, dashboard `cli-tools/components/GenericCliToolCard.js`. Tests: cli-tools-add-all-active-models.
- New `src/shared/utils/selectableModels.js`: grep Vela for an existing equivalent first; port as new file only if none exists, wiring the ported callers.

### Wave 4 — Runtime, CLI, build config (M)
- `open-sse/services/lazyRuntime.js`: f0938ea7 (keep named exports loading CJS deps), e3139a43 (keep runtime installs local during global npm hooks). Test: lazy-runtime-esm-entry, runtime-install-scope.
- CLI: new `cli/src/cli/utils/launcherProcess.js` + `cli/cli.js` 9506a59c (cut launcher startup ~2.5x, skip machine-wide process scans) + `cli/src/cli/tray/tray.js` 8650b046 (report a tray that never started) + `cli/hooks/sqliteRuntime.js` + `cli/scripts/build-cli.js`. Tests: cli-launcher-process, cli-build-artifacts (update).
- **next.config.mjs — merge, never copy**: keep Vela's `serverExternalPackages` roster (including `uuid`); add upstream entries only where ported code actually imports them (expected: `wreq-js`/`undici` for `opencodeTlsClient.js` — verify by grepping the ported file's imports).
- **Dockerfile — merge, never copy**: Vela copies an explicit asset list (no wildcard). Add the new runtime needs as explicit lines (deepseek-pow-hash worker neighbor 64a23dc2, lazy runtime deps 3b7acf72).
- **package.json / cli/package.json — merge deps, own the version**: add upstream dependency additions via `npm install <pkg>@<ver>` (lockfile follows together); version lines stay Vela's (bumped at seal).
- CHANGELOG.md / docs/ARCHITECTURE.md upstream diffs are informational — Vela authors its own changelog at seal; do not port upstream prose.

### Wave 5 — Baselines & census (S)
- Regenerate `tests/__baseline__/alias-baseline.json` + `providers-baseline.json` after registry changes; update golden snapshot `tests/translator/__snapshots__/golden-url-header.test.js.snap` per the vitest snapshot flow.
- Re-derive the provider census property (`tests/unit/provider-registry-census.test.js`) to the new tripod: expected ~191 on disk (189 + nace + runcrate) / imported / dialable — set from the emitter's own output, never guessed.
- No new `/v1` LLM routes landed, so the ACL snapshot regen (`tests/__baseline__/snapshot-apikey-enforcement.mjs`) runs only if the implementer touched an authorize path — verify and state either way.

### Wave 6 — Proof & seal (S)
1. `npx vitest run tests/unit --reporter=dot` — compare against the Wave-0 baseline; every new failure is fixed or traced, never excused. Known flake: parallel-run failures pass alone — re-run the file in isolation before blaming the port.
2. `npx eslint <all touched files>` — 0 errors; pre-existing warnings fine.
3. `npm run build` — BUILD_ID proves the artifact (Windows trap: never `rm -rf .next` immediately before rebuild).
4. `npm audit --json` — name advisories; do not just count them.
5. Runtime smoke: `DATA_DIR=<scratch> npx next dev --port <p>`; GET `/api/providers/registry`-style dashboard page `/providers` shows nace + runcrate; a `/v1` chat call with a dry key returns the structured 401. Remove the scratch dir after.
6. Seal: bump `package.json` 1.2.66 → **1.2.71** (big feature wave = +5 in the patch place, per the Versioning Covenant), `npm install --package-lock-only` so both lockfile version lines follow; CHANGELOG.md entry in the covenant voice (deep themed description, ✨/🐛/🔧 markers, what crossed the water + proof numbers: files, tests, census tripod); stage by name; ONE commit (precedent: 854a158d, the CB2API port); local annotated tag `v1.2.71` with the deep description. **Push, GHCR, and GitHub Release happen only on the Star's explicit word.**

## Special reconciliations

- **codebuddy-intl**: upstream ships a new executor file; Vela's family executor (built 2026-11-08 from the CB2API v1.5.4 wire law) is newer. Port upstream's *behavior gaps* into the family; never add the separate file.
- **selectableModels.js**: check Vela for an equivalent before porting as new.
- **opencodeTlsClient.js native deps**: if it requires packages unavailable on Vela's runtime, port with a guarded dynamic import that fails loud, and name the gap in the changelog — never a silent feature drop.

## Critical files & anchors

| File | Anchor | Reason |
|---|---|---|
| `open-sse/transformer/translator/` | whole dir | the path-substitution target for all 12 translator files |
| `open-sse/executors/codebuddy-family.js` + `open-sse/executors/index.js:83-84` | family map | intl reconciliation — no new executor file |
| `scripts/generate-registry-index.mjs` | emitter | `open-sse/providers/registry/index.js` is generated, never hand-edited |
| `tests/unit/provider-registry-census.test.js` | census pins | re-derived from the emitter, updated once |
| `src/dashboardGuard.js` | auth gate | read its full upstream diff before any touch |

## Assumptions & contingencies

- The Star's "everything" is taken literally: all 60 commits port; nothing is selectively dropped. If a commit proves inapplicable to Vela's architecture during porting (e.g., a tray/desktop fix with no Vela counterpart), the implementer records it as a named carry-gap in the changelog rather than silently skipping.
- A ported upstream test failing on Vela's dialect is a real seam until proven otherwise — trace and fix the Vela side; never weaken the test.
- If `git fetch source --tags` rejects old tags again at execution time, that is the known benign clobber guard; fetch needed tags by name.
