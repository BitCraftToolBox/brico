import {
    AbilityCustomDesc,
    AbilityUnlockDesc,
    AchievementDesc,
    BiomeDesc,
    BuffDesc,
    BuffTypeDesc,
    BuildingBuffDesc,
    BuildingClaimDesc,
    BuildingDesc,
    BuildingRepairsDesc,
    BuildingTypeDesc,
    CargoDesc,
    CharacterStatDesc,
    ClaimTechDesc,
    ClothingDesc,
    CollectibleDesc,
    CombatActionDesc,
    CompendiumResourceBiome,
    ConstructionRecipeDesc,
    ContributionLootDesc,
    CraftingRecipeDesc,
    DeconstructionRecipeDesc,
    DeployableAppearanceOverrideDesc,
    DeployableDesc,
    ElevatorDesc,
    EnemyAiParamsDesc,
    EnemyDesc,
    EnemyScalingDesc,
    EquipmentDesc,
    ExtractionRecipeDesc,
    FloatingPlatformDesc,
    FoodDesc,
    GateDesc,
    InteriorInstanceDesc,
    InteriorNetworkDesc,
    InteriorSpawnDesc,
    InteriorSpawnRandomGroupDesc,
    ItemConversionRecipeDesc,
    ItemDesc,
    ItemListDesc,
    KnowledgeScrollDesc,
    KnowledgeStatModifierDesc,
    NpcDesc,
    PathfindingDesc,
    PavingTileDesc,
    PillarShapingDesc,
    PlaceableDesc,
    PlaceableGroupDesc,
    PlaceableGrowthDesc,
    PlaceableInteractionDesc,
    PlaceablePlacementDesc,
    PremiumItemDesc,
    ProspectingDesc,
    QuestChainDesc,
    QuestDropDesc,
    QuestStageDesc,
    ResourceClumpDesc,
    ResourceDesc,
    ResourceGrowthRecipeDesc,
    ResourcePlacementRecipeDesc,
    SecondaryKnowledgeDesc,
    SkillDesc,
    SkillLevelKnowledgeDesc,
    StageRewardsDesc,
    TerraformRecipeDesc,
    ToolDesc,
    ToolTypeDesc,
    TravelerTaskDesc,
    TravelerTaskKnowledgeRequirementDesc,
    TravelerTradeOrderDesc,
    WallDesc,
    WeaponDesc,
    WeaponTypeDesc,
} from "@bctb/bindings/region/types";
import {bsatn, createStaticStore, defineTable, httpSource} from "@bctb/static-data";
import {loadProgress, type SolidTable, solidTable, tablesReady} from "@bctb/static-data/solid";
import {Accessor, createMemo} from "solid-js";
import {isServer} from "solid-js/web";
import type {AlgebraicType} from "spacetimedb";
import {gameText} from "~/lib/game-text";
import {CURRENT_VERSION} from "~/lib/version";

export type BitCraftTable<Row> = SolidTable<Row>;

const BSATN_PATH = "/bsatn/static";

/** Set by `preloadAllTablesServer`: Workers have no ambient origin for a relative fetch. */
let serverOrigin = "";

/**
 * One store per isolate on the server (shared by requests on a warm isolate) and per page on the
 * client. The server decodes without eval, which Workers block.
 */
const store = createStaticStore({
    source: httpSource(isServer ? () => `${serverOrigin}${BSATN_PATH}` : BSATN_PATH, {version: CURRENT_VERSION.tag}),
    codec: bsatn({noEval: isServer}),
});

const allTables: BitCraftTable<any>[] = [];

/**
 * Registers a table. On the client, rows are translated into the active data locale here, at the
 * one point every consumer reads through (`get`, `indexedBy`, `derived`), so call sites need no
 * changes; compare against English literals with `sourceRow()`.
 */
function table<Row>(name: string, type: {readonly algebraicType: AlgebraicType}): BitCraftTable<Row> {
    const t = solidTable<Row>(store, defineTable<Row>(name, type), {transform: (rows, rowType) => gameText.rows(rows as object[], rowType) as Row[]});
    allTables.push(t);
    return t;
}

/**
 * A lookup over a table's rows that `indexedBy`/`indexedByMulti` can't express, rebuilt only when the
 * rows change. Call once at module scope and share the accessor; never wrap it in a component-owned
 * memo or build it inside a component, where it would be disposed with the component and freeze.
 */
export function derivedTableLookup<Row, Out>(t: BitCraftTable<Row>, build: (rows: readonly Row[]) => Out): Accessor<Out> {
    return t.derived(build);
}

/** A table outside the preloaded registry, e.g. in a lazily imported route. Starts its client load immediately. */
export function loadTableAdHoc<Row>(name: string, type: {readonly algebraicType: AlgebraicType}): BitCraftTable<Row> {
    const t = table<Row>(name, type);
    if (!isServer) void t.load();
    return t;
}

