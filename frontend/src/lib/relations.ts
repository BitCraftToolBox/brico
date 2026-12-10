/**
 * Relations — Data layer for finding relationships between game objects.
 *
 * Each function finds a specific one-directional relationship between objects.
 * Functions return raw SpacetimeDB types — display logic lives elsewhere.
 *
 * Stack matching helpers handle the various container types:
 *   ItemStack, InputItemStack, ProbabilisticItemStack, ItemListPossibility, cargo IDs
 */

import {
    AbilityCustomDesc,
    AbilityUnlockDesc,
    AchievementDesc,
    BiomeDesc,
    BuildingDesc,
    CargoDesc,
    ClaimTechDesc,
    CollectibleDesc,
    CompletionCondition,
    ConstructionRecipeDesc,
    ContributionLootDesc,
    CraftingRecipeDesc,
    DeconstructionRecipeDesc,
    EnemyDesc,
    EnemyScalingDesc,
    EquipmentDesc,
    ExtractionRecipeDesc,
    FoodDesc,
    InputItemStack,
    ItemConversionRecipeDesc,
    ItemDesc,
    ItemListDesc,
    ItemListPossibility,
    ItemStack,
    ItemStackCompletionCondition,
    ItemType,
    LevelRequirement,
    PavingTileDesc,
    PillarShapingDesc,
    PlaceableDesc,
    PlaceableInteractionDesc,
    PlaceablePlacementDesc,
    PremiumItemDesc,
    ProbabilisticItemStack,
    ProspectingDesc,
    QuestChainDesc,
    QuestDropDesc,
    QuestRequirement,
    QuestReward,
    ResourceDesc,
    ResourceGrowthRecipeDesc,
    ResourcePlacementRecipeDesc,
    TerraformRecipeDesc,
    TravelerTaskDesc,
    TravelerTaskKnowledgeRequirementDesc,
    TravelerTradeOrderDesc
} from "@brico/bitcraft-bindings/types";
import {craftingRecipeDisplayName} from "@brico/crafts/names";
import {t} from "@lingui/core/macro";
import {createMemo} from "solid-js";
import {BitCraftTables} from "~/lib/bitcraft-data";
import {sourceRow} from "~/lib/data-translation";
import {compareText, trackUILocale} from "~/lib/i18n";
import {ITEM_LIST_SOURCE_OVERRIDES} from "~/lib/item-list-overrides";
import {fixFloat} from "~/lib/utils";

const AOC_ID: number = 12345; // Art of Cheating knowledge ID

type stringFieldOf<T> = Extract<keyof T, string> & { [K in keyof T]: T[K] extends string ? K : never }[keyof T];

function artOfCheatingThen<T extends { requiredKnowledges: number[] }>(field: stringFieldOf<T>) {
    return (a: T, b: T) => {
        const aoc_diff = a.requiredKnowledges.indexOf(AOC_ID) - b.requiredKnowledges.indexOf(AOC_ID);
        if (aoc_diff !== 0) return aoc_diff;
        // `field` holds translated display text, so collate it in the reader's language rather
        // than the runtime default — see `compareText`.
        return compareText(a[field] as string, b[field] as string);
    }
}

// ─── Stack Matchers ─────────────────────────────────────────────

function matchesStack(stack: ItemStack | InputItemStack, itemId: number, itemType: string): boolean {
    return stack.itemId === itemId && stack.itemType.tag === itemType;
}

function anyStackMatches(stacks: (ItemStack | InputItemStack)[], itemId: number, itemType: string): boolean {
    return stacks.some(s => matchesStack(s, itemId, itemType));
}

function anyProbStackMatches(stacks: ProbabilisticItemStack[], itemId: number, itemType: string): boolean {
    return stacks.some(s => {
        if (!s.itemStack) return false;
        if (matchesStack(s.itemStack, itemId, itemType)) return true;
        // Also check if the inner item resolves to an item list containing the target
        if (s.itemStack.itemType.tag === ItemType.Item.tag) {
            const item = BitCraftTables.ItemDesc.indexedBy("id")().get(s.itemStack.itemId);
            if (item?.itemListId) {
                const list = BitCraftTables.ItemListDesc.indexedBy("id")().get(item.itemListId);
                if (list) return anyPossibilityMatches(list.possibilities, itemId, itemType);
            }
        }
        return false;
    });
}

function anyPossibilityMatches(possibilities: ItemListPossibility[], itemId: number, itemType: string): boolean {
    return possibilities.some(p => p.items.some(s => matchesStack(s, itemId, itemType)));
}


// ─── Crafting Recipes ───────────────────────────────────────────

/** Crafting recipes that produce this item/cargo as output */
export function craftingRecipesProducing(itemId: number, itemType: string): CraftingRecipeDesc[] {
    const all = BitCraftTables.CraftingRecipeDesc.get();
    if (!all) return [];
    const items = BitCraftTables.ItemDesc.indexedByMulti("itemListId")();
    const lists = itemListsContaining(itemId, itemType).flatMap(ild => items.get(ild.id)).filter((item): item is NonNullable<typeof item> => item !== undefined);
    return all.filter(r => {
        return anyStackMatches(r.craftedItemStacks, itemId, itemType)
            || lists?.some((listItem => anyStackMatches(r.craftedItemStacks, listItem.id, ItemType.Item.tag)));
    }).sort(artOfCheatingThen<CraftingRecipeDesc>("name"));
}

/** Crafting recipes that consume this item/cargo as input */
export function craftingRecipesConsuming(itemId: number, itemType: string): CraftingRecipeDesc[] {
    const all = BitCraftTables.CraftingRecipeDesc.get();
    if (!all) return [];
    return all.filter(r => anyStackMatches(r.consumedItemStacks, itemId, itemType))
        .sort(artOfCheatingThen<CraftingRecipeDesc>("name"));
}

// ─── Extraction Recipes ─────────────────────────────────────────

export function resourceGrowthFrom(resourceId: number): ResourceGrowthRecipeDesc[] | undefined {
    return BitCraftTables.ResourceGrowthRecipeDesc.indexedByMulti("grownResourceId")().get(resourceId);
}

export function resourceGrowthInto(resourceId: number): ResourceGrowthRecipeDesc | undefined {
    return BitCraftTables.ResourceGrowthRecipeDesc.indexedBy("resourceId")().get(resourceId);
}

/** The extraction recipe for a given resource */
export function extractionRecipeForResource(resourceId: number): ExtractionRecipeDesc | undefined {
    return BitCraftTables.ExtractionRecipeDesc.indexedBy("resourceId")().get(resourceId);
}

/** Extraction recipes that drop this item/cargo */
export function extractionRecipesDropping(itemId: number, itemType: string): ExtractionRecipeDesc[] {
    const all = BitCraftTables.ExtractionRecipeDesc.get();
    if (!all) return [];
    // there's 5 legacy recipes of cargo extraction - instead of futzing with sorting and locks, just exclude them
    return all.filter(r => r.resourceId !== 0 && anyProbStackMatches(r.extractedItemStacks, itemId, itemType))
        .sort(artOfCheatingThen<ExtractionRecipeDesc>("verbPhrase"));
}

