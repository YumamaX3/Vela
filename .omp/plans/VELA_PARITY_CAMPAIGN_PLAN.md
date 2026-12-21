# Vela Parity Campaign

> *The harbor is older than its chart. This tide re-inks the chart from the water, then mends only what is truly missing.*

## Context

The Star's mission: bring Vela to feature-and-reliability parity with its sibling harbors (9router, 9router-go, VansRouter, SRouter, AMRouter, 9router-mibp), then verify, document and seal.

The measured shore, this session (2026-12-12):
- Vela **v1.2.74** at `dffa7009` on branch `feat/five-current-carry`.
- Provider registry: **216 files on disk = 212 imported by the generated index + 3 hidden** (`trae`, `devin-cli`, `windsurf`) **+ 1 helper** (`kiroModelAliases`, not a provider) → **165 dialable chat transports**, 122 media-shelf entries.
- **49 `page.js`** app-wide (**44** under `(dashboard)`), **275 API `route.js`**, **566 test files**, **48 executor modules** in `open-sse/executors/`, **31 migrations** (`001`–`031`).
- Uncommitted: the Star's in-flight W3 ledger tree (`requestLedger.js` `getAdapter`→`adapterProvider` rename, both `usageRepo.js`, two request-attempts suites) and the staged `ci.yml`. Both ledger suites pass this session (6 passed, 1 skipped).

The sealed six-harbor plan (`plans/2026-12-12-six-harbor-full-upgrade.md`, state `committed`) recorded its absences against **v1.2.71**; **v1.2.72 "The Six Harbors Gathered"** then landed Waves A–E. Re-sounding Wave A on disk this session found **every item already present**:
`uiAlias` resolution (`open-sse/services/model.js:21`) · `postExchange` fatal contract (`src/lib/oauth/providers/index.js:159-167, 204-215`) · empty-stream gate (`open-sse/handlers/chatCore/streamingHandler.js:68`) · `response.incomplete` mapping (`open-sse/services/emptyFailover.js:99`, `open-sse/transformer/streamToJsonConverter.js:38-40`, `open-sse/transformer/translator/response/openai-responses.js:543`) · Responses JSON idle timeout (`open-sse/config/runtimeConfig.js:60`, `open-sse/utils/responsesJsonIdleTimeout.js`) · MITM CA `0600` (`src/mitm/cert/keyPermissions.js`, `src/mitm/cert/rootCA.js:92`) · Codex `response.metadata` handshake (`open-sse/executors/codex.js:23-27`) · CodeBuddy Intl identity backfill wired (`src/app/api/providers/client/route.js:87`).

Meanwhile the charts drifted from the water: `CLAUDE.md` still says v1.2.5 / 189–186–145 providers / 39 pages / 274 routes / 484 test files / 43 executors / migrations 001–023; `docs/API.md` says 255 routes; `docs/PROVIDERS.md`, `docs/README.md` and `docs/ARCHITECTURE.md` all say "measured 2026-10-28, at v1.2.5".

Intended end state: every written count equals a command's output today; `docs/research/COMPETITOR_PARITY.md` classifies each capability with evidence; `TECH_DEBT.md` records what remains; any genuinely-missing highest-severity item is implemented with its test; the charts are re-inked; and the Star's in-flight tree is never touched or swept into a commit.

## Approach

### Step 1 — Re-ink the drifted census in `CLAUDE.md` (docs-only, no version bump)

Edit the header block of `CLAUDE.md` so each figure equals its derivation, re-run in the step:

| Field | New value (from disk) | Derivation |
|---|---|---|
| version | `v1.2.74` (or later if the Star releases first) | `node -e "console.log(require('./package.json').version)"` |
| provider tripod | `216 files on disk → 212 imported → 165 dialable chat transports` (+122 media) | `ls open-sse/providers/registry/*.js \| grep -v index.js \| wc -l`; `node -e "import('./open-sse/providers/registry/index.js').then(m=>console.log(m.default.length))"`; `node -e "import('./open-sse/providers/index.js').then(m=>console.log(Object.keys(m.PROVIDERS).length, Object.keys(m.PROVIDER_MEDIA||{}).length))"` |
| dashboard shape | `44 page.js under (dashboard), 49 app-wide, 275 API routes` | `find src/app -name page.js \| wc -l`, `find 'src/app/(dashboard)' -name page.js \| wc -l`, `find src/app/api -name route.js \| wc -l` |
| test files | `566` (families previously quoted as unit/translator/contract/auth are not re-measured this tide; quote the total only, or re-measure per folder) | `find tests -name '*.test.js' -o -name '*.test.jsx' -o -name '*.test.cjs' \| wc -l` |
| executors | `48 .js files` in `open-sse/executors/` | `ls open-sse/executors/*.js \| wc -l` |

