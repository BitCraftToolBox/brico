# `common/` — shared workspace packages

Code imported by more than one project in this repo. Every entry here is an npm workspace member
(see the root `package.json`), so consumers depend on it **by package name** — never by a relative
path or a tsconfig `paths` alias. That keeps resolution working identically under Vite, `tsc`,
`tsx`, and plain Node with no per-consumer configuration, and guarantees a single hoisted copy of
the SpacetimeDB SDK rather than one per project (two copies means two module registries and two
sets of row/connection class identities in the same bundle).

| Package | Contents | Depends on |
| --- | --- | --- |
| `@brico/crafts` | Framework-free craft logic. `./filter` is the AND/OR/NOT filter engine that the web preview and `brico-bot`'s notification matching must agree on byte-for-byte. | nothing |
| `@brico/bindings` | Generated SpacetimeDB **2.x** client bindings for brico's own modules: `./brico-app` and `./stelo`. | `spacetimedb` |

Packages shared with other BitCraftToolBox apps live in the `kit` submodule (`kit/packages/*`, also
workspace members; see `kit/README.md`):

| Package | Contents |
| --- | --- |
| `@bctb/bindings` | Generated BitCraft upstream bindings. Brico imports `@bctb/bindings/region/types` for offline BSATN decoding through `@bctb/static-data` (`~/lib/bitcraft-data.ts`, `backend/brico-bot/src/game-data/store.ts`); no live connection reads from it. |
| `@bctb/prism-bindings` | Generated bindings for prism's `relay-module` (`just generate-kit-bindings` in prism). |

## Notes

- **One SpacetimeDB SDK version.** Every workspace declares `spacetimedb` with the same exact
  version. If declarations diverge, npm nests a second copy under the consumer instead of
  hoisting, reintroducing the duplicate-registry problem. Kit packages declare it as a peer
  dependency.
- The packages export raw `.ts`. There is no build step, so `moduleResolution: "bundler"` (or a
  bundler/`tsx`) is required in every consumer.
- Kit changes reach brico by bumping the `kit` submodule (`update-submodules.yml`, or
  `scripts/bump-kit.sh` in the BitCraftToolBox working folder). Clone and CI checkouts need `--recursive`, because the
  BitCraft bindings are submodules nested inside the kit.
- `backend/brico-module` is deliberately **not** a workspace member: it pins its own TypeScript and
  builds to WASM through the SpacetimeDB CLI, and a module cannot consume client bindings anyway.