/** Extraction recipes that consume this item/cargo (bait, etc.) */
export function extractionRecipesConsuming(itemId: number, itemType: string): ExtractionRecipeDesc[] {
    const all = BitCraftTables.ExtractionRecipeDesc.get();
    if (!all) return [];
    return all.filter(r => {
        return anyStackMatches(r.consumedItemStacks, itemId, itemType);
    });
}

// Terraforming recipes

export function terraformRecipesDropping(itemId: number, itemType: string): TerraformRecipeDesc[] {
    const all = BitCraftTables.TerraformRecipeDesc.get();
    if (!all) return [];
    return all.filter(r => {
        if (!r.outputItemStacks) return false;
        return anyProbStackMatches(r.outputItemStacks, itemId, itemType);
    })
}

// ─── Food Byproducts ──────────────────────────────────────────────

/** Food items that yield this item/cargo as a byproduct when eaten (via outputItemStacks) */
export function foodDescsYielding(itemId: number, itemType: string): FoodDesc[] {
    const all = BitCraftTables.FoodDesc.get();
    if (!all) return [];
    return all.filter(f => f.outputItemStacks?.length && anyStackMatches(f.outputItemStacks, itemId, itemType));
}

// ─── Construction Recipes ───────────────────────────────────────

/** The construction recipe for a given building */
export function constructionRecipeForBuilding(buildingId: number): ConstructionRecipeDesc | undefined {
    return BitCraftTables.ConstructionRecipeDesc.indexedBy("buildingDescriptionId")().get(buildingId);
}

/** Construction recipes that consume this item/cargo */
export function constructionRecipesConsuming(itemId: number, itemType: string): ConstructionRecipeDesc[] {
    const all = BitCraftTables.ConstructionRecipeDesc.get();
    if (!all) return [];
    return all.filter(r =>
        anyStackMatches(r.consumedItemStacks, itemId, itemType) ||
        anyStackMatches(r.consumedCargoStacks, itemId, itemType)
    ).sort(artOfCheatingThen<ConstructionRecipeDesc>("name"));
}

/** Paving tiles that consume this item/cargo */
export function pavingTilesConsuming(itemId: number, itemType: string): PavingTileDesc[] {
    const all = BitCraftTables.PavingTileDesc.get();
    if (!all) return [];
    return all.filter(r =>
        anyStackMatches(r.consumedItemStacks, itemId, itemType) ||
        (itemType === ItemType.Cargo.tag && r.inputCargoId === itemId)
    ).sort(artOfCheatingThen<PavingTileDesc>("name"));
}

/** Pillar shaping recipes that consume this item/cargo */
export function pillarShapingRecipesConsuming(itemId: number, itemType: string): PillarShapingDesc[] {
    const all = BitCraftTables.PillarShapingDesc.get();
    if (!all) return [];
    return all.filter(r =>
        anyStackMatches(r.consumedItemStacks, itemId, itemType) ||
        (itemType === ItemType.Cargo.tag && r.inputCargoId === itemId)
    ).sort(artOfCheatingThen<PillarShapingDesc>("name"));
}

// ─── Deconstruction Recipes ─────────────────────────────────────

/** The deconstruction recipe for a given building */
export function deconstructionRecipeForBuilding(buildingId: number): DeconstructionRecipeDesc | undefined {
    return BitCraftTables.DeconstructionRecipeDesc.indexedBy("consumedBuilding")().get(buildingId);
}

/** Deconstruction recipes that produce this item/cargo as output */
export function deconstructionRecipesProducing(itemId: number, itemType: string): DeconstructionRecipeDesc[] {
    const all = BitCraftTables.DeconstructionRecipeDesc.get();
    if (!all) return [];
    return all.filter(r => anyStackMatches(r.outputItemStacks, itemId, itemType));
}

// ─── Conversion Recipes ─────────────────────────────────────────

/** Conversion recipes that consume this item/cargo */
export function conversionRecipesConsuming(itemId: number, itemType: string): ItemConversionRecipeDesc[] {
    const all = BitCraftTables.ItemConversionRecipeDesc.get();
    if (!all) return [];
    return all.filter(r => {
        return anyStackMatches(r.inputItems, itemId, itemType)
            && (!r.outputItem || !matchesStack(r.outputItem, itemId, itemType));
    });
}

/** Conversion recipes that produce this item/cargo */
export function conversionRecipesProducing(itemId: number, itemType: string): ItemConversionRecipeDesc[] {
    const all = BitCraftTables.ItemConversionRecipeDesc.get();
    if (!all) return [];
    return all.filter(r => {
        return r.outputItem && matchesStack(r.outputItem, itemId, itemType)
            && !anyStackMatches(r.inputItems, itemId, itemType);
    });
}

// ─── Traveler Tasks ─────────────────────────────────────────────

function compareTasks(a: TravelerTaskDesc, b: TravelerTaskDesc) {
    const s = a.levelRequirement.skillId - b.levelRequirement.skillId;
    if (s !== 0) return s;
    const m = a.levelRequirement.minLevel - b.levelRequirement.minLevel;
    if (m !== 0) return m;
    return a.requiredItems[0].itemId - b.requiredItems[0].itemId;
}

/** Traveler tasks that require this item/cargo */
export function travelerTasksRequiring(itemId: number, itemType: string): TravelerTaskDesc[] {
    const all = BitCraftTables.TravelerTaskDesc.get();
    if (!all) return [];
    return all.filter(t => anyStackMatches(t.requiredItems, itemId, itemType)).sort(compareTasks);
}

/** Traveler tasks that reward this item/cargo */
export function travelerTasksRewarding(itemId: number, itemType: string): TravelerTaskDesc[] {
    const all = BitCraftTables.TravelerTaskDesc.get();
    if (!all) return [];
    return all.filter(t => anyStackMatches(t.rewardedItems, itemId, itemType)).sort(compareTasks);
}

// ─── Traveler Trades ────────────────────────────────────────────

/** Traveler trades that require this item/cargo */
export function travelerTradesRequiring(itemId: number, itemType: string): TravelerTradeOrderDesc[] {
    const all = BitCraftTables.TravelerTradeOrderDesc.get();
    if (!all) return [];
    return all.filter(t => {
        return anyStackMatches(t.requiredItems, itemId, itemType);
        // BitCraft doesn't actually use requiredCargoId at the moment
        // return itemType === ItemType.Cargo.tag && anyCargoIdMatches(t.requiredCargoId, itemId);
    }).sort((a, b) => a.traveler.tag.localeCompare(b.traveler.tag));
}

