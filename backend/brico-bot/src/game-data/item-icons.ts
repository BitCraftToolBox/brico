/**
 * item-icons.ts — sprite, tier and rarity for every item/cargo (the whole catalog, not just recipe
 * outputs), read from offline `item_desc`/`cargo_desc` BSATN. Backs the `/icons/:shape/:id.webp` route.
 */
import type {CargoDesc, ItemDesc} from "@bctb/bindings/region/types";
import type {IconShape} from "@brico/crafts/icon-render";

import {GameTables, liveLookup, type Lookup, type StaticStore} from "./store.ts";

export interface ItemIconFacts {
    iconAssetName: string;
    tier: number;
    /** `ItemDesc`/`CargoDesc.rarity.tag`. */
    rarityTag: string;
}

/** `"<shape>:<id>"` — item and cargo ids are separate id spaces and can collide, so the shape is part of the key. */
export function itemIconKey(shape: IconShape, id: number): string {
    return `${shape}:${id}`;
}

/** `itemIconKey(shape, id)` → icon facts. */
export type ItemIconIndex = Lookup<string, ItemIconFacts>;

/** Rejects if the tables can't be loaded; afterwards the index follows the store. */
export async function loadItemIconIndex(store: StaticStore): Promise<ItemIconIndex> {
    await Promise.all([store.load(GameTables.item), store.load(GameTables.cargo)]);
    return liveLookup(store.derived([GameTables.item, GameTables.cargo], () =>
        buildItemIconIndex(store.peek(GameTables.item) ?? [], store.peek(GameTables.cargo) ?? [])));
}

function buildItemIconIndex(itemRows: readonly ItemDesc[], cargoRows: readonly CargoDesc[]): Map<string, ItemIconFacts> {

    const index = new Map<string, ItemIconFacts>();
    for (const item of itemRows) {
        index.set(itemIconKey("item", item.id), {iconAssetName: item.iconAssetName, tier: item.tier, rarityTag: item.rarity.tag});
    }
    for (const cargo of cargoRows) {
        index.set(itemIconKey("cargo", cargo.id), {iconAssetName: cargo.iconAssetName, tier: cargo.tier, rarityTag: cargo.rarity.tag});
    }
    return index;
}