Two clauses beyond the numbers, both demanded by the chart's own count-discipline note:
- **The migration table** (`CLAUDE.md` § Database, rows `001`–`023`) gains rows `024`–`031`, one per file on disk, each name read from its own file's header (`024-key-access`, `025-key-rate-dimensions`, `026-guardrail-prompts`, `027-policy-kinds`, `028-user-totp`, `029-security-log-trust-inbox`, `030-proxy-console-telemetry`, `031-campaign-union`) with the one-line "what it sealed" read from each file, never invented. A version bump alone would leave that table lying.
- **Name each count's rule** beside its number: provider tripod = files on disk / imported by the generated index / dialable `PROVIDERS` keys · tests = `find tests -name '*.test.js' -o -name '*.test.jsx' -o -name '*.test.cjs' | wc -l` (**566**), noting vitest's `include` is `**/*.test.{js,jsx}` so it collects fewer than the find total (the `.cjs` and `.live` strays are the difference) · routes = `find src/app/api -name route.js` · pages = `find src/app -name page.js` · executors = `ls open-sse/executors/*.js` · migrations = `ls src/lib/db/migrations/*-*.js` plus `SCHEMA_VERSION` read from `src/lib/db/schema.js`.

Keep every existing warning block (registry debt, arm64 stall, adapter contract). Where a history note cites an old census, it stays as history, exactly as the existing block already does.

### Step 2 — Re-ink `docs/API.md`, `docs/PROVIDERS.md`, `docs/README.md`, `docs/ARCHITECTURE.md`

Each carries a head line of the form "measured <date>, at <version>". For each file:
1. Re-run the derivation commands its own text cites (API: `find src/app/api -name route.js | wc -l` = 275, and the group count `ls src/app/api | wc -l`).
2. Replace the date with 2026-12-12, the version with the current `package.json` version, and every count with the measured value.
3. Change no prose beyond the numbers, the date and the version.

### Step 3 — The campaign re-sounding ledger (drives Step 4 and 5)

For each Wave A–E item in `plans/2026-12-12-six-harbor-full-upgrade.md`, determine on disk: **HAVE**, **MISSING**, or **UNVERIFIED**.
Law per item: grep the mechanism's distinctive symbol/path on Vela's disk (never trust the plan text); a hit is HAVE only when the code path is wired (imported by a consumer), not merely a dead file. Record the evidence line (path:line) for every verdict.
Deliverable: the ledger rows in `docs/research/COMPETITOR_PARITY.md` (Step 4).

### Step 4 — Write `docs/research/COMPETITOR_PARITY.md`

Create the file (directory `docs/research/` is new; `docs/` exists). Structure:

1. **The references** table: harbor, URL, HEAD sha or tag (9router `1742745` · 9router-go `5eb25ea` · VansRouter `0451070` · SRouter `2dc6254` · AMRouter `a6f1a34` · mibp `ae2e5c7`), and how each was read (fresh clone under `C:/tmp/vela-upstreams/` this tide, source read, not README-trusted).
2. **The classification** legend: PRESENT · PARTIAL · MISSING · REGRESSED · UNSAFE · UNVERIFIED.
3. **The matrix**: one table per category the Star named (providers, auth, model catalogs, protocol compatibility, translation, streaming, tool calling, vision/multimodal, combo strategies, multi-account routing, circuit breakers, proxy infrastructure, API-key management, ACL, usage/quota, logging/analytics, search integrations, CLI, coding-agent compatibility, UI/UX, deployment, database/migrations, security, performance, testing/release).
   Row fields: capability · verdict · Vela evidence (path:line) · reference evidence (harbor + path) · action · priority.
   Sourcing law: a row's verdict comes ONLY from (a) a probe run this tide, (b) the sealed plan's verified sounding (stamp `plan 2026-12-12` as its source), or (c) a direct upstream-source read. Otherwise the verdict is **UNVERIFIED** and says why.