/** Traveler trades that offer this item/cargo */
export function travelerTradesOffering(itemId: number, itemType: string): TravelerTradeOrderDesc[] {
    const all = BitCraftTables.TravelerTradeOrderDesc.get();
    if (!all) return [];
    return all.filter(t => {
        return anyStackMatches(t.offerItems, itemId, itemType);
        // as above
        // return itemType === ItemType.Cargo.tag && anyCargoIdMatches(t.offerCargoId, itemId);
    }).sort((a, b) => a.traveler.tag.localeCompare(b.traveler.tag));
}

// ─── Item Lists ─────────────────────────────────────────────────

/** Item lists that contain this item/cargo as a possibility */
export function itemListsContaining(itemId: number, itemType: string): ItemListDesc[] {
    const all = BitCraftTables.ItemListDesc.get();
    if (!all) return [];
    return all.filter(l => anyPossibilityMatches(l.possibilities, itemId, itemType));
}

export type ItemListSource =
    | { type: "Item"; item: ItemDesc }
    | { type: "Enemy"; loot: ContributionLootDesc; enemy?: EnemyDesc };

/**
 * Every item (ItemDesc.itemListId) and enemy contribution threshold that yields this list, narrowed
 * by ITEM_LIST_SOURCE_OVERRIDES; empty if none. An enemy may appear several times, once per threshold.
 */
export function getItemListSources(il: ItemListDesc | undefined): ItemListSource[] {
    if (!il) return [];
    const items = BitCraftTables.ItemDesc.indexedByMulti("itemListId")().get(il.id) ?? [];
    const loots = BitCraftTables.ContributionLootDesc.indexedByMulti("itemListId")().get(il.id) ?? [];
    const enemyIndex = BitCraftTables.EnemyDesc.indexedBy("enemyType");
    const itemSources = items.map((item): ItemListSource => ({type: "Item", item}));
    const enemySources = loots.map((loot): ItemListSource => ({type: "Enemy", loot, enemy: enemyIndex().get(loot.enemyTypeId)}));

    const override = ITEM_LIST_SOURCE_OVERRIDES.get(il.id);
    if (override === "Enemy") return enemySources;
    if (override !== undefined) {
        const chosen = itemSources.filter(s => s.type === "Item" && s.item.id === override);
        if (chosen.length) return chosen;
    }
    return [...itemSources, ...enemySources];
}

export type ItemListOwner =
    | { type: "Item"; item: ItemDesc }
    | { type: "Enemy"; enemy: EnemyDesc };

/**
 * The single object that owns a list: its only source, or the shared enemy when every source is a
 * contribution threshold of that same enemy. Undefined when ownership is ambiguous or unresolved.
 */
export function getItemListOwner(sources: ItemListSource[]): ItemListOwner | undefined {
    const first = sources[0];
    if (!first) return undefined;
    if (first.type === "Item") return sources.length === 1 ? first : undefined;
    const enemy = first.enemy;
    if (!enemy) return undefined;
    const sameEnemy = sources.every(s => s.type === "Enemy" && s.enemy?.enemyType === enemy.enemyType);
    return sameEnemy ? {type: "Enemy", enemy} : undefined;
}

export function contributionLootFromEnemy(enemy: EnemyDesc | undefined): [ContributionLootDesc, ItemListDesc][] {
    if (!enemy) return [];
    const lootDescs = BitCraftTables.ContributionLootDesc.get();
    if (!lootDescs) return [];
    const matchedLoot = lootDescs.filter(cl => cl.enemyTypeId === enemy.enemyType);
    if (!matchedLoot) return [];
    const itemListIndex = BitCraftTables.ItemListDesc.indexedBy("id")();
    return matchedLoot.map(cl => [cl, itemListIndex.get(cl.itemListId)])
        .filter((p): p is [ContributionLootDesc, ItemListDesc] => !!p[1])
        .sort((a, b) => b[0].minimumContribution - a[0].minimumContribution);
}

export function scalingDescsFromEnemy(enemy: EnemyDesc | undefined): EnemyScalingDesc[] {
    if (!enemy) return [];
    const scalingDescs = BitCraftTables.EnemyScalingDesc.indexedByMulti("enemyTypeId");
    return scalingDescs()?.get(enemy.enemyType) ?? [];
}

// ─── Resource Depletion ─────────────────────────────────────────

/** Resources whose onDestroyYield contains this item/cargo */
export function resourcesYielding(itemId: number, itemType: string): ResourceDesc[] {
    const all = BitCraftTables.ResourceDesc.get();
    if (!all) return [];
    return all.filter(r => r.onDestroyYield.length > 0 && anyStackMatches(r.onDestroyYield, itemId, itemType));
}

export function resourcesYieldingResource(res: number): ResourceDesc[] {
    const all = BitCraftTables.ResourceDesc.get();
    if (!all) return [];
    return all.filter(r => r.onDestroyYieldResourceId === res);
}

/** Resources whose onDestroyBuildingOutcomes can spawn this building */
export function resourcesSpawningBuilding(buildingId: number): ResourceDesc[] {
    const all = BitCraftTables.ResourceDesc.get();
    if (!all) return [];
    return all.filter(r => r.onDestroyBuildingOutcomes?.some(o => o.buildingId === buildingId));
}

// ─── Cross-Table Relationships ──────────────────────────────────

export function claimResearchRequiring(itemId: number, itemType: string): ClaimTechDesc[] {
    const all = BitCraftTables.ClaimTechDesc.get();
    if (!all) return [];
    return all.filter(t => anyStackMatches(t.input, itemId, itemType));
}

/** via enemyParamsId -> EnemyAiParamsDesc -> EnemyDesc */
function enemiesFromParams(params: number[]): EnemyDesc[] {
    const paramIdx = BitCraftTables.EnemyAiParamsDesc.indexedBy("id")();
    const enemyIdx = BitCraftTables.EnemyDesc.indexedBy("enemyType")();
    const tagToOrdinal = BitCraftTables.EnemyAiParamsDesc.tagToOrdinal("enemyType");
    return params
        .map(id => {
            const p = paramIdx.get(id);
            if (!p) return undefined;
            const ordinal = tagToOrdinal.get(p.enemyType.tag);
            if (ordinal === undefined) return undefined;
            return enemyIdx.get(ordinal);
        })
        .filter((e): e is EnemyDesc => !!e);
}

/** Enemies associated with a resource */
export function enemiesForResource(resource: ResourceDesc): EnemyDesc[] {
    if (!resource.enemyParamsId?.length) return [];
    return enemiesFromParams(resource.enemyParamsId);
}

/** Enemies associated with a placeable */
export function enemiesForPlaceable(placeable: PlaceableDesc): EnemyDesc[] {
    if (!placeable.enemyParamsId?.length) return [];
    return enemiesFromParams(placeable.enemyParamsId);
}

