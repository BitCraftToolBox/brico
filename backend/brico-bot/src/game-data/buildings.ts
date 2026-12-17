/** buildings.ts — building desc id → tier index, read from offline BSATN game data. */
import {GameTables, liveLookup, type Lookup, type StaticStore} from "./store.ts";

/** `CraftMeta.buildingDescId` → that building's tier (its highest function level; `0` if it has none). */
export type BuildingTierIndex = Lookup<number, number>;

/** Rejects if `building_desc` can't be loaded. */
export async function loadBuildingTierIndex(store: StaticStore): Promise<BuildingTierIndex> {
    await store.load(GameTables.building);
    return liveLookup(store.derived([GameTables.building], () =>
        new Map((store.peek(GameTables.building) ?? []).map(building => [building.id, Math.max(0, ...building.functions.map(func => func.level))]))));
}
