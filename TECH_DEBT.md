# Technical Debt

> The harbor's ledger of what is known and not yet done. Every entry is measured or
> named with its evidence; nothing here is speculative. Re-derive rather than trust.

Last audit: **2026-12-12**, at **v1.2.74** (`dffa7009`, branch `feat/five-current-carry`).

### Not yet done from the 2026-12-12 mission charter

Re-opened 2026-12-12 after an advisory audit: the tide above is a census + usage-guard +
post-exchange-split tide, **not** the whole mission. The charter's larger phases still stand:

| Charter section | State | Why it waits |
|-|-|-|
| §13.2 eight Shorekeeper themes | MISSING | only `light`/`dark`/`system` exist (`src/shared/constants/config.js:38-41`); a real theme system is a multi-file frontend tide |
| §7.4 / `autoclaw`, `qoder-team` provider lanes | MISSING | native desktop protocol + captcha sign-in; no live credential or test path |
| §11 OTLP observability consumer | PARTIAL | `src/lib/observ/auditOtlp.js` exists with no consumer importing it |
| §lockfile verifier | PRESENT, unwired | `scripts/verify-lockfile-npm10.mjs` is never called by CI or Docker |
| Kiro `TokenType` catalog, §10 performance | UNVERIFIED | no measurement was taken; no performance claim is made |
| Campaign Union consumers (migration 031) | inert by decree | tables landed, no reader/writer bound (E1) |
| Hull-less releases `0.72`/`0.73` | mast re-run owed | a cancelled tag build ships no image; re-run at the Star's word |

Nothing above is claimed done. Each row is either blocked on a credential I do not hold,
a decree already sealed, or a decision that belongs to the Star.

## Parity with the sibling harbors

Sources: `docs/research/COMPETITOR_PARITY.md` (the matrix) and the sealed
`plans/2026-12-12-six-harbor-full-upgrade.md` (the waves).

| Item | State | Why it remains |
|-|-|-|
| `autoclaw` provider (9router-go) | MISSING, deferred | OAuth-only (Z.ai account, `CategoryOAuth`), rotated lazily on the request path, and its sign-in is captcha-gated upstream. It needs a real OAuth lane plus a captcha decision the Star has not given; a registry row alone would ship a dead lane. |
| `qoder-team` (9router-go) | MISSING, deferred | The `qoder` family is present (`qoder`, `qoder-cn`, `qoder-team` has no registry file); the lane's upstream definition was not ported, so it is recorded as a gap rather than a partial. |
| Mibp `custom-server-hooks.mjs` seam | Refused | Vela deliberately deleted the fs-path import (2026-09-30); the seam is the opposite fork and a heavier route. |
| WARP egress rotation, free-proxy import, `allowRemoteNoApiKey`, hooks overlay | Refused | Security/ops covenant — unproven-200 WARP, MitM-by-listing, keyless remote door. |
| Signup farms, `freemodel`/genspark executors, check-in claim loops, `123456` fallback | Refused | Covenant / client-identity impersonation / security. |
| Rust (SRouter) and Go (9router-go) single-binary engines | Refused | Architecture refusal, not a feature refusal — Vela stays Next standalone + Docker. |

## Documentation still not re-measured

These charts still carry older stamps; they were out of this tide's scope and are
listed so the next keeper knows rather than discovers.

- `docs/API.md` § media/search tables and later sections beyond the route census stamp.
- `docs/PROVIDERS.md` § Pricing (pricing live-fetch paths) and § Adding a provider examples.
- `docs/ARCHITECTURE.md` § later systems sections (only the provider/executor/schema census was re-inked).
- `docs/STORAGE.md`, `docs/DEPLOYMENT.md`, `docs/ENVIRONMENT.md`, `docs/TROUBLESHOOTING.md` — not audited this tide.
- `CLAUDE.md` § "Recent Tides": `v1.0.41` is the newest row; the `.53–.58` gap and every tide after `v1.0.59` are unrecorded there.

## Known-fails baseline

`tests/__baseline__/known-fails.txt` holds **28** entries. They are the accepted-red set
for the blast-radius gate; re-baselining them to make a gate pass is forbidden
(`CLAUDE.md` § The Test Covenant).

## Releases without a hull

`v1.2.72` and `v1.2.73` are released with tags and Releases but no Docker image
(named in `CHANGELOG.md`). Recovery, if ever wanted, is a fresh patch per tide, not a
re-tag.

## Schema and registry notes

- `SCHEMA_VERSION = 31` and the 31 migration files agree; the `CLAUDE.md` migration
  table now carries rows `024`–`031`.
- The registry tripod is `216 on disk = 212 imported + 3 hidden + 1 helper`, 165
  dialable. The census suite `tests/unit/provider-registry-census.test.js` is the guard.