/** EnemyAiParamsDesc ids that spawn the given enemy */
function paramIdsForEnemy(enemyType: number): Set<number> {
    const all = BitCraftTables.EnemyAiParamsDesc.get();
    const tagToOrdinal = BitCraftTables.EnemyAiParamsDesc.tagToOrdinal("enemyType");
    const ids = new Set<number>();
    for (const p of all ?? []) {
        if (tagToOrdinal.get(p.enemyType.tag) === enemyType) ids.add(p.id);
    }
    return ids;
}

/** Resources that spawn this enemy */
export function resourcesSpawningEnemy(enemyType: number): ResourceDesc[] {
    const all = BitCraftTables.ResourceDesc.get();
    if (!all) return [];
    const ids = paramIdsForEnemy(enemyType);
    if (!ids.size) return [];
    return all.filter(r => r.enemyParamsId?.some(id => ids.has(id)));
}

/** Placeables that spawn this enemy */
export function placeablesSpawningEnemy(enemyType: number): PlaceableDesc[] {
    const all = BitCraftTables.PlaceableDesc.get();
    if (!all) return [];
    const ids = paramIdsForEnemy(enemyType);
    if (!ids.size) return [];
    return all.filter(p => p.enemyParamsId?.some(id => ids.has(id)));
}

/** Biomes a resource spawns in, ordered by biome type. */
export function biomesForResource(resourceId: number): BiomeDesc[] {
    const rows = BitCraftTables.CompendiumResourceBiomes.indexedByMulti("resourceId")().get(resourceId);
    if (!rows) return [];
    const biomes = BitCraftTables.BiomeDesc.indexedBy("biomeType", true)();
    return [...new Set(rows.map(r => r.biome))]
        .sort((a, b) => a - b)
        .flatMap(id => biomes.get(id) ?? []);
}

/** Resources that spawn in a given biome. */
export function resourcesInBiome(biomeType: number): ResourceDesc[] {
    const rows = BitCraftTables.CompendiumResourceBiomes.indexedByMulti("biome", true)().get(biomeType);
    if (!rows) return [];
    const resources = BitCraftTables.ResourceDesc.indexedBy("id")();
    return [...new Set(rows.map(r => r.resourceId))].flatMap(id => resources.get(id) ?? []);
}

/** A resource that spawns inside a building's interior, with how many spawn points can produce it. */
export type InteriorResourceSpawn = { building: BuildingDesc; resource: ResourceDesc; spawnPoints: number };

/**
 * Building → network → instances → spawns → resource clump (direct, or via a random group's clumps) → resources.
 * Optionally restricted to one building and/or resource; one entry per building/resource pair.
 */
function interiorResourceSpawns(buildingId?: number, resourceId?: number): InteriorResourceSpawn[] {
    const networks = BitCraftTables.InteriorNetworkDesc.get();
    if (!networks) return [];
    const spawnsByInstance = BitCraftTables.InteriorSpawnDesc.indexedByMulti("interiorInstanceId")();
    const clumps = BitCraftTables.ResourceClumpDesc.indexedBy("id")();
    const groups = BitCraftTables.InteriorSpawnRandomGroupDesc.indexedBy("id")();
    const buildings = BitCraftTables.BuildingDesc.indexedBy("id")();
    const resources = BitCraftTables.ResourceDesc.indexedBy("id")();

    const result: InteriorResourceSpawn[] = [];
    for (const network of networks) {
        if (buildingId !== undefined && network.buildingId !== buildingId) continue;
        const building = buildings.get(network.buildingId);
        if (!building) continue;
        const counts = new Map<number, number>();
        for (const instanceId of network.childInteriorInstances) {
            for (const spawn of spawnsByInstance.get(instanceId) ?? []) {
                const clumpIds = spawn.resourceClumpId > 0
                    ? [spawn.resourceClumpId]
                    : groups.get(spawn.interiorSpawnRandomGroupId)?.resourceClumpIds ?? [];
                const ids = new Set(clumpIds.flatMap(c => clumps.get(c)?.resourceId ?? []));
                for (const id of ids) counts.set(id, (counts.get(id) ?? 0) + 1);
            }
        }
        for (const [id, spawnPoints] of counts) {
            const resource = resources.get(id);
            if (resource && (resourceId === undefined || id === resourceId)) result.push({building, resource, spawnPoints});
        }
    }
    return result;
}

/** Resources that spawn inside this building's interior (empty if it isn't an interior portal). */
export function interiorResourcesForBuilding(buildingId: number): InteriorResourceSpawn[] {
    return interiorResourceSpawns(buildingId).sort((a, b) => compareText(a.resource.name, b.resource.name));
}

/** Buildings whose interior spawns this resource. */
export function interiorBuildingsForResource(resourceId: number): InteriorResourceSpawn[] {
    return interiorResourceSpawns(undefined, resourceId).sort((a, b) => compareText(a.building.name, b.building.name));
}

/** Prospecting entries for a given biome */
export function prospectingForBiome(biomeType: number): ProspectingDesc[] {
    const all = BitCraftTables.ProspectingDesc.get();
    if (!all) return [];
    return all.filter(p => p.biomeRequirements?.includes(biomeType));
}

export type ProspectingSpawn =
    | { type: "resource"; resources: ResourceDesc[] }
    | { type: "enemy"; enemy: EnemyDesc | undefined };

/** Resolves what a prospecting entry actually spawns — a set of resources, or an enemy. */
export function prospectingSpawn(p: ProspectingDesc): ProspectingSpawn | undefined {
    if (p.resourceClumpId > 0) {
        const clumps = BitCraftTables.ResourceClumpDesc.indexedBy("id")();
        const resources = BitCraftTables.ResourceDesc.indexedBy("id")();
        const matched = clumps.get(p.resourceClumpId)?.resourceId
            ?.map(rid => resources.get(rid))
            .filter((v): v is ResourceDesc => !!v) ?? [];
        return {type: "resource", resources: matched};
    }
    if (p.enemyAiDescId > 0) {
        const enemyParams = BitCraftTables.EnemyAiParamsDesc.indexedBy("id")().get(p.enemyAiDescId);
        if (!enemyParams) return {type: "enemy", enemy: undefined};
        const tagOrdinal = BitCraftTables.EnemyAiParamsDesc.tagToOrdinal("enemyType");
        const ordinal = tagOrdinal.get(enemyParams.enemyType.tag);
        const enemy = ordinal !== undefined ? BitCraftTables.EnemyDesc.indexedBy("enemyType")().get(ordinal) : undefined;
        return {type: "enemy", enemy};
    }
    return undefined;
}

// ─── Achievement Requirements ────────────────────────────────────

export type AchievementRequirement =
    | { type: "achievement"; achievement: AchievementDesc }
    | { type: "skill"; skillId: number; skillLevel: number }
    | { type: "resource"; resource: ResourceDesc }
    | { type: "cargo"; cargo: CargoDesc }
    | { type: "item"; item: ItemDesc }
    | { type: "crafting"; recipe: CraftingRecipeDesc }
    | { type: "chunks"; chunksDiscovered: number; pctChunksDiscovered: number };

