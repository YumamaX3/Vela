# 📜 The Plans Register — Vela's Local Overlay (.omp/plans)

> Machine-readable index over the plans that live inside the Vela repo's `.omp/plans/`
> (the omp-ground overlay, untracked by git). Statuses are quoted from the files themselves,
> never inferred. Supersession is both-sided: the old plan gains `superseded_by`, the new one
> gains `supersedes`, and both rows update in the same tide.

| Slug | Title | Status (as recorded) | Window | Supersedes | Superseded by |
|---|---|---|---|---|---|
| `2026-11-28-five-current-carry` | ADR — The Five-Current Carry: Vela's Full Upstream Convergence v2 | `published` (sealed by the Star's word 2026-11-28; five adversarial verdicts absorbed; Wave 0 armed) | closed early by the Star | `VELA_UPSTREAM_CARRY_V05116_PLAN` (executed as v1.2.71) | — |
| `VELA_UPSTREAM_CARRY_V05116_PLAN` | Full Upstream Carry — decolua/9router v0.5.110→v0.5.116 into Vela | `executed` (sealed v1.2.71, 2026-11-13; delta closed) | — | — | `2026-11-28-five-current-carry` |
| `ENDPOINT_SHORE_SEPARATION_THE_PLAN` | Endpoint/Shore separation | `not recorded in file` | — | — | — |
| `ZCODE_PLAN_VELA_PORT_PLAN` | ZCode → Vela port plan | `not recorded in file` | — | — | — |
| `ZCODE_PLAN_VELA_PORT_PLAN-1` | ZCode → Vela port plan (rev) | `not recorded in file` | — | — | — |

## Owed debt (named, not hidden)

Three plans carry no status line — their state cannot be re-derived from the file. Closing the
debt means adding a status after reading, or archiving with a pointer here. The INDEX itself was
minted 2026-11-28 at the five-current-carry ceremony (the directory had none before — a named
bookkeeping debt of the prior tides, closed here).
