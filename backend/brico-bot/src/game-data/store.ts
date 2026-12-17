/** store.ts — the static BitCraft tables the bot reads, decoded once from offline BSATN on disk. */
import {BuildingDesc, CargoDesc, CraftingRecipeDesc, ItemDesc, SkillDesc} from "@bctb/bindings/region/types";
import {bsatn, createStaticStore, defineTable, type StaticStore} from "@bctb/static-data";
import {fsSource} from "@bctb/static-data/node";

export type {StaticStore};

export const GameTables = {
    item: defineTable<ItemDesc>("item_desc", ItemDesc),
    cargo: defineTable<CargoDesc>("cargo_desc", CargoDesc),
    craftingRecipe: defineTable<CraftingRecipeDesc>("crafting_recipe_desc", CraftingRecipeDesc),
    skill: defineTable<SkillDesc>("skill_desc", SkillDesc),
    building: defineTable<BuildingDesc>("building_desc", BuildingDesc),
};

/** One store per process: each table is read and decoded once, however many indexes use it. */
export function createGameDataStore(gameDataDir: string): StaticStore {
    return createStaticStore({source: fsSource(gameDataDir), codec: bsatn()});
}

/**
 * A keyed view over an index derived from the store, read through on every call.
 * Plain `Map`s satisfy it too, which is what tests pass.
 */
export interface Lookup<K, V> {
    get(key: K): V | undefined;
    readonly size: number;
}

/** Wraps an accessor from `store.derived` as a `Lookup`. */
export function liveLookup<K, V>(map: () => ReadonlyMap<K, V>): Lookup<K, V> {
    return {
        get: key => map().get(key),
        get size() {
            return map().size;
        },
    };
}
