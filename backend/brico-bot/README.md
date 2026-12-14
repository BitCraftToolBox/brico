# `brico-bot` — the bridge worker

A **long-running Node process**, not a Cloudflare Worker and not a request handler. It holds two
live SpacetimeDB connections at once and runs brico's shared filter engine across both:

```
prism relay-module ──▶┐
  craft_meta          │
  craft_progress      ├──▶ brico-bot ──▶ bounty engine ──▶ craft_bounty_assignment/_entitlement
  craft_contribution  │      (one process, two DbConnections,
  claim_info/_member  │       + static CraftingRecipeDesc read once from offline BSATN)
  player_state,region │
                      ├──▶ @brico/crafts/filter ──▶ watch matches ──▶ notification rows
brico-app ────────────┘        (logged too, always)
  all_account, all_linked_integration, all_saved_craft_filter, all_craft_filter_watch,
  all_bounty_rule, all_craft_bounty_override/_assignment/_entitlement, all_loyalty_reward
```

Individual SpacetimeDB modules cannot subscribe to each other, so joining prism's world data to
brico's per-user watches (and, separately, resolving bounties against prism's craft/claim ownership)
has to happen in a **client** holding both connections. That client is this service. It also runs a
small persistent HTTP server alongside the two connections — BitAuth's OIDC relying party and
Discord's OAuth-handshake linking route, both of which finalize into `brico-app`'s
`noteIntegrationLinkExternal` reducer (see "BitAuth/Discord account linking" below), plus `/healthz`
and a Prometheus `/metrics` endpoint (see "Metrics" below).

The same process is also the **Discord bot** and the **Stelo escrow agent**:
- Discord runs over HTTP interactions only, with no gateway connection. Slash commands arrive at
  `POST /discord/interactions` (`src/discord/interactions.ts`, commands in `src/discord/commands/`),
  servers add the bot through `/discord/install`, watch matches post to linked channels
  (`src/discord/notification-sink.ts`), and watch display messages are kept current by
  `src/discord/display-manager.ts`. Commands are re-registered for every installed guild at
  startup (`src/discord/sync-guild-commands.ts`).
- Stelo is a third SpacetimeDB connection (`src/stelo/`), used to hold escrowed bounty money, link
  wallets, and execute transfers and payouts.

## Running it

From the repo root (npm workspaces — install from the root, never from here):

```sh
npm install
npm start --workspace backend/brico-bot        # or: npm run dev --workspace backend/brico-bot
npm test --workspace backend/brico-bot
npm run typecheck --workspace backend/brico-bot
```

Copy `.env.example` to `.env` (gitignored) to change configuration.

### Runtime: `tsx`, not bare `node`

