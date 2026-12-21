# The Endpoint Shore — Separation, Depth and the Instrument Panel

**Date:** 2026-11-06 · **Repo:** `C:/Users/navis/Documents/My Project/Ai Gateway/Vela` · **Owner:** Shorekeeper (omp) · **Star:** navis

---

## 1 · Context

The Star asked for a full redesign of `/dashboard/endpoint`: separated pages, new features, new layout, new design. Three decisions were settled this tide by the Star's own word: **full separation into five shores** (the proxy console's v1.2.47 pattern, not three-shore or in-place), **the data-dense instrument panel** as visual direction, and **all five proposed features** (per-key activity chart, live request pulse, per-key security trail, cost attribution view, persistent fleet quick-actions bar).

Measured this tide: every feature's seam exists today — `DIMENSIONS` in `src/lib/db/usageNames.js:26-32` carries `keyId` as a frozen dimension (so `/api/usage/metrics/stacked?dimension=keyId` answers per-key series with no migration); `/api/security-log` accepts a `keyId` filter and masks prefixes; `/api/usage/stream` emits `activeRequests`/`recentRequests`; `/api/keys/usage` + `/api/keys/stats` carry cost/token rollups; `/api/keys/bulk` supports pause/resume/delete/setCategory/setLimits with per-item verdicts. **No backend migration is in scope.** This is a frontend separation + layout redesign over existing seams.

The precedent is the sealed, committed proxy separation (`plans/2026-11-04-proxy-console-separation.md`, shipped v1.2.47, commit `59153792`): separated routes under one zustand store mounted by a nested `layout.js`, a door registry as the one list every surface reads, `ProxyShore` as the common frame, the redirect law, the Sidebar children, the honest-chip law. The endpoint shore mirrors it. What differs: the Star chose the instrument-panel register (dense rows, tabular numbers, terminal-ink readouts) rather than the proxy hub's card register.

---

## 2 · Approach

Ordered for a tree that builds after every step. W1 and W2 are independent; W3 needs W1; W4 needs W1; W5 needs W3+W4; W6 last. No wave may begin before its predecessor's build is green.

### W1 · The store and the provider (no page changes)

1. **Create `src/app/(dashboard)/dashboard/endpoint/stores/endpointStore.js`** — a zustand store, mirroring `src/app/(dashboard)/dashboard/proxy/stores/proxyFleetStore.js`. It holds exactly what the controller holds today, moved, not redesigned: `keys`, `keyUsage`, `settings`, `requireApiKey`, `requireLogin`, `hasPassword`, `baseUrl`, `tunnelEnabled`/`tunnelReachable`/`tunnelStatus`/`tunnelUrl`/`tunnelPublicUrl`/`tunnelChecking`/`tunnelLoading`/`tunnelProgress`/`tunnelEverReachable`/`tunnelDashboardAccess`, the full Tailscale field set (`tsEnabled`/`tsReachable`/`tsStatus`/`tsUrl`/`tsAuthUrl`/`tsAuthLabel`/`tsLoading`/`tsConnecting`/`tsProgress`/`tsEverReachable`/`tsInstalled`/`tsInstalling`/`tsInstallLog`), `loading`, `error`, and every mutation name the controller exposes (`handleRequireApiKey`, `handleTunnelDashboardAccess`, tunnel/Tailscale enable-disable-connect handlers, key create/update/delete/pause, scope picker state, category and limit setters, the six modal show-flags). Move `useEndpointController.js`'s body into store actions verbatim — same expressions, same poll cadences (`STATUS_POLL_FAST_MS` 5s / `STATUS_POLL_SLOW_MS` 30s / `REACHABLE_MISS_THRESHOLD` 5 / `TUNNEL_PING_*` from `lib/constants.js`), same `provisioningDefaultKey` module-scope dedup guard.
   - **The polling machine lives in exactly one place.** Today that is `useEndpointController.js:37-739`; after W1 it is the store. The fast/slow cadence switch and the miss thresholds move with it, unchanged.