/** Resolve every requirement an achievement has — prerequisite achievements, skill level, discoveries, and exploration. */
export function achievementRequirements(a: AchievementDesc): AchievementRequirement[] {
    const reqs: AchievementRequirement[] = [];

    const achievementIdx = BitCraftTables.AchievementDesc.indexedBy("id")();
    for (const id of a.requisites ?? []) {
        const achievement = achievementIdx.get(id);
        if (achievement) reqs.push({type: "achievement", achievement});
    }

    if (a.skillId) {
        reqs.push({type: "skill", skillId: a.skillId, skillLevel: a.skillLevel});
    }

    const resourceIdx = BitCraftTables.ResourceDesc.indexedBy("id")();
    for (const id of a.resourceDisc ?? []) {
        const resource = resourceIdx.get(id);
        if (resource) reqs.push({type: "resource", resource});
    }

    const cargoIdx = BitCraftTables.CargoDesc.indexedBy("id")();
    for (const id of a.cargoDisc ?? []) {
        const cargo = cargoIdx.get(id);
        if (cargo) reqs.push({type: "cargo", cargo});
    }

    const itemIdx = BitCraftTables.ItemDesc.indexedBy("id")();
    for (const id of a.itemDisc ?? []) {
        const item = itemIdx.get(id);
        if (item) reqs.push({type: "item", item});
    }

    const recipeIdx = BitCraftTables.CraftingRecipeDesc.indexedBy("id")();
    for (const id of a.craftingDisc ?? []) {
        const recipe = recipeIdx.get(id);
        if (recipe) reqs.push({type: "crafting", recipe});
    }

    if (a.chunksDiscovered || a.pctChunksDiscovered) {
        reqs.push({type: "chunks", chunksDiscovered: a.chunksDiscovered, pctChunksDiscovered: a.pctChunksDiscovered});
    }

    return reqs;
}

/** Resolve collectible rewards by their IDs */
export function collectibleRewards(collectibleIds: number[]): CollectibleDesc[] {
    if (!collectibleIds?.length) return [];
    const idx = BitCraftTables.CollectibleDesc.indexedBy("id")();
    return collectibleIds.map(id => idx.get(id)).filter((v): v is CollectibleDesc => !!v);
}

/** Achievements that reward this collectible */
export function achievementsRewarding(collectibleId: number): AchievementDesc[] {
    const all = BitCraftTables.AchievementDesc.get();
    if (!all) return [];
    return all.filter(a => a.collectibleRewards?.includes(collectibleId));
}

/** Premium items that include this collectible */
export function premiumItemsIncluding(collectibleId: number): PremiumItemDesc[] {
    const all = BitCraftTables.PremiumItemDesc.get();
    if (!all) return [];
    return all.filter(p => p.collectibleIds.includes(collectibleId));
}

// ─── Knowledge Usage ─────────────────────────────────────────────

export type KnowledgeUsage =
    | { type: "abilityUnlock", abilityUnlock: AbilityUnlockDesc}
    | { type: "collectible"; collectible: CollectibleDesc }
    | { type: "constructionRecipe"; constructionRecipe: ConstructionRecipeDesc }
    | { type: "craftingRecipe"; craftingRecipe: CraftingRecipeDesc }
    | { type: "equipment"; equipment: EquipmentDesc }
    | { type: "extractionRecipe"; extractionRecipe: ExtractionRecipeDesc }
    | { type: "pavingTile"; pavingTile: PavingTileDesc }
    | { type: "pillarShaping"; pillarShaping: PillarShapingDesc }
    | { type: "placeableInteraction"; placeableInteraction: PlaceableInteractionDesc }
    | { type: "placeablePlacement"; placeablePlacement: PlaceablePlacementDesc }
    | { type: "resourcePlacementRecipe"; resourcePlacementRecipe: ResourcePlacementRecipeDesc }
    | { type: "travelerTrade"; travelerTrade: TravelerTradeOrderDesc }
    | { type: "travelerTaskKnowledgeRequirement"; travelerTaskKnowledgeRequirement: TravelerTaskKnowledgeRequirementDesc };

function requiresOrBlocksKnowledge(o: { requiredKnowledges?: number[]; blockingKnowledges?: number[] }, knowledgeId: number): boolean {
    return !!o.requiredKnowledges?.includes(knowledgeId) || !!o.blockingKnowledges?.includes(knowledgeId);
}

/** Every object across the database that requires or is blocked by this knowledge (types with `discoveryTriggers` also match as discovered by it) */
export function knowledgeUsedBy(knowledgeId: number): KnowledgeUsage[] {
    const usages: KnowledgeUsage[] = [];

    for (const abilityUnlock of BitCraftTables.AbilityUnlockDesc.get() ?? []) {
        if (requiresOrBlocksKnowledge(abilityUnlock, knowledgeId)) usages.push({type: "abilityUnlock", abilityUnlock});
    }
    for (const collectible of BitCraftTables.CollectibleDesc.get() ?? []) {
        if (collectible.requiredKnowledgesToUse.includes(knowledgeId) || collectible.requiredKnowledgesToConvert.includes(knowledgeId)) usages.push({type: "collectible", collectible});
    }
    for (const constructionRecipe of BitCraftTables.ConstructionRecipeDesc.get() ?? []) {
        if (requiresOrBlocksKnowledge(constructionRecipe, knowledgeId) || constructionRecipe.discoveryTriggers.includes(knowledgeId)) usages.push({type: "constructionRecipe", constructionRecipe});
    }
    for (const craftingRecipe of BitCraftTables.CraftingRecipeDesc.get() ?? []) {
        if (requiresOrBlocksKnowledge(craftingRecipe, knowledgeId) || craftingRecipe.discoveryTriggers.includes(knowledgeId)) usages.push({type: "craftingRecipe", craftingRecipe});
    }
    for (const equipment of BitCraftTables.EquipmentDesc.get() ?? []) {
        if (requiresOrBlocksKnowledge(equipment, knowledgeId)) usages.push({type: "equipment", equipment});
    }
    for (const extractionRecipe of BitCraftTables.ExtractionRecipeDesc.get() ?? []) {
        if (requiresOrBlocksKnowledge(extractionRecipe, knowledgeId) || extractionRecipe.discoveryTriggers.includes(knowledgeId)) usages.push({type: "extractionRecipe", extractionRecipe});
    }
    for (const pavingTile of BitCraftTables.PavingTileDesc.get() ?? []) {
        if (requiresOrBlocksKnowledge(pavingTile, knowledgeId) || pavingTile.discoveryTriggers.includes(knowledgeId)) usages.push({type: "pavingTile", pavingTile});
    }
    for (const pillarShaping of BitCraftTables.PillarShapingDesc.get() ?? []) {
        if (requiresOrBlocksKnowledge(pillarShaping, knowledgeId) || pillarShaping.discoveryTriggers.includes(knowledgeId)) usages.push({type: "pillarShaping", pillarShaping});
    }
    for (const placeableInteraction of BitCraftTables.PlaceableInteractionDesc.get() ?? []) {
        if (requiresOrBlocksKnowledge(placeableInteraction, knowledgeId)) usages.push({type: "placeableInteraction", placeableInteraction});
    }
    for (const placeablePlacement of BitCraftTables.PlaceablePlacementDesc.get() ?? []) {
        if (requiresOrBlocksKnowledge(placeablePlacement, knowledgeId)) usages.push({type: "placeablePlacement", placeablePlacement});
    }
    for (const resourcePlacementRecipe of BitCraftTables.ResourcePlacementRecipeDesc.get() ?? []) {
        if (requiresOrBlocksKnowledge(resourcePlacementRecipe, knowledgeId) || resourcePlacementRecipe.discoveryTriggers.includes(knowledgeId)) usages.push({type: "resourcePlacementRecipe", resourcePlacementRecipe});
    }
    for (const travelerTrade of BitCraftTables.TravelerTradeOrderDesc.get() ?? []) {
        if (requiresOrBlocksKnowledge(travelerTrade, knowledgeId)) usages.push({type: "travelerTrade", travelerTrade});
    }
    for (const travelerTaskKnowledgeRequirement of BitCraftTables.TravelerTaskKnowledgeRequirementDesc.get() ?? []) {
        if (requiresOrBlocksKnowledge(travelerTaskKnowledgeRequirement, knowledgeId)) usages.push({type: "travelerTaskKnowledgeRequirement", travelerTaskKnowledgeRequirement});
    }

    return usages;
}

