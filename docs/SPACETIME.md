# SpacetimeDB developer guide

How the frontend talks to SpacetimeDB, and the two backend modules behind it.

## The moving pieces

| Layer | File | Owns |
| --- | --- | --- |
| Registry, resources, row feeds | `@bctb/live` (`kit/packages/live`) | One supervised connection per `(uri, module)`, ref-counted resources, reads through `rows`/`listen`. See the kit README |
| Solid bindings | `@bctb/live/solid` | `RegistryProvider`, `useLiveConnection`, `useResource`, `useConnectionSnapshot` |
| App registry | `frontend/src/lib/spacetime/registry.ts` | `createAppRegistry()`: prism through the SharedWorker, brico-app in the tab |
| SharedWorker | `frontend/src/lib/spacetime/live.worker.ts` | Holds the prism connection for every tab of the origin (`@bctb/live/worker`) |
| prism descriptor | `frontend/src/lib/spacetime/prism.ts` | `PRISM_SERVER`: prism's relay module (BitCraft world data: crafts, claims, players, regions) |
| brico-app descriptor | `frontend/src/lib/spacetime/brico-app.ts` | `BRICO_APP_SERVER`: brico's own module (accounts, filters/watches, bounties, payouts) |
| Backend module | `backend/brico-module/README.md` | brico-app's tables/reducers/views |
| Bridge worker | `backend/brico-bot/README.md` | The process joining prism + brico-app data and running the filter/bounty engine |

