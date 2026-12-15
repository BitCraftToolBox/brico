/**
 * Relations: finders for relationships between game objects, over the relation graph
 * (`~/lib/relation-graph`, edges from the kit's relation spec), plus display-name helpers.
 * Functions return raw SpacetimeDB rows; display logic lives elsewhere.
 */

import {
    AbilityCustomDesc,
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
    ExtractionRecipeDesc,
    FoodDesc,
    InputItemStack,
    ItemConversionRecipeDesc,
    ItemDesc,
    ItemListDesc,
    ItemStack,
    ItemStackCompletionCondition,
    ItemType,
    LevelRequirement,
    PavingTileDesc,
    PillarShapingDesc,
    PlaceableDesc,
    PremiumItemDesc,
    ProspectingDesc,
    QuestChainDesc,
    QuestDropDesc,
    QuestRequirement,
    QuestReward,
    ResourceDesc,
    ResourceGrowthRecipeDesc,
    TerraformRecipeDesc,
    TravelerTaskDesc,
    TravelerTradeOrderDesc
} from "@bctb/bindings/region/types";
import {sourceRow} from "@bctb/i18n";
import {distinctRows, formatCraftingRecipeName, type Ref, withItemListContainers} from "@bctb/model";
import type {EdgeId, EdgeTable} from "@bctb/model/edges";
import {t} from "@lingui/core/macro";
import {BitCraftTables} from "~/lib/bitcraft-data";
import {compareText, trackUILocale} from "~/lib/i18n";
import {ITEM_LIST_SOURCE_OVERRIDES} from "~/lib/item-list-overrides";
import {relationGraph} from "~/lib/relation-graph";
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

// ─── Graph Helpers ──────────────────────────────────────────────

/** The ref of an item or cargo, from an `ItemType` tag. */
export function stackRef(itemId: number, itemType: string): Ref {
    return {table: itemType === ItemType.Cargo.tag ? "cargo_desc" : "item_desc", key: itemId};
}

/** Distinct rows holding `ref` through any of `edges`, in table order. */
function referencing<R>(ref: Ref, edges: EdgeId | readonly EdgeId[]): R[] {
    return relationGraph.inAll([ref], {edge: edges}).map(l => l.row);
}

/**
 * Distinct rows producing `ref` through any of `edges`, directly or by producing an item whose item
 * list contains it: an item list is rolled the moment its item is obtained.
 */
function producing<R>(ref: Ref, edges: EdgeId | readonly EdgeId[]): R[] {
    return relationGraph.inAll(withItemListContainers(relationGraph, ref), {edge: edges}).map(l => l.row);
}

const matchesStack = (stack: ItemStack | InputItemStack | undefined, ref: Ref) =>
    !!stack && stack.itemId === ref.key && stackRef(stack.itemId, stack.itemType.tag).table === ref.table;

/**
 * Whether an output stack produces this item/cargo the way `producing` counts it: the item itself,
 * or an item whose item list contains it. For tabs that pick the matching entries out of a row.
 */
export function producesStack(itemId: number, itemType: string): (stack: ItemStack | InputItemStack | undefined) => boolean {
    const refs = withItemListContainers(relationGraph, stackRef(itemId, itemType));
    return stack => refs.some(ref => matchesStack(stack, ref));
}

// ─── Crafting Recipes ───────────────────────────────────────────

/** Crafting recipes that produce this item/cargo, directly or through an item list */
export function craftingRecipesProducing(itemId: number, itemType: string): CraftingRecipeDesc[] {
    return producing<CraftingRecipeDesc>(stackRef(itemId, itemType), "crafting_recipe_desc.crafted_item_stacks.item_id")
        .sort(artOfCheatingThen<CraftingRecipeDesc>("name"));
}