// ─── Display Name Helpers ───────────────────────────────────────

/** Resolve a crafting recipe's display name, substituting item names into the template (shared logic: `craftingRecipeDisplayName`). */
export function getCraftingRecipeName(recipe: CraftingRecipeDesc): string {
    const itemData = BitCraftTables.ItemDesc.indexedBy("id")();
    const cargoData = BitCraftTables.CargoDesc.indexedBy("id")();
    const mainOutput = recipe.craftedItemStacks.at(0);
    const mainInput = recipe.consumedItemStacks.at(0);
    const outputItem = mainOutput
        ? (mainOutput.itemType.tag === ItemType.Item.tag ? itemData.get(mainOutput.itemId) : cargoData.get(mainOutput.itemId))
        : undefined;
    const inputItem = mainInput
        ? (mainInput.itemType.tag === ItemType.Item.tag
            ? itemData.get(mainInput.itemId) : cargoData.get(mainInput.itemId))
        : undefined;
    return craftingRecipeDisplayName(recipe.name, outputItem?.name, inputItem?.name, recipe.buildingRequirement?.buildingType ?? null);
}

/**
 * Display name for an extraction recipe.
 *
 * `trackUILocale()` here and in the helpers below: the bare `t` macro from `@lingui/core/macro`
 * compiles to a read of the module-global i18n instance, which no computation is subscribed to.
 * Without it these composed names would keep the previous wording after a UI locale change until
 * something else happened to invalidate the caller. `<Trans>` and `useLingui()` don't need this.
 */
export function getExtractionRecipeName(recipe: ExtractionRecipeDesc): string {
    trackUILocale();
    const resource = recipe.resourceId
        ? BitCraftTables.ResourceDesc.indexedBy("id")().get(recipe.resourceId)
        : undefined;
    const cargo = recipe.cargoId
        ? BitCraftTables.CargoDesc.indexedBy("id")().get(recipe.cargoId)
        : undefined;
    // Both halves are game strings (verbPhrase and the target's name are translated by the data
    // layer), but the *word order* between them is app-authored, so it goes through Lingui.
    const verbPhrase = recipe.verbPhrase;
    const targetName = resource?.name ?? cargo?.name ?? t`Unknown`;
    return t`${verbPhrase} ${targetName}`;
}

/** Display name for a construction recipe */
export function getConstructionRecipeName(recipe: ConstructionRecipeDesc): string {
    if (recipe.name) return recipe.name;
    trackUILocale();
    // wild RHS but it doesn't ever occur
    const buildingName = BitCraftTables.BuildingDesc.indexedBy("id")().get(recipe.buildingDescriptionId)?.name
        ?? `#${recipe.buildingDescriptionId}`;
    return t`Construct ${buildingName}`;
}

/** Display name for a deconstruction recipe */
export function getDeconstructionRecipeName(recipe: DeconstructionRecipeDesc): string {
    trackUILocale();
    const building = BitCraftTables.BuildingDesc.indexedBy("id")().get(recipe.consumedBuilding);
    const buildingName = building?.name ?? t`Unknown`;
    return t`Deconstruct ${buildingName}`;
}

/** Display name for a conversion recipe */
export function getConversionRecipeName(recipe: ItemConversionRecipeDesc): string {
    return recipe.name;
}

/** Display name for a traveler task */
export function getTravelerTaskName(task: TravelerTaskDesc): string {
    trackUILocale();
    const skill = BitCraftTables.SkillDesc.indexedBy("id")().get(task.levelRequirement.skillId);
    const firstItem = task.requiredItems.find(s => !isHexCoin(s)) ?? task.rewardedItems.find(s => !isHexCoin(s));
    const itemName = getItemStackName(firstItem);
    // Two separate messages rather than one with an optional prefix: a translator needs to be able
    // to reorder skill/item freely, and "<Skill> Task: <Item>" has no sensible empty-skill form.
    const skillName = skill?.name;
    return skillName ? t`${skillName} Task: ${itemName}` : t`Task: ${itemName}`;
}

/**
 * Resolve the NPC name for a traveler tag string.
 *
 * Pass `{source: true}` for the canonical English name — needed wherever the name is a column
 * *value* rather than display text, since those end up in shareable filter URLs. See the note at
 * the top of `table-utils/column-builders.tsx`.
 */
export function getTravelerNpcName(travelerTag: string, opts?: {source?: boolean}): string {
    const tagOrdinal = BitCraftTables.TravelerTradeOrderDesc.tagToOrdinal("traveler");
    const npcOrdinal = tagOrdinal.get(travelerTag);
    if (npcOrdinal !== undefined) {
        const npc = BitCraftTables.NpcDesc.indexedBy("npcType")().get(npcOrdinal);
        return (opts?.source ? sourceRow(npc) : npc)?.name ?? travelerTag;
    }
    return travelerTag;
}

export const HEX_COIN_ID = 1;
export const isHexCoin = (s: ItemStack) => s.itemType.tag === ItemType.Item.tag && s.itemId === HEX_COIN_ID;

