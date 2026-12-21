# The Campaign Register — Five-Current Carry (stable IDs, machine-checked)

> The sealing authority per ADR §3.5: rows carry stable IDs minted once, never renumbered;
> dispositions move only by a wave's seal commit; `scripts/verify-register.mjs` blocks every
> seal. Provenance columns cite file:line or commit; `evidence` names the test or the gap.

Row grammar: `ID | class | source | behavior | wave | disposition | evidence`

## MEND class — the in-house defects

| ID | Behavior | Wave | Disposition | Evidence |
|---|---|---|---|---|
| MEND-01 | capacity strip cuts tool-call pairs | W1 | landed | contextFit.js:193-231 groupMessages/dropOldest; context-fit.test.js (a-f) 6/6; commit a8dfe3d70 |
| MEND-02 | strip drops middle when history fits (skip-trim) | W1 | landed | contextFit.js:253 fullChars<=budget return; context-fit.test.js (a); commit a8dfe3d70 |
| MEND-03 | strip undercounts media (flat 50/block) | W1 | landed | contextFit.js:50-107 mediaPayload/hasMedia; context-fit.test.js (d); commit a8dfe3d70 |
| MEND-04 | strip tail never trims (over-budget return) | W1 | landed | bounded trim contextFit.js:236-296; context-fit.test.js (b); commit a8dfe3d70 |
| MEND-05 | appendRequestLog no-op both twins | W2 | landed | requestLedger.js; ledger test 6/6; commit 798a6356d |
| MEND-06 | no global upstream concurrency cap | W5 | queued | — |
| MEND-07 | uncapped fallback/attempt loops | W4 | in-wave | worker: wave4-attempt-limiter dispatched 2026-11-28 |
| MEND-08 | chatSettings.semaphoreEnabled declared nowhere | W5 | queued | chat.js:364 read without declaration |

## CARRY class — the verified sibling deltas

| ID | Source | Behavior | Wave | Disposition | Evidence |
|---|---|---|---|---|---|
| MIBP-01 | mibp | per-model capability overrides + edit modal | W1-addenda | queued | scouts' register (75 rows) |
| MIBP-02 | mibp | lane-rejection learning (6h memory) | W1-addenda | queued | scouts' register |
| MIBP-03 | mibp | data-URI redaction at persistence boundary | W1-addenda | queued | scouts' register |
| MIBP-04 | mibp | failed-request dashboard render | W3 | landed | attempts route + RequestLedger re-point; attempts-door-contract 2/2; commit 35ee5e566 |
| MIBP-05 | mibp | global combos-only mode | W12 | queued | — |
| 9RG-01 | 9router-go | nested combo chains depth-5 + cycle detection | W9 | queued | 898-commit drift register |
| 9RG-02 | 9router-go | per-model weighted round-robin | W6 | queued | .changes/1063 |
| 9RG-03 | 9router-go | combo contextWindowMode | W8 | queued | .changes/1209 |
| 9RG-04 | 9router-go | per-member first-token deadline | W7 | queued | .changes/776 |
| 9RG-05 | 9router-go | combo call budget | W7 | queued | sibling changelog |
| 9RG-06 | 9router-go | per-model circuit breaker | W12 | queued | sibling changelog |
| 9RG-07 | 9router-go | session affinity | W12 | queued | sibling changelog |
| 9RG-08 | 9router-go | batch model testing | W10 | queued | #759 |
| 9RG-09 | 9router-go | per-key context ceiling | W12 | queued | sibling feat(api-keys) |
| SRO-01 | SRouter | tenant portal (users/keys/portal) | W15 | queued | sr users/portal.rs; Star decree 2026-11-28 |
| SRO-02 | SRouter | search-tool interception | W13-sr | queued | gateway/interceptor.rs |
| SRO-03 | SRouter | Claude pairing guard | W11 | queued | stream.rs:157-166 |
| SRO-04 | SRouter | SSE keep-alive frames | W11 | queued | protocol/sse.rs |
| SRO-05 | SRouter | bare gemini-3.7/3.6 stems | W11 | queued | translate.rs:176-190 |
| SRO-06 | SRouter | scoped-export gzip+magic | W13b | queued | transfer.rs:136-200 |
| AM-01 | AMRouter | MAX_FALLBACK_ATTEMPTS cap | W4 | in-wave | folded into MEND-07; worker: wave4-attempt-limiter dispatched 2026-11-28 |
| AM-02 | AMRouter | Genspark provider+automation | W13a→W16 | queued | Star decree 2026-11-28 |
| AM-03 | AMRouter | Grok account automation | W16 | queued | Star decree 2026-11-28 |
| AM-04 | AMRouter | CF Workers signup automation | W16 | queued | Star decree 2026-11-28 |
| PRO-* | 9router-pro | 49 PORT rows (register tally) | W14a-d | queued | docs/9router-pro-port-register.md; re-derivation at W0-mint |

## CHT class — the charter surfaces (risk-accepted, default-OFF)

| ID | Behavior | Wave | Disposition | Evidence |
|---|---|---|---|---|
| CHT-01 | tenant portal surface | W15 | queued | Star's word `portal: "port"` 2026-11-28 |
| CHT-02 | automation suite | W16 | queued | Star's word `automation: "port"` 2026-11-28 |

## Disposition law

`queued → in-wave → landed (seal commit) → verified (image-proven release)`; branches
`carry-gap (owner, owed-by, trigger)` and `rejected (reason, re-open trigger)`. Only a seal
commit writes `landed`; only a proven GHCR image writes `verified`.