/** Crafting recipes that consume this item/cargo as input */
export function craftingRecipesConsuming(itemId: number, itemType: string): CraftingRecipeDesc[] {
    return referencing<CraftingRecipeDesc>(stackRef(itemId, itemType), "crafting_recipe_desc.consumed_item_stacks.item_id")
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

/** Extraction recipes that drop this item/cargo, directly or through an item list */
export function extractionRecipesDropping(itemId: number, itemType: string): ExtractionRecipeDesc[] {
    return producing<ExtractionRecipeDesc>(stackRef(itemId, itemType), "extraction_recipe_desc.extracted_item_stacks.item_stack.item_id")
        .filter(r => r.resourceId !== 0) // there's 2 legacy recipes of cargo extraction - exclude them
        .sort(artOfCheatingThen<ExtractionRecipeDesc>("verbPhrase"));
}

/** Extraction recipes that consume this item/cargo (bait, etc.) */
export function extractionRecipesConsuming(itemId: number, itemType: string): ExtractionRecipeDesc[] {
    return referencing(stackRef(itemId, itemType), "extraction_recipe_desc.consumed_item_stacks.item_id");
}

// Terraforming recipes

export function terraformRecipesDropping(itemId: number, itemType: string): TerraformRecipeDesc[] {
    return producing(stackRef(itemId, itemType), "terraform_recipe_desc.output_item_stacks.item_stack.item_id");
}

// ─── Food Byproducts ──────────────────────────────────────────────

/** Food items that yield this item/cargo as a byproduct when eaten (via outputItemStacks) */
export function foodDescsYielding(itemId: number, itemType: string): FoodDesc[] {
    return producing(stackRef(itemId, itemType), "food_desc.output_item_stacks.item_id");
}

// ─── Construction Recipes ───────────────────────────────────────

/** The construction recipe for a given building */
export function constructionRecipeForBuilding(buildingId: number): ConstructionRecipeDesc | undefined {
    return BitCraftTables.ConstructionRecipeDesc.indexedBy("buildingDescriptionId")().get(buildingId);
}

/** Construction recipes that consume this item/cargo */
export function constructionRecipesConsuming(itemId: number, itemType: string): ConstructionRecipeDesc[] {
    return referencing<ConstructionRecipeDesc>(stackRef(itemId, itemType), [
        "construction_recipe_desc.consumed_item_stacks.item_id",
        "construction_recipe_desc.consumed_cargo_stacks.item_id",
    ]).sort(artOfCheatingThen<ConstructionRecipeDesc>("name"));
}

/** Paving tiles that consume this item/cargo */
export function pavingTilesConsuming(itemId: number, itemType: string): PavingTileDesc[] {
    return referencing<PavingTileDesc>(stackRef(itemId, itemType), ["paving_tile_desc.consumed_item_stacks.item_id", "paving_tile_desc.input_cargo_id"])
        .sort(artOfCheatingThen<PavingTileDesc>("name"));
}

/** Pillar shaping recipes that consume this item/cargo */
export function pillarShapingRecipesConsuming(itemId: number, itemType: string): PillarShapingDesc[] {
    return referencing<PillarShapingDesc>(stackRef(itemId, itemType), ["pillar_shaping_desc.consumed_item_stacks.item_id", "pillar_shaping_desc.input_cargo_id"])
        .sort(artOfCheatingThen<PillarShapingDesc>("name"));
}

// ─── Deconstruction Recipes ─────────────────────────────────────

/** The deconstruction recipe for a given building */
export function deconstructionRecipeForBuilding(buildingId: number): DeconstructionRecipeDesc | undefined {
    return BitCraftTables.DeconstructionRecipeDesc.indexedBy("consumedBuilding")().get(buildingId);
}

/** Deconstruction recipes that produce this item/cargo, directly or through an item list */
export function deconstructionRecipesProducing(itemId: number, itemType: string): DeconstructionRecipeDesc[] {
    return producing(stackRef(itemId, itemType), "deconstruction_recipe_desc.output_item_stacks.item_id");
}

// ─── Conversion Recipes ─────────────────────────────────────────

/** "Resolve Item" recipes convert an item list's item into itself, which is how the list is rolled. */
const isSelfConversion = (r: ItemConversionRecipeDesc) =>
    !!r.outputItem && r.inputItems.some(s => matchesStack(s, stackRef(r.outputItem!.itemId, r.outputItem!.itemType.tag)));

/** Conversion recipes that consume this item/cargo, except those that give it back */
export function conversionRecipesConsuming(itemId: number, itemType: string): ItemConversionRecipeDesc[] {
    const ref = stackRef(itemId, itemType);
    return referencing<ItemConversionRecipeDesc>(ref, "item_conversion_recipe_desc.input_items.item_id")
        .filter(r => !matchesStack(r.outputItem, ref));
}

/** Conversion recipes that produce this item/cargo (directly or through an item list), except those that also take it */
export function conversionRecipesProducing(itemId: number, itemType: string): ItemConversionRecipeDesc[] {
    const ref = stackRef(itemId, itemType);
    return producing<ItemConversionRecipeDesc>(ref, "item_conversion_recipe_desc.output_item.item_id")
        .filter(r => !isSelfConversion(r) && !r.inputItems.some(s => matchesStack(s, ref)));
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
    return referencing<TravelerTaskDesc>(stackRef(itemId, itemType), "traveler_task_desc.required_items.item_id").sort(compareTasks);
}

/** Traveler tasks that reward this item/cargo, directly or through an item list */
export function travelerTasksRewarding(itemId: number, itemType: string): TravelerTaskDesc[] {
    return producing<TravelerTaskDesc>(stackRef(itemId, itemType), "traveler_task_desc.rewarded_items.item_id").sort(compareTasks);
}

// ─── Traveler Trades ────────────────────────────────────────────

/** Traveler trades that require this item/cargo */
export function travelerTradesRequiring(itemId: number, itemType: string): TravelerTradeOrderDesc[] {
    // `required_cargo_id` is obsolete: cargo is in `required_items`
    return referencing<TravelerTradeOrderDesc>(stackRef(itemId, itemType), "traveler_trade_order_desc.required_items.item_id")
        .sort((a, b) => a.traveler.tag.localeCompare(b.traveler.tag));
}

/** Traveler trades that offer this item/cargo, directly or through an item list */
export function travelerTradesOffering(itemId: number, itemType: string): TravelerTradeOrderDesc[] {
    return producing<TravelerTradeOrderDesc>(stackRef(itemId, itemType), "traveler_trade_order_desc.offer_items.item_id")
        .sort((a, b) => a.traveler.tag.localeCompare(b.traveler.tag));
}

// ─── Item Lists ─────────────────────────────────────────────────

/** Item lists that contain this item/cargo as a possibility */
export function itemListsContaining(itemId: number, itemType: string): ItemListDesc[] {
    return referencing(stackRef(itemId, itemType), "item_list_desc.possibilities.items.item_id");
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
    const listRef: Ref = {table: "item_list_desc", key: il.id};
    const items = referencing<ItemDesc>(listRef, "item_desc.item_list_id");
    const loots = referencing<ContributionLootDesc>(listRef, "contribution_loot_desc.item_list_id");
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
    const loot = referencing<ContributionLootDesc>({table: "enemy_desc", key: enemy.enemyType}, "contribution_loot_desc.enemy_type_id");
    const itemListIndex = BitCraftTables.ItemListDesc.indexedBy("id")();
    return loot.map(cl => [cl, itemListIndex.get(cl.itemListId)])
        .filter((p): p is [ContributionLootDesc, ItemListDesc] => !!p[1])
        .sort((a, b) => b[0].minimumContribution - a[0].minimumContribution);
}

export function scalingDescsFromEnemy(enemy: EnemyDesc | undefined): EnemyScalingDesc[] {
    if (!enemy) return [];
    const scalingDescs = BitCraftTables.EnemyScalingDesc.indexedByMulti("enemyTypeId");
    return scalingDescs()?.get(enemy.enemyType) ?? [];
}

// ─── Resource Depletion ─────────────────────────────────────────

/** Resources whose onDestroyYield contains this item/cargo, directly or through an item list */
export function resourcesYielding(itemId: number, itemType: string): ResourceDesc[] {
    return producing(stackRef(itemId, itemType), "resource_desc.on_destroy_yield.item_id");
}

export function resourcesYieldingResource(res: number): ResourceDesc[] {
    return referencing({table: "resource_desc", key: res}, "resource_desc.on_destroy_yield_resource_id");
}

/** Resources whose onDestroyBuildingOutcomes can spawn this building */
export function resourcesSpawningBuilding(buildingId: number): ResourceDesc[] {
    return referencing({table: "building_desc", key: buildingId}, "resource_desc.on_destroy_building_outcomes.building_id");
}

// ─── Cross-Table Relationships ──────────────────────────────────

export function claimResearchRequiring(itemId: number, itemType: string): ClaimTechDesc[] {
    return referencing(stackRef(itemId, itemType), "claim_tech_desc.input.item_id");
}

const ENEMY_OF_PARAMS: EdgeId = "enemy_ai_params_desc.enemy_type";

/** Enemies associated with a resource (its enemy AI params' enemy types) */
export function enemiesForResource(resource: ResourceDesc): EnemyDesc[] {
    return distinctRows(relationGraph.follow({table: "resource_desc", row: resource}, [{out: "resource_desc.enemy_params_id"}, {out: ENEMY_OF_PARAMS}]));
}

/** Enemies associated with a placeable */
export function enemiesForPlaceable(placeable: PlaceableDesc): EnemyDesc[] {
    return distinctRows(relationGraph.follow({table: "placeable_desc", row: placeable}, [{out: "placeable_desc.enemy_params_id"}, {out: ENEMY_OF_PARAMS}]));
}

/** Resources that spawn this enemy */
export function resourcesSpawningEnemy(enemyType: number): ResourceDesc[] {
    return distinctRows(relationGraph.follow({table: "enemy_desc", key: enemyType}, [{in: ENEMY_OF_PARAMS}, {in: "resource_desc.enemy_params_id"}]));
}

/** Placeables that spawn this enemy */
export function placeablesSpawningEnemy(enemyType: number): PlaceableDesc[] {
    return distinctRows(relationGraph.follow({table: "enemy_desc", key: enemyType}, [{in: ENEMY_OF_PARAMS}, {in: "placeable_desc.enemy_params_id"}]));
}

/** Biomes a resource spawns in, ordered by biome type. */
export function biomesForResource(resourceId: number): BiomeDesc[] {
    return distinctRows<BiomeDesc>(relationGraph.follow({table: "resource_desc", key: resourceId}, [
        {in: "compendium_resource_biomes.resource_id"},
        {out: "compendium_resource_biomes.biome"},
    ])).sort((a, b) => a.biomeType - b.biomeType);
}

/** Resources that spawn in a given biome. */
export function resourcesInBiome(biomeType: number): ResourceDesc[] {
    return distinctRows(relationGraph.follow({table: "biome_desc", key: biomeType}, [
        {in: "compendium_resource_biomes.biome"},
        {out: "compendium_resource_biomes.resource_id"},
    ]));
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
    return referencing({table: "biome_desc", key: biomeType}, "prospecting_desc.biome_requirements");
}

export type ProspectingSpawn =
    | { type: "resource"; resources: ResourceDesc[] }
    | { type: "enemy"; enemy: EnemyDesc | undefined };

/** Resolves what a prospecting entry actually spawns — a set of resources, or an enemy. */
export function prospectingSpawn(p: ProspectingDesc): ProspectingSpawn | undefined {
    const start = {table: "prospecting_desc", row: p};
    if (p.resourceClumpId > 0) {
        return {type: "resource", resources: distinctRows(relationGraph.follow(start, [{out: "prospecting_desc.resource_clump_id"}, {out: "resource_clump_desc.resource_id"}]))};
    }
    if (p.enemyAiDescId > 0) {
        return {type: "enemy", enemy: relationGraph.follow<EnemyDesc>(start, [{out: "prospecting_desc.enemy_ai_desc_id"}, {out: ENEMY_OF_PARAMS}])[0]?.row};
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
    return referencing({table: "collectible_desc", key: collectibleId}, "achievement_desc.collectible_rewards");
}

/** Premium items that include this collectible */
export function premiumItemsIncluding(collectibleId: number): PremiumItemDesc[] {
    return referencing({table: "collectible_desc", key: collectibleId}, "premium_item_desc.collectible_ids");
}

// ─── Infrastructure and Prospecting ─────────────────────────────

/** Buildings that burn this item as infrastructure fuel */
export function buildingsFueledBy(itemId: number): BuildingDesc[] {
    return referencing({table: "item_desc", key: itemId}, "building_desc.infrastructure_fuels.item_id");
}

/** Buildings whose infrastructure fuel leaves this item/cargo behind, directly or through an item list */
export function buildingsWithFuelOutput(itemId: number, itemType: string): BuildingDesc[] {
    return producing(stackRef(itemId, itemType), "building_desc.infrastructure_fuels.outputs.item_id");
}

/** Prospecting entries that require or consume this item/cargo */
export function prospectingRequiring(itemId: number, itemType: string): ProspectingDesc[] {
    return referencing(stackRef(itemId, itemType), [
        "prospecting_desc.required_items_to_start.item_id",
        "prospecting_desc.consumed_items_by_ability_trigger.item_id",
        "prospecting_desc.required_items_to_interact_with_reward.item_id",
    ]);
}

// ─── Knowledge Usage ─────────────────────────────────────────────

/** A row that references a knowledge, and the table it is from. */
export type KnowledgeUsage = { table: EdgeTable; row: any };

/** Quest tables have their own tabs on the knowledge page. */
const QUEST_TABLES = new Set(["quest_chain_desc", "quest_stage_desc"]);

/**
 * Every object across the database that requires, is blocked by, or is discovered through this
 * knowledge, once per object: the incoming `requires`/`blocks`/`discovers` edges of the relation spec.
 */
export function knowledgeUsedBy(knowledgeId: number): KnowledgeUsage[] {
    const seen = new Set<object>();
    const usages: KnowledgeUsage[] = [];
    for (const {table, row} of relationGraph.in({table: "secondary_knowledge_desc", key: knowledgeId}, {role: ["requires", "blocks", "discovers"]})) {
        if (QUEST_TABLES.has(table) || seen.has(row)) continue;
        seen.add(row);
        // Every edge in EDGES has a source in EdgeTable; Incoming widens it to string.
        usages.push({table: table as EdgeTable, row});
    }
    return usages;
}

// ─── Display Name Helpers ───────────────────────────────────────

/** Resolve a crafting recipe's display name, substituting item names into the template (`formatCraftingRecipeName`). */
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
    return formatCraftingRecipeName(recipe.name, outputItem?.name, inputItem?.name, mainOutput?.itemId, sourceRow(recipe).name);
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

/** Enemies that drop this item/cargo in their extractedItemStacks, directly or through an item list */
export function enemiesDropping(itemId: number, itemType: string): EnemyDesc[] {
    return producing(stackRef(itemId, itemType), "enemy_desc.extracted_item_stacks.item_stack.item_id");
}

// ─── Quest Drops ─────────────────────────────────────────────────

/** Quest drops that conditionally drop this item/cargo, directly or through an item list */
export function questDropsContaining(itemId: number, itemType: string): QuestDropDesc[] {
    return producing(stackRef(itemId, itemType), "quest_drop_desc.item_drop.item_stack.item_id");
}

/** Quest drops linked to an extraction recipe (by ExtractionRecipeDesc.id) */
export function questDropsForExtraction(extractionId: number): QuestDropDesc[] {
    return referencing({table: "extraction_recipe_desc", key: extractionId}, "quest_drop_desc.extraction_id");
}

/** Quest drops linked to an enemy (by EnemyDesc.enemyType) */
export function questDropsForEnemy(enemyType: number): QuestDropDesc[] {
    return referencing({table: "enemy_desc", key: enemyType}, "quest_drop_desc.enemy_id");
}

/** Quest drops linked to an item list */
export function questDropsForItemList(itemListId: number): QuestDropDesc[] {
    return referencing({table: "item_list_desc", key: itemListId}, "quest_drop_desc.item_list_id");
}

// ─── Quest Chain Relations ───────────────────────────────────────

/** Quest entry tags whose value is an id, and the table it points into. */
const QUEST_ENTRY_TABLES: Record<string, string> = {
    QuestChain: "quest_chain_desc",
    Achievement: "achievement_desc",
    Collectible: "collectible_desc",
    SecondaryKnowledge: "secondary_knowledge_desc",
    EquippedItem: "item_desc",
};

const QUEST_REQUIREMENT_EDGES: Record<string, EdgeId> = {
    QuestChain: "quest_chain_desc.requirements.QuestChain_",
    Achievement: "quest_chain_desc.requirements.Achievement_",
    Collectible: "quest_chain_desc.requirements.Collectible_",
    SecondaryKnowledge: "quest_chain_desc.requirements.SecondaryKnowledge_",
};
const QUEST_REWARD_EDGES: Record<string, EdgeId[]> = {
    Achievement: ["quest_chain_desc.rewards.Achievement_", "quest_chain_desc.implicit_rewards.Achievement_"],
    Collectible: ["quest_chain_desc.rewards.Collectible_", "quest_chain_desc.implicit_rewards.Collectible_"],
    SecondaryKnowledge: ["quest_chain_desc.rewards.SecondaryKnowledge_", "quest_chain_desc.implicit_rewards.SecondaryKnowledge_"],
};
const STAGE_CONDITION_EDGES: Record<string, EdgeId> = {
    Achievement: "quest_stage_desc.completion_conditions.Achievement_",
    Collectible: "quest_stage_desc.completion_conditions.Collectible_",
    SecondaryKnowledge: "quest_stage_desc.completion_conditions.SecondaryKnowledge_",
    EquippedItem: "quest_stage_desc.completion_conditions.EquippedItem_",
};

function questEntryRef(tag: string, id: number): Ref | undefined {
    const table = QUEST_ENTRY_TABLES[tag];
    return table ? {table, key: id} : undefined;
}

/** Quest chains that require this entity (by tag + value) in their requirements array */
export function questsRequiring(tag: string, id: number): QuestChainDesc[] {
    const ref = questEntryRef(tag, id);
    const edge = QUEST_REQUIREMENT_EDGES[tag];
    return ref && edge ? referencing(ref, edge) : [];
}

/** Quest chains that reward this entity (by tag + value) in their rewards or implicitRewards arrays */
export function questsRewarding(tag: string, id: number): QuestChainDesc[] {
    const ref = questEntryRef(tag, id);
    const edges = QUEST_REWARD_EDGES[tag];
    return ref && edges ? referencing(ref, edges) : [];
}

/** Quest chains that require this item/cargo in any requirement ItemStack */
export function questsRequiringItem(itemId: number, itemType: string): QuestChainDesc[] {
    return referencing(stackRef(itemId, itemType), "quest_chain_desc.requirements.ItemStack_.item_id");
}

/** Quest chains that reward this item/cargo (directly or through an item list) in their rewards, implicit rewards or stage rewards */
export function questsRewardingItem(itemId: number, itemType: string): QuestChainDesc[] {
    const refs = withItemListContainers(relationGraph, stackRef(itemId, itemType));
    const direct = refs.flatMap(r => relationGraph.in(r, {edge: ["quest_chain_desc.rewards.ItemStack_.item_id", "quest_chain_desc.implicit_rewards.ItemStack_.item_id"]}));
    const viaStages = refs.flatMap(r => relationGraph.follow(r, [{in: "stage_rewards_desc.rewards.item_id"}, {out: "stage_rewards_desc.chain_desc_id"}]));
    return distinctRows([...direct, ...viaStages]);
}

const STAGE_TO_CHAIN: EdgeId = "quest_stage_desc.chain_desc_id";

/** Quest chains whose stages have a CompletionCondition matching the given tag + value */
export function questsWithStageCondition(tag: string, id: number): QuestChainDesc[] {
    const ref = questEntryRef(tag, id);
    const edge = STAGE_CONDITION_EDGES[tag];
    return ref && edge ? distinctRows(relationGraph.follow(ref, [{in: edge}, {out: STAGE_TO_CHAIN}])) : [];
}

/** Quest chains whose stages require this item/cargo via ItemStack or EquippedItem conditions */
export function questsWithStageConditionItem(itemId: number, itemType: string): QuestChainDesc[] {
    return distinctRows(relationGraph.follow(stackRef(itemId, itemType), [
        {in: ["quest_stage_desc.completion_conditions.ItemStack_.item_stack.item_id", "quest_stage_desc.completion_conditions.EquippedItem_"]},
        {out: STAGE_TO_CHAIN},
    ]));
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

/** Abilities that consume this item/cargo, or produce it (directly or through an item list). */
export function abilitiesInvolvingItem(itemId: number, itemType: string): AbilityCustomDesc[] {
    const ref = stackRef(itemId, itemType);
    const keep = new Set([
        ...referencing<AbilityCustomDesc>(ref, "ability_custom_desc.input_item_stacks.item_id"),
        ...producing<AbilityCustomDesc>(ref, "ability_custom_desc.output_item_stacks.item_stack.item_id"),
    ]);
    return (BitCraftTables.AbilityCustomDesc.get() ?? []).filter(a => keep.has(a));
}

/** Abilities that spawn this placeable. */
export function abilitiesSpawningPlaceable(placeableId: number): AbilityCustomDesc[] {
    return referencing({table: "placeable_desc", key: placeableId}, "ability_custom_desc.spawned_placeables.placeable_id");
}