/** Display name for a traveler trade */
export function getTravelerTradeName(trade: TravelerTradeOrderDesc): string {
    trackUILocale();
    const npcName = getTravelerNpcName(trade.traveler.tag);

    const hasHexInRequired = trade.requiredItems.some(isHexCoin);
    const hasHexInOffer = trade.offerItems.some(isHexCoin);

    // App-authored sentences wrapping game-string values. Using `t` with *named* interpolation
    // (the placeholder takes the local variable's name) rather than concatenation is what lets a
    // translator reorder the parts per language — while each value is itself already translated by
    // the data layer. This is the standard pattern for composing an app string around game text.
    if (hasHexInRequired) {
        // Paying with hex coins → buying something
        const itemName = getItemStackName(trade.offerItems[0]);
        return t`Buy ${itemName} from ${npcName}`;
    }
    if (hasHexInOffer) {
        // Receiving hex coins → selling something
        const itemName = getItemStackName(trade.requiredItems[0]);
        return t`Sell ${itemName} to ${npcName}`;
    }
    // Generic item-for-item trade
    const reqName = getItemStackName(trade.requiredItems[0]);
    const offerName = getItemStackName(trade.offerItems[0]);
    return t`Trade ${reqName} for ${offerName} to ${npcName}`;
}

/** Display name for an item list */
export function getItemListName(list: ItemListDesc): string {
    return list.name;
}

/** Display name for a paving tile */
export function getPavingTileName(tile: PavingTileDesc): string {
    return tile.name;
}

/** Display name for a pillar shaping recipe */
export function getPillarShapingName(recipe: PillarShapingDesc): string {
    return recipe.name;
}

export function getItemStackName(stack: ItemStack | undefined): string {
    trackUILocale();
    if (!stack) return t`Unknown`;
    if (stack.itemType.tag === ItemType.Item.tag) {
        const itemIndex = BitCraftTables.ItemDesc.indexedBy("id")();
        return itemIndex.get(stack.itemId)?.name ?? "Item #" + stack.itemId;
    }
    if (stack.itemType.tag === ItemType.Cargo.tag) {
        const cargoIndex = BitCraftTables.CargoDesc.indexedBy("id")();
        return cargoIndex.get(stack.itemId)?.name ?? "Cargo #" + stack.itemId;
    }
    return t`Unknown`;
}

/** Union of all quest requirement/reward/condition entry types. */
export type QuestEntry = QuestRequirement | QuestReward | CompletionCondition;

/** Plain-text name for a single quest requirement, reward, or condition entry. */
export function reqOrRewardName(r: QuestEntry): string {
    switch (r.tag) {
        case "QuestChain":
            return BitCraftTables.QuestChainDesc.indexedBy("id")().get(r.value as number)?.name ?? `Quest #${r.value}`;
        case "Achievement":
            return BitCraftTables.AchievementDesc.indexedBy("id")().get(r.value as number)?.name ?? `Achievement #${r.value}`;
        case "Collectible":
            return BitCraftTables.CollectibleDesc.indexedBy("id")().get(r.value as number)?.name ?? `Collectible #${r.value}`;
        case "Level": {
            const lr = r.value as LevelRequirement;
            return `${BitCraftTables.SkillDesc.indexedBy("id")().get(lr.skillId)?.name ?? "Skill"} Lv. ${lr.level}`;
        }
        case "Experience": {
            const e = r.value as { skillId: number; quantity: number };
            return `${BitCraftTables.SkillDesc.indexedBy("id")().get(e.skillId)?.name ?? "Skill"}: ${fixFloat(e.quantity)}`;
        }
        case "ItemStack": {
            // CompletionCondition.ItemStack wraps ItemStackCompletionCondition; QuestRequirement/QuestReward wraps ItemStack directly
            const raw = r.value;
            const stack: ItemStack = "itemStack" in raw ? (raw as ItemStackCompletionCondition).itemStack : raw as ItemStack;
            return getItemStackName(stack);
        }
        case "EquippedItem": {
            const id = r.value as number;
            return BitCraftTables.ItemDesc.indexedBy("id")().get(id)?.name ?? `Item #${id}`;
        }
        case "SecondaryKnowledge":
            return BitCraftTables.SecondaryKnowledgeDesc.indexedBy("id")().get(r.value as number)?.name ?? `Knowledge #${r.value}`;
        default:
            return "";
    }
}

/** Display name for a food byproduct relationship — the name of the food item eaten */
export function getFoodItemName(food: FoodDesc): string {
    trackUILocale();
    const item = BitCraftTables.ItemDesc.indexedBy("id")().get(food.itemId);
    return item?.name ?? `Item #${food.itemId}`;
}

/** Display name for a resource depletion relationship */
export function getResourceDepletionName(resource: ResourceDesc): string {
    trackUILocale();
    const resourceName = resource.name;
    return t`Deplete ${resourceName}`;
}

/** Get the resource associated with an extraction recipe (if any) */
export function resourceForExtraction(recipe: ExtractionRecipeDesc): ResourceDesc | undefined {
    if (!recipe.resourceId) return undefined;
    return BitCraftTables.ResourceDesc.indexedBy("id")().get(recipe.resourceId);
}

/** Get the building associated with a deconstruction recipe */
export function buildingForDeconstruction(recipe: DeconstructionRecipeDesc): BuildingDesc | undefined {
    return BitCraftTables.BuildingDesc.indexedBy("id")().get(recipe.consumedBuilding);
}

/** Get the building associated with a construction recipe */
export function buildingForConstruction(recipe: ConstructionRecipeDesc): BuildingDesc | undefined {
    return BitCraftTables.BuildingDesc.indexedBy("id")().get(recipe.buildingDescriptionId);
}

// ─── Enemy Drops ─────────────────────────────────────────────────

/** Enemies that drop this item/cargo in their extractedItemStacks */
export function enemiesDropping(itemId: number, itemType: string): EnemyDesc[] {
    const all = BitCraftTables.EnemyDesc.get();
    if (!all) return [];
    return all.filter(e => anyProbStackMatches(e.extractedItemStacks, itemId, itemType));
}

// ─── Quest Drops ─────────────────────────────────────────────────

/** Quest drops that conditionally drop this item/cargo */
export function questDropsContaining(itemId: number, itemType: string): QuestDropDesc[] {
    const all = BitCraftTables.QuestDropDesc.get();
    if (!all) return [];
    return all.filter(q => q.itemDrop && anyProbStackMatches([q.itemDrop], itemId, itemType));
}

/** Quest drops linked to an extraction recipe (by ExtractionRecipeDesc.id) */
export function questDropsForExtraction(extractionId: number): QuestDropDesc[] {
    if (!extractionId) return [];
    return BitCraftTables.QuestDropDesc.get()?.filter(q => q.extractionId === extractionId) ?? [];
}

/** Quest drops linked to an enemy (by EnemyDesc.enemyType) */
export function questDropsForEnemy(enemyType: number): QuestDropDesc[] {
    if (!enemyType) return [];
    return BitCraftTables.QuestDropDesc.get()?.filter(q => q.enemyId === enemyType) ?? [];
}