A page may hold two independent live connections: `PRISM_SERVER` (anonymous, world data) and
`BRICO_APP_SERVER` (OIDC-authenticated once logged in, brico's own per-account data). Both are
plain `ServerDescriptor`s: URI, module, token namespace, the generated `DbConnection.builder` and
`tables`.

## Quick reference

| When/What                                         | Use |
|---------------------------------------------------| --- |
| Getting the connection for a page                 | `useLiveConnection(PRISM_SERVER)` or `useLiveConnection(BRICO_APP_SERVER)`, during render; holds the connection for the component's lifetime without dialing |
| Declaring which tables/rows I need                | A `ResourceSpec` (`{key, tables}`), passed to `connection.request(spec, {onChange})` |
| Reusing rows another page already subscribed to   | Reuse the *same* `spec.key`: the registry shares the subscription and unsubscribes only after the last claim releases |
| Reading rows                                      | `connection.rows(tables.x)` (an iterator with `.filter`/`.map`/`.toArray`) and `connection.count(tables.x)`. Never `conn.db`: over the SharedWorker there is no SDK cache in the tab |
| Calling a reducer or procedure                    | `connection.active()?.reducers.x(...)`: brico-app only, it is never shared |
| Showing connection health                         | `connection.status()` (`connecting` / `syncing` / `live` / `error` / `closed`) |
| Knowing when *my* data is actually here           | The `ready` a specific `request(...)` call returned, not `status()` |
| A live signal driving `createEffect` side effects | Wrap the specific boolean/derived value in its own `createMemo` first, see "Signals over live data" |
| A table whose rows arrive as a live feed          | `LiveTable`, not `DataTable` |
| Adding a table to a resource                      | `wholeTable(tables.x)` or `someRows(tables.x, tables.x.where(...))` from `@bctb/live` |
| Subscribing to a view that takes arguments        | A raw SQL string, `{table: "user_comments", query: "SELECT * FROM user_comments('item:1')"}`; filter the shared rows by the argument when reading |

View-with-arg format is as of SpacetimeDB 2.14.

## Registry

`RegistryProvider` (in `app.tsx`, above the router) provides the app registry, so it outlives route
transitions. `useLiveConnection(server)` returns a `SolidConnection`: `status`, `error`, `identity`,
`active`, `open`/`close`/`reconnect`, `primeToken`/`clearToken`, `request`, `rows`, `count`. Call it
during render: it holds the connection until the component unmounts. Holding does not dial; the
first `request` does.

The registry keys connections by `(uri, module)` and reference-counts two things:

- **Per resource**: callers passing the same `spec.key` share one subscription; it drops only after
  the last claim releases.
- **Per connection**: the socket closes only after every resource and every hold on it is gone.

Both wait a grace period (20 s) before tearing down, so a route transition (browse → detail → back)
never pays for a new handshake and full re-subscribe.

`AccountProvider` (`lib/account/state.tsx`) holds `BRICO_APP_SERVER` for the app's lifetime and
calls `close()` itself on logout, since its own hold never unwinds.

The prism relay goes through `live.worker.ts`, a SharedWorker: every tab of the origin shares one
socket and one subscription per resource, and each tab gets the rows of the tables its resources
cover as BSATN (decoded into real `Identity`/`Timestamp` instances). A tab's claims are released on
`pagehide` or when it stops pinging; its next message gets them back. Where SharedWorker is missing
(Chrome on Android), or the worker fails to start or answer, the registry falls back to in-tab
connections; `VITE_SHARED_LIVE=false` forces that for debugging.

## Adding a resource

A `ResourceSpec` is `{key, tables}`. `key` is the resource's identity: callers who want the same
rows must pass the same key, and a per-object resource folds the id into it
(`crafts:detail:1234`). `tables` lists `{table, query}` pairs:

```ts
// Whole table:
wholeTable(tables.claimInfo)

// Narrowed (server-side .where(...)):
someRows(tables.playerState, tables.playerState.where(row => row.entityId.eq(id)))
```

Then `const request = connection.request(spec, {onChange, onDispose})`. `onChange` fires when the
subscription applies, once per delivered server message that changed one of the resource's tables,
and once for a requester joining an already-applied resource. It is per requester; for a busy table
coalesce it (see `relay.ts`'s `throttle`/`leadingAndTrailing`: a snapshot rebuilt at most once per
`REBUILD_INTERVAL_MS`).

`request.ready()` and `request.release()` come back; `release()` is idempotent and runs with the
owning computation's cleanup when the request was made inside one. `onDispose` runs once when the
resource is actually dropped (grace elapsed, or the connection shut down), for every request that
passed one, including requests released before that (`relay.ts`'s effort history).

**prism vs brico-app**: world data (crafts, claims, players, regions) is prism, always anonymous.
Per-account data (accounts, saved filters, watches, bounty rules, payouts) is brico-app, which needs
a primed token (`conn.primeToken(idToken)`) before its `my_*` views return rows (see
`backend/brico-module/README.md`). A stored token whose dial fails is dropped
(`dropTokenOnConnectError`, set on both servers), so the retry is anonymous: the public bounty view
still loads, and prism gets a fresh identity if the relay no longer accepts the old one. A
page needing both holds two `useLiveConnection` calls and joins their rows client-side.

## Status vs readiness

These answer different questions, and gating on the wrong one is the most common bug here:

- **`connection.status()`** is connection-wide: `connecting → syncing → live`, or `error`/`closed`.
  It becomes `live` once every resource registered at that moment has applied, and does not go back
  to `syncing` when a resource is added later. Use it for connection health (a badge, a reconnect
  button), never as "my data is here".
- **A request's `ready()`** is per request: `false` until that request's subscription has applied,
  again while the connection is down, and for good once the request is released. Gate loading states on it (`relay.ts`'s
  `CraftRelay.ready`, `CraftDetailRelay.ready`).

A coalesced rebuild can lag `ready()` by one throttle interval, which briefly shows an empty
snapshot as ready. Rebuild synchronously when `ready()` flips, as `relay.ts` does with
`if (isReady) rebuild();` before `setReady(isReady)`.

## Signals/memos over live data

A live row (an account, a craft, anything arriving over a subscription) gets replaced on **every**
write, including ones nothing on screen actually depends on — `account`'s row is rewritten every
time `lastSeenAt` bumps, from this device's own reconnects or another live session on the same
account. Solid's `createEffect` re-runs on every write to a signal it reads, not just ones that
change a value the effect cares about.

**Never gate a `createEffect` with cleanup/resource side effects (subscribing, `request`,
opening a connection, ...) directly on a live row or a naive derivation of one.** Wrap the specific
thing the effect actually depends on in its own `createMemo` first, so the effect only re-runs when
*that* value changes:

```ts
// Bad: re-runs on every row write, including irrelevant ones (e.g. lastSeenAt).
createEffect(() => { if (account() !== null) doSomething(); });

// Good: stable across writes that don't change the derived value.
const isLoggedIn = createMemo(() => account() !== null);
createEffect(() => { if (isLoggedIn()) doSomething(); });
```

`lib/account/state.tsx`'s `isLoggedIn` is the canonical example — its own doc comment and
`account`'s both explain this, and `lib/crafts/filter-sync.tsx`'s `loggedIn` hit the bug this
guards against (a second session on the same account touching the row re-triggered subscribe/
unsubscribe). This applies to any live row, not just accounts — the pattern is general, not an
account-specific quirk.

## `LiveTable`

`components/data-table/live-table.tsx` — table chrome for rows that arrive as a **live feed**
(subscription-driven, ticking several times a second), as opposed to `DataTable`, which is built
around the static game-data tables (search, faceted filters, URL round-tripping, per-table facet
row models installed unconditionally). A feed doesn't want any of that: filtering belongs to
whatever domain-specific filter UI the page already has (e.g. `FilterBuilder`), and re-deriving
per-column facets over a fast-changing dataset is pure waste.

`LiveTable` keeps only sortable headers, pagination, the "View" column-visibility toggle and the
persisted hidden-column set — shared with `DataTable` via the same settings store, so a column
hidden on one behaves identically on the other (`name` must be unique across both). It disables
`autoResetPageIndex`/`autoResetExpanded` (a live feed replacing `data` every tick would otherwise
bounce the reader back to page 1 / collapse every expanded group on the next tick). Pass
`getRowId` — feed row objects are rebuilt every tick, so stable identity has to come from the data,
not object reference.

## Backend: tables, views, reducers

Full details live in `backend/brico-module/README.md` (schema/views/reducers) and
`backend/brico-bot/README.md` (the process that bridges prism + brico-app). Two rules worth
repeating here because they're easy to get wrong from the frontend side:

- **New tables are private by default.** A client never subscribes to a table directly — it
  subscribes to a **view**, gated on `ctx.sender` (a `my_*` view) or on `service_principal`
  membership (an `all_*` view, for `brico-bot`). Prefer a *query* view (`ctx.from.x.where(...)`) —
  the server filters and maintains it incrementally. Only fall back to a *procedural* view
  (`ctx.db` + a materialized array) when the result spans multiple tables, or when the filter column
  is `t.option(...)` (`.eq()` on an optional column silently matches nothing — use an index
  accessor's `.filter()` instead).
- **Reducers validate every argument server-side.** A reducer is a public entry point regardless of
  what UI calls it — a hand-crafted `spacetime call` bypasses every frontend parser. Validate shape
  (e.g. `saved_craft_filter.filterJson` against `validateFilter`), check ownership before mutating
  another account's row, and never trust an identity passed as an argument — use `ctx.sender`.

## Verification

```bash
npm run typecheck                                          # frontend
npm run typecheck --prefix backend/brico-module/spacetimedb # backend module
npm run typecheck --workspace backend/brico-bot             # bridge worker
```