export const BitCraftTables = {
    'ItemDesc': table<ItemDesc>('item_desc', ItemDesc),
    'CargoDesc': table<CargoDesc>('cargo_desc', CargoDesc),
    'EnemyDesc': table<EnemyDesc>('enemy_desc', EnemyDesc),
    'ResourceDesc': table<ResourceDesc>('resource_desc', ResourceDesc),
    'BuildingRepairsDesc': table<BuildingRepairsDesc>('building_repairs_desc', BuildingRepairsDesc),
    'BuildingBuffDesc': table<BuildingBuffDesc>('building_buff_desc', BuildingBuffDesc),
    'BuildingDesc': table<BuildingDesc>('building_desc', BuildingDesc),
    'BuildingTypeDesc': table<BuildingTypeDesc>('building_type_desc', BuildingTypeDesc),
    'BuildingClaimDesc': table<BuildingClaimDesc>('building_claim_desc', BuildingClaimDesc),
    'ConstructionRecipeDesc': table<ConstructionRecipeDesc>('construction_recipe_desc', ConstructionRecipeDesc),
    'DeconstructionRecipeDesc': table<DeconstructionRecipeDesc>('deconstruction_recipe_desc', DeconstructionRecipeDesc),
    'ClothingDesc': table<ClothingDesc>('clothing_desc', ClothingDesc),
    'ElevatorDesc': table<ElevatorDesc>('elevator_desc', ElevatorDesc),
    'GateDesc': table<GateDesc>('gate_desc', GateDesc),
    'FloatingPlatformDesc': table<FloatingPlatformDesc>('floating_platform_desc', FloatingPlatformDesc),
    'WallDesc': table<WallDesc>('wall_desc', WallDesc),
    'CollectibleDesc': table<CollectibleDesc>('collectible_desc', CollectibleDesc),
    'DeployableDesc': table<DeployableDesc>('deployable_desc', DeployableDesc),
    'ClaimTechDesc': table<ClaimTechDesc>('claim_tech_desc', ClaimTechDesc),
    'TravelerTaskDesc': table<TravelerTaskDesc>('traveler_task_desc', TravelerTaskDesc),
    'TravelerTradeOrderDesc': table<TravelerTradeOrderDesc>('traveler_trade_order_desc', TravelerTradeOrderDesc),
    'BiomeDesc': table<BiomeDesc>('biome_desc', BiomeDesc),
    'ItemListDesc': table<ItemListDesc>('item_list_desc', ItemListDesc),
    'CraftingRecipeDesc': table<CraftingRecipeDesc>('crafting_recipe_desc', CraftingRecipeDesc),
    'ExtractionRecipeDesc': table<ExtractionRecipeDesc>('extraction_recipe_desc', ExtractionRecipeDesc),
    'ItemConversionRecipeDesc': table<ItemConversionRecipeDesc>('item_conversion_recipe_desc', ItemConversionRecipeDesc),
    'WeaponDesc': table<WeaponDesc>('weapon_desc', WeaponDesc),
    'WeaponTypeDesc': table<WeaponTypeDesc>('weapon_type_desc', WeaponTypeDesc),
    'EquipmentDesc': table<EquipmentDesc>('equipment_desc', EquipmentDesc),
    'ToolDesc': table<ToolDesc>('tool_desc', ToolDesc),
    'ToolTypeDesc': table<ToolTypeDesc>('tool_type_desc', ToolTypeDesc),
    'FoodDesc': table<FoodDesc>('food_desc', FoodDesc),
    'BuffDesc': table<BuffDesc>('buff_desc', BuffDesc),
    'SkillDesc': table<SkillDesc>('skill_desc', SkillDesc),
    'KnowledgeScrollDesc': table<KnowledgeScrollDesc>('knowledge_scroll_desc', KnowledgeScrollDesc),
    'KnowledgeStatModifierDesc': table<KnowledgeStatModifierDesc>('knowledge_stat_modifier_desc', KnowledgeStatModifierDesc),
    'SecondaryKnowledgeDesc': table<SecondaryKnowledgeDesc>('secondary_knowledge_desc', SecondaryKnowledgeDesc),
    'PathfindingDesc': table<PathfindingDesc>('pathfinding_desc', PathfindingDesc),
    'AchievementDesc': table<AchievementDesc>('achievement_desc', AchievementDesc),
    'ProspectingDesc': table<ProspectingDesc>('prospecting_desc', ProspectingDesc),
    'CombatActionDesc': table<CombatActionDesc>('combat_action_desc', CombatActionDesc),
    'PavingTileDesc': table<PavingTileDesc>('paving_tile_desc', PavingTileDesc),
    'PillarShapingDesc': table<PillarShapingDesc>('pillar_shaping_desc', PillarShapingDesc),
    'ResourceClumpDesc': table<ResourceClumpDesc>('resource_clump_desc', ResourceClumpDesc),
    'EnemyAiParamsDesc': table<EnemyAiParamsDesc>('enemy_ai_params_desc', EnemyAiParamsDesc),
    'ContributionLootDesc': table<ContributionLootDesc>('contribution_loot_desc', ContributionLootDesc),
    'QuestDropDesc': table<QuestDropDesc>('quest_drop_desc', QuestDropDesc),
    'QuestChainDesc': table<QuestChainDesc>('quest_chain_desc', QuestChainDesc),
    'StageRewardsDesc': table<StageRewardsDesc>('stage_rewards_desc', StageRewardsDesc),
    'BuffTypeDesc': table<BuffTypeDesc>('buff_type_desc', BuffTypeDesc),
    'QuestStageDesc': table<QuestStageDesc>('quest_stage_desc', QuestStageDesc),
    'PlaceableDesc': table<PlaceableDesc>('placeable_desc', PlaceableDesc),
    'PlaceableGroupDesc': table<PlaceableGroupDesc>('placeable_group_desc', PlaceableGroupDesc),
    'PlaceableGrowthDesc': table<PlaceableGrowthDesc>('placeable_growth_desc', PlaceableGrowthDesc),
    'PlaceableInteractionDesc': table<PlaceableInteractionDesc>('placeable_interaction_desc', PlaceableInteractionDesc),
    'PlaceablePlacementDesc': table<PlaceablePlacementDesc>('placeable_placement_desc', PlaceablePlacementDesc),
    'PremiumItemDesc': table<PremiumItemDesc>('premium_item_desc', PremiumItemDesc),
    'NpcDesc': table<NpcDesc>('npc_desc', NpcDesc),
    'DeployableAppearanceOverrideDesc': table<DeployableAppearanceOverrideDesc>('deployable_appearance_override_desc', DeployableAppearanceOverrideDesc),
    'EnemyScalingDesc': table<EnemyScalingDesc>('enemy_scaling_desc', EnemyScalingDesc),
    'ResourceGrowthRecipeDesc': table<ResourceGrowthRecipeDesc>('resource_growth_recipe_desc', ResourceGrowthRecipeDesc),
    'TerraformRecipeDesc': table<TerraformRecipeDesc>('terraform_recipe_desc', TerraformRecipeDesc),
    'ResourcePlacementRecipeDesc': table<ResourcePlacementRecipeDesc>('resource_placement_recipe_desc', ResourcePlacementRecipeDesc),
    'TravelerTaskKnowledgeRequirementDesc': table<TravelerTaskKnowledgeRequirementDesc>('traveler_task_knowledge_requirement_desc', TravelerTaskKnowledgeRequirementDesc),
    'AbilityCustomDesc': table<AbilityCustomDesc>('ability_custom_desc', AbilityCustomDesc),
    'AbilityUnlockDesc': table<AbilityUnlockDesc>('ability_unlock_desc', AbilityUnlockDesc),
    'SkillLevelKnowledgeDesc': table<SkillLevelKnowledgeDesc>('skill_level_knowledge_desc', SkillLevelKnowledgeDesc),
    'InteriorNetworkDesc': table<InteriorNetworkDesc>('interior_network_desc', InteriorNetworkDesc),
    'InteriorInstanceDesc': table<InteriorInstanceDesc>('interior_instance_desc', InteriorInstanceDesc),
    'InteriorSpawnDesc': table<InteriorSpawnDesc>('interior_spawn_desc', InteriorSpawnDesc),
    'InteriorSpawnRandomGroupDesc': table<InteriorSpawnRandomGroupDesc>('interior_spawn_random_group_desc', InteriorSpawnRandomGroupDesc),
    'CompendiumResourceBiomes': table<CompendiumResourceBiome>('compendium_resource_biomes', CompendiumResourceBiome),
    'CharacterStatDesc': table<CharacterStatDesc>('character_stat_desc', CharacterStatDesc)
};