/** Quest drops linked to an item list */
export function questDropsForItemList(itemListId: number): QuestDropDesc[] {
    if (!itemListId) return [];
    return BitCraftTables.QuestDropDesc.get()?.filter(q => q.itemListId === itemListId) ?? [];
}

// ─── Quest Chain Relations ───────────────────────────────────────

/** Quest chains that require this entity (by tag + value) in their requirements array */
export function questsRequiring(tag: string, id: number): QuestChainDesc[] {
    const all = BitCraftTables.QuestChainDesc.get();
    if (!all) return [];
    return all.filter(q =>
        q.requirements?.some(r => r.tag === tag && r.value === id)
    );
}

/** Quest chains that reward this entity (by tag + value) in their rewards or implicitRewards arrays */
export function questsRewarding(tag: string, id: number): QuestChainDesc[] {
    const all = BitCraftTables.QuestChainDesc.get();
    if (!all) return [];
    return all.filter(q =>
        [...(q.rewards ?? []), ...(q.implicitRewards ?? [])].some(r => r.tag === tag && r.value === id)
    );
}

/** Quest chains that require this item/cargo in any requirement ItemStack */
export function questsRequiringItem(itemId: number, itemType: string): QuestChainDesc[] {
    const all = BitCraftTables.QuestChainDesc.get();
    if (!all) return [];
    return all.filter(q =>
        q.requirements?.some(r => {
            if (r.tag !== "ItemStack") return false;
            const s = r.value as ItemStack;
            return s.itemId === itemId && s.itemType.tag === itemType;
        })
    );
}

/** Quest chains that reward this item/cargo in any reward/implicit reward ItemStack */
export function questsRewardingItem(itemId: number, itemType: string): QuestChainDesc[] {
    const quests = BitCraftTables.QuestChainDesc.get();
    const stages = BitCraftTables.StageRewardsDesc.get();
    if (!quests && !stages) return [];
    const questRewards = createMemo(() => quests?.filter(q =>
        [...(q.rewards ?? []), ...(q.implicitRewards ?? [])].some(r => {
            if (r.tag !== "ItemStack") return false;
            const s = r.value as ItemStack;
            return s.itemId === itemId && s.itemType.tag === itemType;
        })
    ) ?? []);
    const questIndex = BitCraftTables.QuestChainDesc.indexedBy("id");
    const stageRewards = createMemo(() => stages?.filter(s =>
        s.rewards.some(is => is.itemId === itemId && is.itemType.tag === itemType)
    ).map(sr => questIndex().get(sr.chainDescId)).filter(q => !!q) ?? []);
    return [...questRewards(), ...stageRewards()];
}

/** Quest chains whose stages have a CompletionCondition matching the given tag + value */
export function questsWithStageCondition(tag: string, id: number): QuestChainDesc[] {
    const stages = BitCraftTables.QuestStageDesc.get();
    if (!stages) return [];
    const chainIds = new Set<number>();
    for (const s of stages) {
        if (s.completionConditions?.some(c => c.tag === tag && c.value === id)) {
            chainIds.add(s.chainDescId);
        }
    }
    if (!chainIds.size) return [];
    const chainIndex = BitCraftTables.QuestChainDesc.indexedBy("id")();
    return Array.from(chainIds).map(id => chainIndex.get(id)).filter((q): q is QuestChainDesc => !!q);
}

/** Quest chains whose stages require this item/cargo via ItemStack or EquippedItem conditions */
export function questsWithStageConditionItem(itemId: number, itemType: string): QuestChainDesc[] {
    const stages = BitCraftTables.QuestStageDesc.get();
    if (!stages) return [];
    const chainIds = new Set<number>();
    for (const s of stages) {
        if (s.completionConditions?.some(c => {
            if (c.tag === "EquippedItem" && itemType === ItemType.Item.tag) return c.value === itemId;
            if (c.tag !== "ItemStack") return false;
            const isc = c.value as { itemStack: ItemStack };
            return isc.itemStack.itemId === itemId && isc.itemStack.itemType.tag === itemType;
        })) {
            chainIds.add(s.chainDescId);
        }
    }
    if (!chainIds.size) return [];
    const chainIndex = BitCraftTables.QuestChainDesc.indexedBy("id")();
    return Array.from(chainIds).map(id => chainIndex.get(id)).filter((q): q is QuestChainDesc => !!q);
}

/**
 * Returns the unique set of extraction recipes, enemies, and item lists
 * that conditionally drop this item via quest drops.
 * Use this to augment the normal drop source lists on item/cargo pages.
 */
export function questDropSourcesFor(itemId: number, itemType: string): {
    extractionRecipes: ExtractionRecipeDesc[];
    enemies: EnemyDesc[];
    itemLists: ItemListDesc[];
} {
    const drops = questDropsContaining(itemId, itemType);
    const extractionRecipes: ExtractionRecipeDesc[] = [];
    const enemies: EnemyDesc[] = [];
    const itemLists: ItemListDesc[] = [];
    const exIds = new Set<number>();
    const enIds = new Set<number>();
    const ilIds = new Set<number>();

    const exIndex = BitCraftTables.ExtractionRecipeDesc.indexedBy("id")();
    const enIndex = BitCraftTables.EnemyDesc.indexedBy("enemyType")();
    const ilIndex = BitCraftTables.ItemListDesc.indexedBy("id")();

    for (const qd of drops) {
        if (qd.extractionId > 0 && !exIds.has(qd.extractionId)) {
            exIds.add(qd.extractionId);
            const r = exIndex.get(qd.extractionId);
            if (r) extractionRecipes.push(r);
        }
        if (qd.enemyId > 0 && !enIds.has(qd.enemyId)) {
            enIds.add(qd.enemyId);
            const e = enIndex.get(qd.enemyId);
            if (e) enemies.push(e);
        }
        if (qd.itemListId > 0 && !ilIds.has(qd.itemListId)) {
            ilIds.add(qd.itemListId);
            const l = ilIndex.get(qd.itemListId);
            if (l) itemLists.push(l);
        }
    }

    return { extractionRecipes, enemies, itemLists };
}


// ─── Abilities ──────────────────────────────────────────────────

/** Abilities that consume or produce this item/cargo. */
export function abilitiesInvolvingItem(itemId: number, itemType: string): AbilityCustomDesc[] {
    return (BitCraftTables.AbilityCustomDesc.get() ?? []).filter(a =>
        anyStackMatches(a.inputItemStacks ?? [], itemId, itemType)
        || (a.outputItemStacks ?? []).some(s => s.itemStack && matchesStack(s.itemStack, itemId, itemType)));
}

/** Abilities that spawn this placeable. */
export function abilitiesSpawningPlaceable(placeableId: number): AbilityCustomDesc[] {
    return (BitCraftTables.AbilityCustomDesc.get() ?? []).filter(a =>
        a.spawnedPlaceables?.some(sp => sp.placeableId === placeableId));
}