The `common/` workspace packages export raw `.ts` with no build step, and
`@bctb/bindings` emits `export namespace`, which Node's strip-only TS loader rejects with
`ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. So the runtime is `tsx` — for `npm start`, `npm run dev` and
the tests (`node --import tsx --test`) alike. `tsc` is only ever run with `--noEmit`; there is no
build output and no `dist/`. A real `tsc` build stays a viable swap later (`moduleResolution` would
have to move off `bundler`), but nothing needs it today.

## Configuration

Every variable is optional. Real environment variables beat `.env`. Note the names are **not** the
frontend's `VITE_*` ones: this process is not built by Vite, does not read `frontend/.env.local`,
and reusing those names would imply otherwise.

## BitAuth/Discord account linking

`src/http-server.ts` serves four linking routes, all driven by `brico-app`'s shared
`integration_link_request` mechanism (plus `/healthz` and `/metrics`, see "Metrics" below):

- `/auth/bitauth/login?linkCode=<code>` and `/auth/bitauth/callback` — BitAuth's Authorization Code
  + PKCE (S256) flow. `src/auth/oidc-client.ts` does OIDC discovery against `BITAUTH_ISSUER`
  (`/.well-known/openid-configuration`) rather than hardcoding BitAuth's `/connect/*` paths, and
  validates the returned ID token against the issuer's live JWKS with
  [`jose`](https://github.com/panva/jose). **The `iss` claim BitAuth's discovery document declares
  is `https://auth.rumbagh.app/` (trailing slash) — the JWT verification issuer is always read from
  that discovery document, never from the configured `BITAUTH_ISSUER` string, so this can't silently
  mismatch.**
- `/auth/discord/login?linkCode=<code>` and `/auth/discord/callback` — Discord's OAuth-handshake
  variant (`src/auth/discord-oauth.ts`), plain OAuth2 against `/users/@me` (no ID token, no PKCE —
  Discord's authorization-code flow doesn't require it for a confidential client). This is
  independent of `linkDiscordViaSpacetimeAuth` (the module-side shortcut for a Discord-login brico
  account) and of the bot-initiated `/link` slash command (`src/discord/commands/link.ts`).

Both callbacks correlate the OAuth `state` param back to the link `code` a browser already created
via `beginIntegrationLink` using `src/auth/link-state-store.ts`, an in-memory, single-process TTL
map — separate from `integration_link_request` because neither BitAuth nor Discord know brico's link
codes, only the OAuth `state` this process minted for them. Either callback finalizes by calling
`noteIntegrationLinkExternal({code, externalId, externalHandle})` on the live `brico-app` connection
this process already holds, then redirects the browser back with `?linked=<provider>` or
`?linkError=<message>` using a provided `returnUrl`.

## Metrics

`GET /metrics` on the same HTTP server (`src/http-server.ts`) serves a Prometheus exposition
(`src/metrics.ts`, [`prom-client`](https://github.com/siimon/prom-client)) alongside the
process's default Node metrics (`collectDefaultMetrics`). It covers the things that actually vary
with load — snapshot build time, watch/bounty evaluation time, reducer call latency by reducer
name, and watch match counts — deliberately **not** row counts (SpacetimeDB's own metrics already
cover table sizes) and deliberately **not** anything labeled by watch id: watch ids come from
user-created saved filters, an unbounded set.

## `brico-app` visibility — the one non-obvious setup step

Every `brico-app` table is private; clients read through **views**. `my_*` views (`my_account`,
`my_linked_integration`, `my_saved_craft_filter`, `my_craft_filter_watch`) are filtered to
`ctx.sender`; the `all_*` views are the unfiltered feed built for this service, and they return
**no rows** unless the connection's identity is registered in `service_principal`. An empty
`all_account` is therefore an *authorization* result, not an error —
the process logs the exact command to fix it, including its own identity:

```sh
spacetime call --server local brico-app register_service_principal '"<identity-hex>"' '"brico-bot"'
```

The identity is stable across restarts because the connection token is persisted under
`BRICO_BOT_STATE_DIR` (one file per uri+database, mode 0600 — these are credentials; delete a file
to get a fresh identity). Running as the database owner also works and needs no registration.

## Stelo escrow against a local Stelo

Escrowed bounty currencies (`stelo-hex-coin`) move money on Stelo. For local development, publish
Stelo with its `dev-auth` feature (`spacetime publish --build-options='--features dev-auth'`), then
from this directory run:

```sh
node scripts/dev-stelo.mjs
```

It mints the bot's `localhost` identity into the state dir, seeds Stelo as the database owner (the
bot as an app, a "Hex Coin" ledger, an escrow wallet, two payer wallets, a payee wallet) and prints
the `STELO_*` lines for `.env`. It is safe to re-run; set `PAYER_PLAYER_ID` / `PAYEE_PLAYER_ID` to
seed other BitCraft players as the wallets' owners. The bot also needs to be registered as a
`brico-app` service principal (see above), and `brico-app` published with the escrow tables.

## Layout

| Path | What it is |
| --- | --- |
| `src/main.ts` | Entrypoint: wires both connections, the bridge, sinks and the HTTP server; signal handling. |
| `src/config.ts` | Every env knob, in one place. |
| `src/log.ts` | Tiny leveled/scoped logger. |
| `src/metrics.ts` | Prometheus counters/histograms, served by `http-server.ts`'s `/metrics` route. |
| `src/bridge.ts` | The bridge: relay snapshots × watches → `evaluateFilter` → added/finished/removed events, with bounty assignment run first each tick so watches see live `payout`/`currency`. |
| `src/bridge.test.ts` | Match-transition tests against synthetic snapshots. |
| `@bctb/live` (kit) | The connection registry each connection runs on (supervised reconnect, token store, one resource per connection), row feeds (`listen` + `feedListener`/`keyedFeed`: a `reset` snapshot each time the subscription applies, including after a reconnect, then one batch per SDK message) that drive the prism row cache, the `brico-app` caches and the Stelo cache, and `createCoalescer`. `@bctb/live/node` has the file token store. |
| `src/relay/prism.ts` | prism connection + coalesced `CraftSnapshot`, including `craft_contribution`. |
| `src/relay/subject.ts` | Relay rows + static recipe data → `CraftSubject` for the filter engine. |
| `src/game-data/store.ts` | The static tables the bot reads (`GameTables`) and `createGameDataStore`, one `@bctb/static-data` store over the offline BSATN files, so each table is decoded once; `Lookup`/`liveLookup`, the index type the game-data modules return, which reads the store's current rows on every call. |
| `src/game-data/recipes.ts` | `CraftingRecipeDesc` → `RecipeIndex` (effort/skill/level/output item), loaded at startup (fatal on failure), then rebuilt from the store whenever its tables change. |
| `src/app/connection.ts` | `brico-app` connection: the subscribed tables, the feeds into `AppCache`/`EscrowCache`, and the periodic drift check. |
| `src/app/watch-source.ts` | Where watches come from: `brico-app` accounts, a JSON file, or built-in defaults. |
| `src/app/notification-sink.ts` | Turns a fired watch into a `notification` row on `brico-app` via `postCraftNotification`. |
| `src/app/app-cache.ts` | The bounty-related `brico-app` tables mirrored through feeds, with a per-tick delta of what changed (`full` after any reset). |
| `src/app/bounty-sink.ts` | Per tick, over the changed crafts and ledger rows only: resolves each craft's bounty, prices contributor effort, and resolves loyalty bonuses, writing `craft_bounty_assignment`/`craft_bounty_entitlement`/`loyalty_bonus_total`. |
| `src/http-server.ts` | The BitAuth/Discord link callback HTTP server. |
| `src/auth/oidc-client.ts` | Generic OIDC Authorization Code + PKCE relying-party client, used for BitAuth. |
| `src/auth/discord-oauth.ts` | Discord's plain-OAuth2 account-linking handshake. |
| `src/auth/pkce.ts` | PKCE (S256) and OAuth `state` generation. |
| `src/auth/link-state-store.ts` | In-memory TTL map correlating an OAuth `state` to a pending `brico-app` link code. |

Shared code is imported **by package name**, never by relative path or a tsconfig alias:
`@brico/crafts/filter`, `@bctb/prism-bindings`, `@brico/bindings/brico-app`. The filter engine is
**not** vendored here — byte-for-byte agreement with the frontend's matching behaviour is the entire
reason it is a workspace package. The declared `spacetimedb` range is kept identical to
`common/bindings/package.json`'s so npm hoists one copy: two copies of a SpacetimeDB SDK in one
process would mean two module registries and two sets of `DbConnection`/row-class identities.

## Warning

- **The offline BSATN assets have to actually be checked out.** `src/game-data/recipes.ts` reads
  `crafting_recipe_desc.bsatn` straight off disk (default: `frontend/public/bsatn/static/`, see
  `BRICO_BOT_GAME_DATA_DIR`), so a checkout of this repo without the frontend's static assets — or a
  standalone deploy of just this package — needs that variable pointed at a real copy. Missing or
  unreadable is a startup-time fatal error, deliberately: every craft's effort/skill/tier/item is
  derived from this table, so starting the bridge without it would silently misclassify every craft
  as effort-0 and item-less rather than failing loudly.