2. **Create `src/app/(dashboard)/dashboard/endpoint/EndpointProvider.js`** — mirror `proxy/ProxyProvider.js` exactly: a `"use client"` component whose `useEffect` calls `useEndpointStore.getState().load()` (idempotent — the pages' facade load joins it) and returns `children`.
3. **Create `src/app/(dashboard)/dashboard/endpoint/layout.js`** — server component rendering `<EndpointProvider>{children}</EndpointProvider>`, mirroring `proxy/layout.js`.
4. **Create `src/app/(dashboard)/dashboard/endpoint/hooks/useEndpointFacade.js`** — the selector facade mirroring `proxy/hooks/useProxyFleet.js`: subscribes with selectors (never a bare store call), exposes the same field names the components destructure from `c` today, and memoizes derived aggregates (the `missingControls`/`exposed` computations currently at `EndpointPageClient.js:139-140`) per input identity. **No component signature changes in W1** — the facade's return object keeps the exact `c` shape so W3/W4 move files without rewriting expressions.
5. **Keep `hooks/useEndpointController.js` on disk during W1** as the reference the store is verified against (byte-comparable expressions). W4 deletes it once every consumer reads the facade.

### W2 · The door registry and the redirect law (independent of W1)

6. **Create `src/app/(dashboard)/dashboard/endpoint/lib/endpointDoors.js`** — mirroring `proxy/lib/proxyDoors.js`. One frozen `ENDPOINT_DOORS` list, the single source every surface reads: the hub's cards, the Sidebar's children, cross-shore jump links. Entries, in console order:

   | slug | href | label | icon | blurb | chip |
   |---|---|---|---|---|---|
   | `keys` | `/dashboard/endpoint/keys` | API Keys | `vpn_key` | The fleet: mint, file, scope, ceiling, pause and revoke — with the usage each key has earned. | `(c) => c.keys.length` |
   | `access` | `/dashboard/endpoint/access` | Access | `lan` | The three transports — local, Cloudflare Tunnel, Tailscale — and what each is reachable on. | `(c) => (c.tunnelEnabled ? 1 : 0) + (c.tsEnabled ? 1 : 0)` |
   | `security` | `/dashboard/endpoint/security` | Security | `shield_lock` | The controls that decide whether this gateway is safe to expose. | `(c) => c.missingControls` |
   | `diagnostics` | `/dashboard/endpoint/diagnostics` | Diagnostics | `monitor_heart` | The live probe, its history, and what this browser measured. | `null` (a verb, not a count) |
   | `hub` | `/dashboard/endpoint` | Endpoint | `api` | The front door: posture, live pulse, and every lens. | `null` |

   The hub entry exists so the Sidebar's hub link is last and the hub's own card grid filters it by slug — the `PROXY_LENSES` convention verbatim. `chip(c)` is a live count where an honest one exists and `null` where it does not: **never a fabricated zero** (the §4.5 law the nav test pins).

7. **Rewrite `src/app/(dashboard)/dashboard/endpoint/page.js`** — mirror `proxy/page.js`: read `searchParams.tab`, map `{ keys, access, security, diagnostics }` to the new routes, unknown/absent → the hub itself (`/dashboard/endpoint`, no hop). `await searchParams` (Next 15 hands it as a promise). The five-tab `?tab=` URLs in the wild — bookmarks, the Sidebar's old chip links, any shared view — land on the lens they name.
8. **Preserve `#require-api-key`.** The hash today maps to the Keys room (`HASH_TO_TAB` at `EndpointPageClient.js:48`; the anchor lives at `KeysMasthead.js:18`). After separation the anchor lives on the Keys page, so `HASH_TO_TAB` moves with the KeysMasthead's new home: the hub's security banner links to `/dashboard/endpoint/keys#require-api-key` (a real address), and `SecurityWarning.js`'s `#`-prefixed `preventDefault`-and-scroll path stays for same-page anchors only. The old `?tab=keys#require-api-key` form resolves through step 7's redirect with the hash intact.

### W3 · The four shores (needs W1, W2)

9. **Create `src/app/(dashboard)/dashboard/endpoint/components/EndpointShore.js`** — mirror `proxy/components/ProxyShore.js`: `PageShell` with `eyebrow="Endpoint"`, the error banner with Retry above the subject (never gating the room), `CardSkeleton` while loading, `bodyClassName="flex flex-col gap-4"`, `className="min-w-0 px-1 sm:px-0"`. Props: `title`, `subtitle`, `icon`, `actions`, `error`, `onRetry`, `loading`, `children` — identical to ProxyShore's.

10. **Create `src/app/(dashboard)/dashboard/endpoint/keys/page.js` + `KeysClient.js`.** `KeysClient` composes the moved keys furniture over the facade: `KeysMasthead` (with `id="require-api-key"` carried on its Card — the anchor's new home), `KeyFleetPulse`, `KeyRail`, `KeyToolbar`, the Cards/Table lens pair (`LENSES` from `hooks/useKeyDeck.js`), `BulkActionBar`, `KeyDetailDrawer`, `KeyImportModal`. Move the files from `components/keys/` into the new directory tree; `useKeyDeck(c)` keeps its signature — it already receives the controller object and reads `c.keys`/`c.keyUsage` only.

11. **New feature — persistent fleet quick-actions bar.** `BulkActionBar` today appears only when a selection exists. Redesign it as always-mounted on the Keys shore: when nothing is selected it offers the fleet-level acts (Export, Import, Create Key) plus a one-line hint ("Select keys to pause, resume, file or revoke"); when a selection exists it shows the per-selection acts (`pause`/`resume`/`delete`/`setCategory`/`setLimits` — the existing `/api/keys/bulk` contract, per-item verdicts already returned by the route). One bar, two modes, no second fetch path — every act calls the deck's existing named mutations.

12. **New feature — per-key activity chart.** On the Keys shore, a `SectionCard`-style block ("Fleet traffic") reading `/api/usage/metrics/stacked?dimension=keyId&period=<window>&metric=requests&gran=1h|1d` through the facade. Draw with the house `Sparkline`/recharts (both already dependencies — `shared/components/Sparkline.js`; recharts used by `usage/page.js`). The stacked seam returns `{series:[{key,total,points:[{t,value}]}]}`; map `key` → key name via the same enrichment the route applies (apiKeyMap in `usageNames.js`). **Empty-state law:** zero series renders "No traffic in this window", never an empty frame; a failed read says "could not be read", never a fabricated zero.

13. **Create `src/app/(dashboard)/dashboard/endpoint/access/page.js` + `AccessClient.js`** — the moved `EndpointCard.js` (three transport rows: local, Cloudflare Tunnel, Tailscale, each with reachability posture and the enable/disable/connect ceremony) inside `EndpointShore`. The tunnel/Tailscale modals stay mounted across the shore's own lens switches (the current `EndpointModals` mount law).

14. **Create `src/app/(dashboard)/dashboard/endpoint/security/page.js` + `SecurityClient.js`** — the moved `SecurityTab.js`: the verdict-first card, the three control rows (require-API-key, require-login + password), the `isLoginUnsafe` warning. The verdict's arithmetic (`missingControls`/`exposed`) comes from the facade, not recomputed.

15. **Create `src/app/(dashboard)/dashboard/endpoint/diagnostics/page.js` + `DiagnosticsClient.js`** — the moved `DiagnosticsTab.js`: the probe (real request to `/api/health`, measured, failure reported), the 12-sample session sparkline, the readouts.

16. **New feature — live request pulse.** On the hub and the Keys shore, a compact strip fed by `EventSource("/api/usage/stream?period=<window>")` — the same wire `usage/hooks/useUsageStream.js` uses. Merge only the real-time fields (`activeRequests`, `recentRequests`, `errorProvider`, `pending`); never overwrite a REST picture from the stream (the W2-A law). Close the EventSource on unmount. Period-keyed: a window change re-opens the stream. **The strip is additive**: a stream that never connects leaves every other number standing.

17. **New feature — per-key security trail.** In `KeyDetailDrawer`, a new section reading `/api/security-log?keyId=<id>&limit=50` — masked prefixes only (the route's own masking law; the raw keyId never leaves it). Rows: kind, when, and the masked prefix. Empty renders "no events recorded"; a failed read says so. `ID_KEY` shape (`/^[0-9a-f]{8,64}$/i`) is the route's own guard — pass the key's id unchanged; a malformed id answers 400 and the drawer shows the error, not silence.

18. **New feature — cost attribution view.** A `SectionCard` on the Keys shore ("Spend") reading `/api/keys/usage?period=<window>` (per-key `{requests, promptTokens, completionTokens, totalTokens, cost, lastUsed}`) and the census totals from `/api/keys/stats?period=<window>`. Rows sorted by cost desc, tokens and cost formatted, the window selector shared with the existing `PERIODS` from `hooks/useKeyDeck.js` (24h/7d/30d/60d/all). Absent keys (no traffic in window) are absent from the rollup — show them as zero-traffic rows with the census total reconciled, or say "N keys had no traffic", never invent numbers.

### W4 · The hub, the redirect survivors, and the old shell's retirement (needs W1–W3)

19. **Create `src/app/(dashboard)/dashboard/endpoint/hub/page.js` + `HubClient.js`** — mirror `proxy/hub/HubClient.js`: `EndpointShore` frame; the posture census (active/paused/expiring/expired + scoped/limited/idle coverage from the stats census, `keyUsage` fallback while in flight with the label saying which); the live pulse strip (step 16); a "Recent requests" card reading `/api/usage/request-logs` (the same `getRecentLogs(200)` the Log Harbor reads — recent rows, masked prefixes, honest "no requests yet"); and the door grid from `ENDPOINT_LENSES` (hub filtered out) with live chips. The hub never gates on `loading` — the doors are the one thing that matters if the load failed.
20. **Delete the five-tab shell.** `EndpointPageClient.js` is replaced by the five shores; delete it. `components/tabs/` (OverviewTab, SecurityTab, DiagnosticsTab), `components/endpoint/EndpointCard.js`, `components/keys/KeysCard.js` are moved into their new homes (W3) and deleted at the old addresses. `hooks/useEndpointController.js` and `hooks/useKeyDeck.js` move or are absorbed: `useKeyDeck` keeps its file and signature (every lens already calls it); `useEndpointController` is deleted once the store holds its body (W1 step 5's promise discharged).
21. **Retire the modals' old mount point honestly.** `EndpointModals` mounts from `EndpointPageClient` today. After separation the modals are owned by a single mount in `EndpointProvider`'s tree: create `components/endpoint/EndpointModalsHost.js` that renders `<EndpointModals c={facade} />` once, mounted by `layout.js` under the provider — so a modal opened on Keys survives a walk to Access (the same never-strand law the current shell enforces, now across routes).
22. **The old address never 404s.** `proxy-pools/page.js` and `proxy-fitness/page.js` are the precedent (`redirect()` from `next/navigation`). `/dashboard/endpoint` with an unknown `?tab=` goes to the hub (step 7). No endpoint route is deleted; files move, redirects catch the old shape.

### W5 · Navigation (needs W3, W4)

23. **`src/shared/components/Sidebar.js`** — the Gateway section's endpoint tile gains `children: ENDPOINT_CHILDREN`, built from `ENDPOINT_DOORS` the way `PROXY_CHILDREN` is built from `PROXY_DOORS` (Sidebar.js:48-52): `{ href, label, icon }` per door, hub last. Import `ENDPOINT_DOORS` from the endpoint's own `lib/endpointDoors.js` — the address comes from the console, never from a second copy in the rail (the W5 law verbatim). The room tile's own `href` stays `/dashboard/endpoint`; its `chip: "keys"` keeps reading the nav pulse's `keys.total` (unchanged behavior).
24. **`src/shared/components/QuickNav.js`** — the existing `{ href: "/dashboard/endpoint", label: "Endpoint & Key", icon: "api" }` entry stays as-is (the hub is the room's front door); no change needed unless the walk proves the active-state wrong.
25. **The nav test's claim set.** `tests/unit/nav-rail-sections.test.jsx` pins the Gateway section's doors and the Proxy eight-shore set. Extend its claim-set describe block with the endpoint's five doors (routes `/dashboard/endpoint`, `/dashboard/endpoint/keys`, `/dashboard/endpoint/access`, `/dashboard/endpoint/security`, `/dashboard/endpoint/diagnostics`) in the same tide — the proxy W5 precedent updated its test in the same wave, never after.

### W6 · Verification (last)

26. The battery in §4 below, in order, before the tide is called done.

---

## 3 · The Design — the Instrument Panel

Direction declared: **Data-Dense Pro** (ClickHouse/PostHog/Grafana family) anchored against **Terminal-Core** (Warp/Raycast) — two anchors, one look that is neither. The dials: **ENERGY 2** (restrained, instrument-like), **RHYTHM 2** (consistent rows, few breaks), **MOTION 2** (state transitions only, one reveal). The house tokens hold unchanged — this is a layout and density redesign, not a rebrand.

- **Density.** Rows over cards where the content is a fleet: tabular numbers (`tabular-nums`) on every measured value, `text-2xs`/`text-xs` rungs, hairline `border-border-subtle` dividers between rows (the hub's recent-routes table is the register to copy). Cards survive where the content is a single posture (the masthead's require-key gate, the security verdict).
- **One accent.** `--color-brand-500` on semantic marks only (status dots' live state, the active lens, section glyphs). Status color rides the house scale: `text-emerald-600 dark:text-emerald-400` ok, `text-amber-600 dark:text-amber-400` warn, `text-red-500` down — each carrying its word beside it (R-22: never color alone).
- **Terminal-ink readouts** for the two secret-shaped surfaces the room already established: the address strip and the probe result (`--color-terminal` / `--color-terminal-text`, measured 12.9:1 in the current OverviewTab). The new live-pulse strip inherits that surface — a live count belongs in the vault's ink.
- **Motion.** Only the house ladder: `.motion-control` (120ms state flips), `.motion-enter` (180ms arrivals), `.motion-fill` (320ms, the meter/progress geometry). The one orchestrated moment: the hub's door grid and the Keys pulse strips stagger in at `--motion-stagger` (45ms) with opacity+translate only. Reduced-motion is clamped globally (`globals.css`), so the surface lands at its final state with the dial at zero — no per-component guard is added (the house law).
- **Refusals named:** no SaaS Card Kit (identical rounded cards with one soft gray shadow), no glassmorphism, no gradient washes as decoration, no pill-everything, no sparkle glyphs, no grid backgrounds, no tracked-out ALL-CAPS eyebrow above every heading, no middle-dot meta strings, no `WORD — fragment` labels, no fade-and-slide-up on every section. Contrast is measured per composed pair with `check_contrast` before the wave seals; the token test's light/dark brand-500 equality is untouched.

---

## 4 · Verification

Run in order, from the repo root (`C:/Users/navis/Documents/My Project/Ai Gateway/Vela`). Each step's green is the next step's license.

1. **Build gate** — `npm run build` clean. (The proxy separation's W6 used typecheck+lint; this repo's build subsumes both — if a separate `npm run typecheck`/`npm run lint` exists in package.json, run it too.)
2. **The nav test** — `npx vitest run tests/unit/nav-rail-sections.test.jsx` green with the extended claim set (step 25).
3. **The key render suites** — `npx vitest run tests/unit/key-pills-render.test.jsx tests/unit/key-import-chunked.test.js tests/unit/key-routes-pooled.test.js` — the moved components still render their words.
4. **The full suite against baseline** — the repo carries `tests/__baseline__/`; a pass→fail line must be proven pre-existing or mended in this tide (the v1.2.50 lesson).
5. **New-behavior proof — the separation walks** (dev server, `npm run dev`; the login wall handled per the Vela browser-proof pattern): load `/dashboard/endpoint` → hub renders, doors visible, chips honest. Walk each door: Keys (fleet renders, quick-actions bar visible unselected, chart empty-state when no traffic), Access (three transports, reachability), Security (verdict + controls), Diagnostics (probe runs, sample appends). Each URL is directly loadable (deep link, not tab state).
6. **New-behavior proof — the redirect law**: `/dashboard/endpoint?tab=keys` lands on `/dashboard/endpoint/keys`; `/dashboard/endpoint?tab=bogus` lands on the hub; `#require-api-key` from the hub's warning lands on the Keys page's anchor.
7. **New-behavior proof — the five features**: (a) activity chart renders series for a key with traffic and the honest empty state for a window without; (b) the live pulse strip connects (DevTools Network shows the EventSource open) and additive-merges; (c) the key drawer's trail section lists masked events for a key that has them and the empty state otherwise; (d) the spend view's per-key cost reconciles with the stats census total; (e) the quick-actions bar pauses a selected key and the row's posture flips.
8. **Console clean** on every shore walked; no failed requests in the Network panel beyond the honest ones the surfaces report.

---

## 5 · Critical Files & Anchors

| Path | Symbol / region | Why it disambiguates |
|---|---|---|
| `src/app/(dashboard)/dashboard/proxy/stores/proxyFleetStore.js` + `ProxyProvider.js` + `lib/proxyDoors.js` + `hub/HubClient.js` | the whole pattern | The four files this plan mirrors; read them before writing any endpoint twin. |
| `src/app/(dashboard)/dashboard/endpoint/hooks/useEndpointController.js` | lines 37-739 | The polling machine and every handler that moves into the store verbatim. |
| `src/app/(dashboard)/dashboard/endpoint/EndpointPageClient.js` | lines 88-178 | The shell being retired: tab state, HASH_TO_TAB, the modal mount law, the TABS array. |
| `src/app/(dashboard)/dashboard/proxy/page.js` | the redirect map | The exact redirect shape W2 step 7 copies. |
| `src/shared/components/Sidebar.js` | lines 48-52, 78-87 | PROXY_CHILDREN construction + the Gateway section the endpoint children join. |

---

## 6 · Assumptions & Contingencies

- **The store's move is verbatim, not a rewrite.** If any controller expression turns out to depend on closure state a store action cannot see (a `useRef` read mid-poll), the fallback is: keep that expression in the facade hook as a thin wrapper over the store, exactly as `useProxyFleet` wraps `useProxyFleetStore`. The polling cadences never change either way.
- **The Keys page is heavy; the others are thin.** That is the content's shape, not a defect. If a shore proves too thin to stand alone in the walk (step 5), it merges into the hub as an in-page section — the Star's chosen architecture is five shores, and a thin shore still earns its address through the door registry.
- **The chart's series naming** comes from the route's own enrichment; if `series.key` arrives as a raw keyId rather than a name, resolve through the same apiKeyMap the route uses and fall back to the masked prefix (`displayPrefix`) — never print a raw id as a label.
- **The live strip is additive by law.** If `/api/usage/stream` is dark on some deployment, the strip renders its "live feed unavailable" line and every other number on the page stands — the step-16 merge contract guarantees no REST field is ever overwritten by stream data.
- **`/api/security-log`'s retention** (the route reports `retentionDays`) bounds the trail's depth; the drawer says "events within N days" rather than implying forever.