/**
 * Server: loads every registered table into the isolate's store. Cheap once warm; failed tables are
 * logged and retried on the next request. `origin` is the request origin (e.g. https://brico.app).
 */
export async function preloadAllTablesServer(origin: string): Promise<void> {
    serverOrigin = origin;
    await Promise.all(allTables.map(t => t.load().catch(e => console.error(`[spacetime] failed to load ${t.name}:`, e))));
}

let clientPreload: Promise<void> | undefined;

/** Client: loads every registered table once. Awaited before hydration so the first render matches the server's HTML. */
export function preloadAllTablesClient(): Promise<void> {
    clientPreload ??= Promise.all(allTables.map(t => t.load())).then(() => {});
    return clientPreload;
}

/** True when every game table has finished loading, successfully or not. */
export function useGameDataReady(): Accessor<boolean> {
    const tables = Object.values(BitCraftTables);
    return createMemo(() => tablesReady(tables));
}

/** Loaded and total table counts, for the loading screen. */
export function useLoadingProgress(): Accessor<{ loaded: number; total: number }> {
    const tables = Object.values(BitCraftTables);
    return createMemo(() => loadProgress(tables));
}

/** True while any of `tables` is still loading. */
export function useTablesLoading(...tables: BitCraftTable<any>[]): Accessor<boolean> {
    return createMemo(() => tables.some(t => t.loading()));
}