4. **Refused with reason** section: the covenant refusals (signup farms, WARP rotation, keyless remote door, hooks seam, Rust/Go re-platforms) carried from the sealed plan, each with its one-line reason.

### Step 5 — Implement the highest-severity MISSING item, if the ledger finds one

Rule (pre-decided, no judgment needed at execution): from Step 3's MISSING rows, choose by severity class **security > correctness > reliability > feature**, tie-break by the sealed plan's own numbering (A before B before C before D before E).
- If the ledger finds **no** MISSING row, this step is satisfied by recording that outcome in `TECH_DEBT.md` and the final report; do not invent work.
- Implementation law: follow Vela's existing conventions for that subsystem (read 2 neighbor implementations first), add a targeted test beside the existing suite for that area, never weaken an existing test, never add a silent fallback.
- If the chosen item turns out to need a new migration, use the next number after 031 and run the migration suite on the `sql.js` driver as well.
- If the chosen item is judged unsafe to land in one tide, record it in `TECH_DEBT.md` with the reason and implement the next row instead.

### Step 6 — Write `TECH_DEBT.md` at the repo root

Measured entries only, each with evidence: UNVERIFIED parity rows, MISSING-but-deferred items with their reason, the known-fails baseline (28 entries in `tests/__baseline__/known-fails.txt`), the docs still not re-measured (list them), and the hull-less releases `v1.2.72`/`v1.2.73` already named in the changelog. No speculative entries.

### Step 7 — `CHANGELOG.md`

No entry for a docs-only tide (the written docs-only exception in `CLAUDE.md`'s Release Covenant). If Step 5 lands code, add the entry and follow the release rite only on the Star's word.

### Step 8 — Verification and seal

1. Re-run every derivation command and diff against the written numbers (a docs test is overkill; a scripted echo-compare in the report is enough, but the numbers must be quoted from the run).
2. Run the suites for any file touched in Step 5: `npx vitest run -c tests/vitest.config.js <suite>`.
3. Run the registry census if Step 5 touched the registry: `npx vitest run -c tests/vitest.config.js tests/unit/provider-registry-census.test.js`.
4. `npm run build` only if Step 5 landed code.
5. Commit pathspec-only: `git commit CLAUDE.md docs/ TECH_DEBT.md [wave files] -F msg.txt` (never `git add -A`, never `git commit -am`; the staged `ci.yml` and the W3 ledger tree stay exactly as the Star left them).

## Critical files & anchors

- `CLAUDE.md` — the header block ("**Vela** (v1.2.5)" through the registry-debt warning). Step 1 edits only the numbers.
- `docs/API.md` head line "255 routes, 38 groups, measured 2026-10-28, at v1.2.5".
- `docs/ARCHITECTURE.md:14-16` fleet line ("measured 2026-10-28 at v1.2.5").
- `docs/PROVIDERS.md:8-10` and `docs/README.md:13-16` measured-at lines.
- `plans/2026-12-12-six-harbor-full-upgrade.md` — the wave list Step 3 walks; read-only, never edited (a committed plan is not rewritten).

## Verification

- **Docs census**: for each re-inked number, run its command and compare; report the command and its output verbatim. Done when every written figure equals the run.
- **Parity matrix**: every row has a source tag (`this tide`, `plan 2026-12-12`, or `upstream read <harbor>:<path>`) or is UNVERIFIED. Done when no row is bare.
- **Step 5 (if it fires)**: concrete input → expected observable output on the new test, red-before/green-after proven, plus the area's existing suite still green.
- **Commit proof**: `git show --stat` of the new commit lists only the intended paths; `git status` still shows the W3 tree and `ci.yml` exactly as they were.

## Assumptions & contingencies

- If `SCHEMA_VERSION` read from `schema.js` disagrees with the migration count, write the schema value and flag the discrepancy in `TECH_DEBT.md`.
- If a count command returns a different number at execution time than the table above, the command wins; write its output.
- If the Star releases a new version mid-execution, use the new version everywhere the version is written.
- If Step 3 finds an item the plan calls MISSING but which is present only as a dead file (no consumer), classify it PARTIAL and record both facts.
- If the W3 ledger tree changes underfoot, do not touch it; the pathspec-only commit is the whole protection.
