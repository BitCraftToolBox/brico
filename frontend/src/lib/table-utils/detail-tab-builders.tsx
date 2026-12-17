/**
 * Reusable Detail Tab Builders
 *
 * Provides factory functions for common recipe/relationship tabs
 * shared across multiple detail pages.
 */

import {
    AbilityCustomDesc,
    AbilityUnlockDesc,
    BuildingDesc,
    ClaimTechDesc,
    CollectibleDesc,
    ConstructionRecipeDesc,
    CraftingRecipeDesc,
    DeconstructionRecipeDesc,
    EnemyDesc,
    EquipmentDesc,
    ExtractionRecipeDesc,
    FoodDesc,
    ItemConversionRecipeDesc,
    ItemListDesc,
    ItemType,
    PavingTileDesc,
    PillarShapingDesc,
    PlaceableInteractionDesc,
    PlaceablePlacementDesc,
    ProspectingDesc,
    QuestChainDesc,
    ResourceDesc,
    ResourcePlacementRecipeDesc,
    SecondaryKnowledgeDesc,
    TerraformRecipeDesc,
    TravelerTaskDesc,
    TravelerTaskKnowledgeRequirementDesc,
    TravelerTradeOrderDesc
} from "@bctb/bindings/region/types";
import type {EdgeTable} from "@bctb/model/edges";
import type {MessageDescriptor} from "@lingui/core";
import {msg} from "@lingui/core/macro";
import {Plural, Trans} from "@lingui/solid/macro";
import {A, useNavigate} from "@solidjs/router";
import {createSignal, type JSX, Show} from "solid-js";
import {RelationshipTab, RelTable} from "~/components/shared/DetailPageLayout";
import {ProbabilisticItemStackArray} from "~/components/shared/ItemStacks";
import {buildPlaceableGraph, PlaceableGraph} from "~/components/shared/PlaceableGraph";
import {
    ConstructionRecipePanel,
    ConversionRecipePanel,
    CraftingRecipePanel,
    DeconstructionRecipePanel,
    EnemyDropPanel,
    ExtractionRecipePanel,
    FoodByproductPanel,
    InteractionPanel,
    ItemListPanel,
    PavingTilePanel,
    PillarShapingPanel,
    PlacementPanel,
    RecipeSelect,
    renderKnowledgeLockedItem,
    ResourceDepletionPanel,
    TravelerTaskPanel,
    TravelerTradePanel,
} from "~/components/shared/RecipeDisplay";
import {Button} from "~/components/ui/button";
import {BitCraftTables} from "~/lib/bitcraft-data";
import {
    AbilityLink,
    AchievementLink,
    BuildingLink,
    CargoLink,
    CollectibleLink,
    IconLink,
    IconSpan,
    ItemLink,
    ItemStackLink,
    KnowledgeLink,
    LinkedList,
    pageIcon,
    PlaceableLinkById,
    ProspectingLink,
    QuestChainLink,
    ResourceLink,
    SkillLinkById,
} from "~/lib/game-links";
import {i18n, trackUILocale} from "~/lib/i18n";
import {gameText} from "~/lib/labels";
import {getInteractionName, getPlacementName} from "~/lib/placeables";
import {
    AchievementRequirement,
    buildingForConstruction,
    getConstructionRecipeName,
    getConversionRecipeName,
    getCraftingRecipeName,
    getDeconstructionRecipeName,
    getExtractionRecipeName,
    getFoodItemName,
    getItemListName,
    getItemListSources,
    getPavingTileName,
    getPillarShapingName,
    getResourceDepletionName,
    getTravelerTaskName,
    getTravelerTradeName,
    ItemListSource,
    KnowledgeUsage,
    producesStack,
    resourceForExtraction,
} from "~/lib/relations";
import {fixFloat} from "~/lib/utils";

// ─── Individual Recipe Tab Builders ─────────────────────────────────

export function craftedFromTab(
    recipes: CraftingRecipeDesc[],
    showWhenEmpty: boolean = false
): RelationshipTab {
    return {
        id: "crafted-from",
        label: msg`Crafted From`,
        count: recipes.length,
        showWhenEmpty,
        content: () => (
            <RecipeSelect
                recipes={recipes}
                nameFor={getCraftingRecipeName}
                render={r => <CraftingRecipePanel recipe={r}/>}
                renderSelectItem={renderKnowledgeLockedItem}
            />
        ),
    };
}

export function craftsIntoTab(
    recipes: CraftingRecipeDesc[],
    showWhenEmpty: boolean = false
): RelationshipTab {
    return {
        id: "crafts-into",
        label: msg`Crafts Into`,
        count: recipes.length,
        showWhenEmpty,
        content: () => (
            <RecipeSelect
                recipes={recipes}
                nameFor={getCraftingRecipeName}
                render={r => <CraftingRecipePanel recipe={r}/>}
                renderSelectItem={renderKnowledgeLockedItem}
            />
        ),
    };
}

export function terraformDropsTab(
    recipes: TerraformRecipeDesc[],
    showWhenEmpty: boolean = false
): RelationshipTab {
    return {
        id: "terraforming",
        label: msg`Terraforming Drops`,
        count: recipes.length,
        showWhenEmpty,
        content: () => (
            <RelTable data={recipes} columns={[
                {header: msg`Elevation Difference`, cell: tr => (
                    <Button variant="ghost" class="w-full" as={A} href={`/database/terraforming/${tr.difference}`}>{tr.difference}</Button>
                )},
                {header: msg`Drops`, cell: tr => (
                    <Show when={tr.outputItemStacks?.length}>
                        <ProbabilisticItemStackArray stacks={tr.outputItemStacks!}/>
                    </Show>
                )}
            ]}/>
        )
    }
}

export function foodByproductsTab(
    yields: FoodDesc[],
    byproductOf: FoodDesc[],
): RelationshipTab {
    return {
        id: "food-byproducts",
        label: msg`Food Byproducts`,
        count: yields.length + byproductOf.length,
        showWhenEmpty: false,
        content: () => (
            <div class="space-y-4">
                <Show when={yields.length}>
                    <div>
                        <h4 class="text-sm text-muted-foreground mb-2"><Trans>Yields when eaten</Trans></h4>
                        <RecipeSelect
                            recipes={yields}
                            nameFor={getFoodItemName}
                            render={f => <FoodByproductPanel food={f}/>}
                        />
                    </div>
                </Show>
                <Show when={byproductOf.length}>
                    <div>
                        <h4 class="text-sm text-muted-foreground mb-2"><Trans>Byproduct of eating</Trans></h4>
                        <RecipeSelect
                            recipes={byproductOf}
                            nameFor={getFoodItemName}
                            render={f => <FoodByproductPanel food={f}/>}
                        />
                    </div>
                </Show>
            </div>
        ),
    };
}

export function extractionTab(
    drops: ExtractionRecipeDesc[],
    uses: ExtractionRecipeDesc[],
    showWhenEmpty: boolean = false,
    showItemListsIfEmpty: boolean = false,
): RelationshipTab {
    return {
        id: "extraction",
        label: msg`Extraction`,
        count: drops.length + uses.length,
        showWhenEmpty,
        content: () => (
            <div class="space-y-4">
                <Show when={drops.length}>
                    <div>
                        <h4 class="text-sm text-muted-foreground mb-2"><Trans>Dropped from</Trans></h4>
                        <RecipeSelect
                            recipes={drops}
                            nameFor={getExtractionRecipeName}
                            render={r => <ExtractionRecipePanel recipe={r} showItemListsIfEmpty={showItemListsIfEmpty}/>}
                        />
                    </div>
                </Show>
                <Show when={uses.length}>
                    <div>
                        <h4 class="text-sm text-muted-foreground mb-2"><Trans>Used in</Trans></h4>
                        <RecipeSelect
                            recipes={uses}
                            nameFor={getExtractionRecipeName}
                            render={r => <ExtractionRecipePanel recipe={r}/>}
                        />
                    </div>
                </Show>
            </div>
        ),
    };
}

export function depletionTab(
    extractionDrops: ExtractionRecipeDesc[],
    extractionUses: ExtractionRecipeDesc[],
    depletionSources: ResourceDesc[],
    showWhenEmpty: boolean = false
): RelationshipTab {
    return {
        id: "depletion",
        label: msg`Resource Depletion`,
        showWhenEmpty,
        count: (extractionDrops.length + extractionUses.length) ? 0 : depletionSources.length,
        content: () => (
            <RecipeSelect
                recipes={depletionSources}
                nameFor={getResourceDepletionName}
                render={r => <ResourceDepletionPanel resource={r}/>}
            />
        ),
    };
}

/**
 * Combined construction tab - groups construction and deconstruction together
 * with synchronized selection (selecting one auto-selects the matching deconstruction)
 */
export function constructionCombinedTab(
    constructsInto: ConstructionRecipeDesc[],
    deconstructedFrom: DeconstructionRecipeDesc[],
    usedInPaving: PavingTileDesc[],
    usedInPillarShaping: PillarShapingDesc[],
    showWhenEmpty: boolean = false
): RelationshipTab {
    return {
        id: "construction",
        label: msg`Construction`,
        count: constructsInto.length + deconstructedFrom.length + usedInPaving.length + usedInPillarShaping.length,
        showWhenEmpty,
        content: () => {
            const [conSelected, setConSelected] = createSignal<number>(0);
            const [deconSelected, setDeconSelected] = createSignal<number>(0);

            function onConSelected(cr: ConstructionRecipeDesc) {
                const match = deconstructedFrom.findIndex(dr => dr.consumedBuilding === cr.buildingDescriptionId);
                setDeconSelected(match);
            }

            function onDeconSelected(dr: DeconstructionRecipeDesc) {
                const match = constructsInto.findIndex(cr => cr.buildingDescriptionId === dr.consumedBuilding);
                setConSelected(match);
            }

            return (
                <div class="space-y-4">
                    <Show when={constructsInto.length}>
                        <div>
                            <h4 class="text-sm text-muted-foreground mb-2"><Trans>Builds into</Trans></h4>
                            <RecipeSelect
                                recipes={constructsInto}
                                nameFor={getConstructionRecipeName}
                                render={r => <ConstructionRecipePanel recipe={r}/>}
                                onSelect={onConSelected}
                                selectedIndex={conSelected}
                                renderSelectItem={renderKnowledgeLockedItem}
                            />
                        </div>
                    </Show>
                    <Show when={deconstructedFrom.length}>
                        <div>
                            <h4 class="text-sm text-muted-foreground mb-2"><Trans>Deconstruction returns</Trans></h4>
                            <RecipeSelect
                                recipes={deconstructedFrom.sort((a, b) => {
                                    const idxA = constructsInto.findIndex(cr => cr.buildingDescriptionId === a.consumedBuilding);
                                    const idxB = constructsInto.findIndex(cr => cr.buildingDescriptionId === b.consumedBuilding);
                                    return idxA - idxB;
                                })}
                                nameFor={getDeconstructionRecipeName}
                                render={r => <DeconstructionRecipePanel recipe={r}/>}
                                onSelect={onDeconSelected}
                                selectedIndex={deconSelected}
                            />
                        </div>
                    </Show>
                    <Show when={usedInPaving.length}>
                        <div>
                            <h4 class="text-sm text-muted-foreground mb-2"><Trans>Used in Paving</Trans></h4>
                            <RecipeSelect
                                recipes={usedInPaving}
                                nameFor={getPavingTileName}
                                render={r => <PavingTilePanel recipe={r}/>}
                                renderSelectItem={renderKnowledgeLockedItem}
                            />
                        </div>
                    </Show>
                    <Show when={usedInPillarShaping.length}>
                        <div>
                            <h4 class="text-sm text-muted-foreground mb-2"><Trans>Used in Pillar Shaping</Trans></h4>
                            <RecipeSelect
                                recipes={usedInPillarShaping}
                                nameFor={getPillarShapingName}
                                render={r => <PillarShapingPanel recipe={r}/>}
                                renderSelectItem={renderKnowledgeLockedItem}
                            />
                        </div>
                    </Show>
                </div>
            );
        },
    };
}

export function conversionTab(inputs: ItemConversionRecipeDesc[], outputs: ItemConversionRecipeDesc[]): RelationshipTab {
    return {
        id: "conversion",
        label: msg`Conversion`,
        count: inputs.length + outputs.length,
        showWhenEmpty: false,
        content: () => (
            <div class="space-y-4">
                <Show when={outputs.length}>
                    <div>
                        <h4 class="text-sm text-muted-foreground mb-2"><Trans>Converted from</Trans></h4>
                        <RecipeSelect
                            recipes={outputs}
                            nameFor={getConversionRecipeName}
                            render={r => <ConversionRecipePanel recipe={r}/>}
                        />
                    </div>
                </Show>
                <Show when={inputs.length}>
                    <div>
                        <h4 class="text-sm text-muted-foreground mb-2"><Trans>Converts into</Trans></h4>
                        <RecipeSelect
                            recipes={inputs}
                            nameFor={getConversionRecipeName}
                            render={r => <ConversionRecipePanel recipe={r}/>}
                        />
                    </div>
                </Show>
            </div>
        ),
    };
}

export function travelerTasksTab(taskRewards: TravelerTaskDesc[], taskRequires: TravelerTaskDesc[]): RelationshipTab {
    return {
        id: "traveler-task",
        label: msg`Traveler Tasks`,
        count: taskRequires.length + taskRewards.length,
        showWhenEmpty: false,
        content: () => (
            <div class="space-y-4">
                <Show when={taskRewards.length}>
                    <div>
                        <h4 class="text-sm text-muted-foreground mb-2"><Trans>Rewarded by</Trans></h4>
                        <RecipeSelect
                            recipes={taskRewards}
                            nameFor={getTravelerTaskName}
                            render={t => <TravelerTaskPanel task={t}/>}
                        />
                    </div>
                </Show>
                <Show when={taskRequires.length}>
                    <div>
                        <h4 class="text-sm text-muted-foreground mb-2"><Trans>Required for</Trans></h4>
                        <RecipeSelect
                            recipes={taskRequires}
                            nameFor={getTravelerTaskName}
                            render={t => <TravelerTaskPanel task={t}/>}
                        />
                    </div>
                </Show>
            </div>
        ),
    };
}

export function travelerTradesTab(tradeOffers: TravelerTradeOrderDesc[], tradeRequires: TravelerTradeOrderDesc[]): RelationshipTab {
    return {
        id: "traveler-trade",
        label: msg`Traveler Trades`,
        count: tradeRequires.length + tradeOffers.length,
        showWhenEmpty: false,
        content: () => (
            <div class="space-y-4">
                <Show when={tradeOffers.length}>
                    <div>
                        <h4 class="text-sm text-muted-foreground mb-2"><Trans>Offered by</Trans></h4>
                        <RecipeSelect
                            recipes={tradeOffers}
                            nameFor={getTravelerTradeName}
                            render={t => <TravelerTradePanel trade={t}/>}
                            renderSelectItem={renderKnowledgeLockedItem}
                        />
                    </div>
                </Show>
                <Show when={tradeRequires.length}>
                    <div>
                        <h4 class="text-sm text-muted-foreground mb-2"><Trans>Required for</Trans></h4>
                        <RecipeSelect
                            recipes={tradeRequires}
                            nameFor={getTravelerTradeName}
                            render={t => <TravelerTradePanel trade={t}/>}
                            renderSelectItem={renderKnowledgeLockedItem}
                        />
                    </div>
                </Show>
            </div>
        ),
    };
}

type ListWithSource = {list: ItemListDesc, source?: ItemListSource};

/** One entry per source of each list, so a list reachable several ways gets a panel for each. */
function listsBySource(lists: ItemListDesc[]): ListWithSource[] {
    return lists.flatMap((list): ListWithSource[] => {
        const sources = getItemListSources(list);
        return sources.length ? sources.map(source => ({list, source})) : [{list}];
    });
}

export function itemListsTab(recipes: ItemListDesc[]): RelationshipTab {
    return {
        id: "item-lists",
        label: msg`In Item Lists`,
        count: recipes.length,
        showWhenEmpty: false,
        content: () => (
            <RecipeSelect
                recipes={listsBySource(recipes)}
                nameFor={e => getItemListName(e.list)}
                render={e => <ItemListPanel list={e.list} source={e.source}/>}
            />
        ),
    };
}

export function itemListTab(list: ItemListDesc | undefined, showEmptyItemList: boolean = false): RelationshipTab {
    return {
        id: "item-list",
        label: msg`Item List Output`,
        count: list ? 1 : 0,
        showWhenEmpty: false,
        content: () => (
            <Show when={list} fallback={<h4 class="text-sm text-muted-foreground mb-2"><Trans>Item list missing</Trans></h4>}>
                <RecipeSelect
                    recipes={listsBySource([list!])}
                    nameFor={e => getItemListName(e.list)}
                    render={e => <ItemListPanel list={e.list} source={e.source} showEmptyItemList={showEmptyItemList}/>}
                />
            </Show>
        ),
    }
}

export function enemyDropsTab(enemies: EnemyDesc[]): RelationshipTab {
    return {
        id: "enemy-drops",
        label: msg`Enemy Drops`,
        count: enemies.length,
        showWhenEmpty: false,
        content: () => (
            <RecipeSelect
                recipes={enemies}
                nameFor={e => e.name}
                render={e => <EnemyDropPanel enemy={e}/>}
            />
        ),
    };
}

export function enemySpawnsTab(enemies: EnemyDesc[]): RelationshipTab {
    return {
        id: "enemies",
        label: msg`Spawns Enemies`,
        count: enemies.length,
        showWhenEmpty: false,
        content: () => (
            <RelTable<EnemyDesc>
                data={enemies}
                columns={[
                    {header: msg`Name`, cell: (row) => (
                            <IconLink href={`/database/creature/${row.enemyType}`} icon={pageIcon("Creatures")}>
                                {row.name}
                            </IconLink>
                        )},
                    {header: msg`Tier`, cell: (row) => <span>{row.tier}</span>},
                    {header: msg`Max Health`, cell: (row) => <span>{row.maxHealth}</span>},
                ]}
            />
        ),
    };
}
export function collectiblesTab(collectibles: CollectibleDesc[]) : RelationshipTab {
    return {
        id: "collectibles",
        label: msg`Collectibles`,
        count: collectibles.length,
        showWhenEmpty: false,
        content: () => (
            <RelTable<CollectibleDesc>
                data={collectibles}
                columns={[
                    {header: msg`Collectible`, cell: c => <CollectibleLink id={c.id} name={c.name}/>},
                ]}
            />
        ),
    }
}

/**
 * Buildings that burn this item as infrastructure fuel or leave it behind (directly or through an
 * item list, as `buildingsWithFuelOutput` finds them), one row per matching fuel entry.
 */
export function infrastructureFuelTab(itemId: number, itemType: string, buildings: BuildingDesc[]): RelationshipTab {
    const isOutput = producesStack(itemId, itemType);
    const rows = buildings.flatMap(building => (building.infrastructureFuels ?? [])
        .filter(f => (itemType === ItemType.Item.tag && f.itemId === itemId) || f.outputs.some(isOutput))
        .map(fuel => ({building, fuel})));
    return {
        id: "infrastructure-fuel",
        label: msg`Infrastructure Fuel`,
        count: rows.length,
        showWhenEmpty: false,
        content: () => (
            <RelTable<(typeof rows)[number]>
                data={rows}
                columns={[
                    {header: msg`Building`, cell: r => <BuildingLink id={r.building.id} name={r.building.name}/>},
                    {header: msg`Input`, cell: r => <ItemStackLink stack={{itemId: r.fuel.itemId, itemType: ItemType.Item, quantity: 1}}/>},
                    {header: msg`Output`, cell: r => <LinkedList>{r.fuel.outputs.map(s => <ItemStackLink stack={s}/>)}</LinkedList>},
                    {header: msg`Fuel`, cell: r => fixFloat(r.fuel.fuel)},
                ]}
            />
        ),
    };
}

/** Prospecting entries that require or consume this item/cargo, with how each uses it. */
export function prospectingUsesTab(itemId: number, itemType: string, entries: ProspectingDesc[]): RelationshipTab {
    const has = (stacks: {itemId: number; itemType: {tag: string}}[]) => stacks.some(s => s.itemId === itemId && s.itemType.tag === itemType);
    const usesOf = (p: ProspectingDesc): MessageDescriptor[] => [
        ...(has(p.requiredItemsToStart) ? [msg`Required to Start`] : []),
        ...(has(p.consumedItemsByAbilityTrigger) ? [msg`Consumed on Ability Use`] : []),
        ...(has(p.requiredItemsToInteractWithReward) ? [msg`Required for Reward`] : []),
    ];
    return {
        id: "prospecting",
        label: msg`Prospecting`,
        count: entries.length,
        showWhenEmpty: false,
        content: () => (
            <RelTable<ProspectingDesc>
                data={entries}
                columns={[
                    {header: msg`Prospecting`, cell: p => <ProspectingLink id={p.id} name={p.name} iconPath={p.iconAssetPath}/>},
                    {header: msg`Use`, cell: p => <span>{(trackUILocale(), usesOf(p).map(u => i18n._(u)).join(", "))}</span>},
                ]}
            />
        ),
    };
}

export function claimResearchTab(techs: ClaimTechDesc[]) : RelationshipTab {
    return {
        id: "claim-tech",
        label: gameText(msg`Claim Research`, "Research"),
        count: techs.length,
        showWhenEmpty: false,
        content: () => (
            <RelTable<ClaimTechDesc>
                data={techs}
                columns={[
                    {header: gameText(msg`Claim Research`, "Research"), cell: c => (
                        <IconLink href={`/database/claim-research/${c.id}`} icon={pageIcon("Claim Research")}>
                            {c.name}
                        </IconLink>
                    )},
                    {header: gameText(msg`Requires`, "Requires "), cell: c => (
                        <LinkedList>
                            {
                                c.input.map(is => <ItemStackLink stack={is}/>)
                                    .concat(c.suppliesCost > 0 ? [<IconSpan><Trans>Supplies</Trans> <span class="text-muted-foreground">×{c.suppliesCost}</span></IconSpan>] : [])
                            }
                        </LinkedList>
                    )}
                ]}
            />
        ),
    }
}

// ─── Single Recipe Tab Builders (for building page) ────────────

export function constructionCombinedSingleTab(
    constructionRecipe: ConstructionRecipeDesc | undefined,
    deconstructionRecipe: DeconstructionRecipeDesc | undefined,
): RelationshipTab {
    return {
        id: "construction",
        label: msg`Construction`,
        count: (constructionRecipe ? 1 : 0) + (deconstructionRecipe ? 1 : 0),
        content: () => (
            <div class="space-y-4">
                <Show when={constructionRecipe} fallback={<h4 class="text-sm text-muted-foreground mb-2"><Trans>No construction recipe</Trans></h4>}>{cr =>
                    <div>
                        <h4 class="text-sm text-muted-foreground mb-2"><Trans>Builds from</Trans></h4>
                        <ConstructionRecipePanel recipe={cr()}/>
                    </div>
                }</Show>
                <Show when={deconstructionRecipe} fallback={<h4 class="text-sm text-muted-foreground mb-2"><Trans>No deconstruction recipe</Trans></h4>}>{dr =>
                    <div>
                        <h4 class="text-sm text-muted-foreground mb-2"><Trans>Deconstruction returns</Trans></h4>
                        <DeconstructionRecipePanel recipe={dr()}/>
                    </div>
                }</Show>
            </div>
        ),
    };
}

// ─── Quest Relation Tab Builders ────────────────────────────────

export function questRequirementsTab(quests: QuestChainDesc[]): RelationshipTab {
    return {
        id: "quest-requirements",
        label: msg`Required for Quests`,
        count: quests.length,
        showWhenEmpty: false,
        content: () => (
            <RelTable<QuestChainDesc>
                data={quests}
                columns={[
                    {header: gameText(msg`Quest`), cell: q => <QuestChainLink id={q.id} name={q.name}/>},
                ]}
            />
        ),
    };
}

export function questRewardsTab(quests: QuestChainDesc[]): RelationshipTab {
    return {
        id: "quest-rewards",
        label: msg`Rewarded from Quests`,
        count: quests.length,
        showWhenEmpty: false,
        content: () => (
            <RelTable<QuestChainDesc>
                data={quests}
                columns={[
                    {header: gameText(msg`Quests`), cell: q => <QuestChainLink id={q.id} name={q.name}/>},
                ]}
            />
        ),
    };
}

// ─── Achievement Requirement Tab ─────────────────────────────────

const ACHIEVEMENT_REQUIREMENT_TYPE_LABELS: Record<AchievementRequirement["type"], MessageDescriptor> = {
    achievement: msg`Achievement`,
    skill: msg`Skill`,
    resource: msg`Discover Resource`,
    cargo: msg`Discover Cargo`,
    item: msg`Discover Item`,
    crafting: msg`Craft`,
    chunks: msg`Explore`,
};

function achievementRequirementTypeLabel(type: AchievementRequirement["type"]): string {
    trackUILocale();
    return i18n._(ACHIEVEMENT_REQUIREMENT_TYPE_LABELS[type]);
}

function achievementRequirementTarget(req: AchievementRequirement) {
    switch (req.type) {
        case "achievement":
            return <AchievementLink id={req.achievement.id} name={req.achievement.name}/>;
        case "skill":
            return (
                <span class="inline-flex items-baseline gap-1">
                    <SkillLinkById skillId={req.skillId}/> <span class="text-muted-foreground"><Trans>Lvl. {req.skillLevel}</Trans></span>
                </span>
            );
        case "resource":
            return <ResourceLink id={req.resource.id} name={req.resource.name}/>;
        case "cargo":
            return <CargoLink id={req.cargo.id} name={req.cargo.name}/>;
        case "item":
            return <ItemLink id={req.item.id} name={req.item.name}/>;
        case "crafting":
            return <span>{getCraftingRecipeName(req.recipe)}</span>;
        case "chunks":
            return req.pctChunksDiscovered
                ? <Trans>{fixFloat(req.pctChunksDiscovered)}% of chunks</Trans>
                : <Plural value={req.chunksDiscovered} one="# chunk" other="# chunks"/>;
    }
}

export function achievementRequirementsTab(requirements: AchievementRequirement[]): RelationshipTab {
    return {
        id: "requirements",
        label: gameText(msg`Requires`, "Requires "),
        count: requirements.length,
        showWhenEmpty: false,
        content: () => (
            <RelTable<AchievementRequirement>
                data={requirements}
                columns={[
                    {header: msg`Type`, cell: req => <span>{achievementRequirementTypeLabel(req.type)}</span>},
                    {header: msg`Requirement`, cell: achievementRequirementTarget},
                ]}
            />
        ),
    };
}

// ─── Placeable Tab Builders ─────────────────────────────────────

export function placeableGraphTab(
    placement: PlaceablePlacementDesc
): RelationshipTab {
    const navigate = useNavigate();
    return {
        id: "placeable-graph",
        label: msg`Placeable Graph`,
        content: () => {
            const data = buildPlaceableGraph(placement);
            return (
                <div class="h-[600px] flex flex-col">
                    <PlaceableGraph nodes={data.nodes} edges={data.edges} onNavigate={href => navigate(href)}/>
                </div>
            );
        }
    };
}

export function placeablePlacementTab(
    placements: PlaceablePlacementDesc[],
    showWhenEmpty: boolean = false,
): RelationshipTab {
    return {
        id: "placeable-placement",
        label: msg`Placeable Placement`,
        count: placements.length,
        showWhenEmpty,
        content: () => (
            <RecipeSelect
                recipes={placements}
                nameFor={getPlacementName}
                render={p => <PlacementPanel placement={p}/>}
                renderSelectItem={renderKnowledgeLockedItem}
            />
        ),
    };
}

export function placeableInteractionsTab(
    interactions: PlaceableInteractionDesc[],
    showWhenEmpty: boolean = false,
): RelationshipTab {
    return {
        id: "placeable-interactions",
        label: msg`Placeable Interactions`,
        count: interactions.length,
        showWhenEmpty,
        content: () => (
            <RecipeSelect
                recipes={interactions}
                nameFor={getInteractionName}
                render={ia => <InteractionPanel interaction={ia}/>}
                renderSelectItem={renderKnowledgeLockedItem}
            />
        ),
    };
}

/**
 * Combined interactions tab for a single placeable - separates interactions performed
 * on this placeable from interactions on other placeables that spawn this one on destroy
 */
export function placeableInteractionsCombinedTab(
    interactionsWith: PlaceableInteractionDesc[],
    interactionsResultingIn: PlaceableInteractionDesc[],
    showWhenEmpty: boolean = false,
): RelationshipTab {
    return {
        id: "interactions",
        label: msg`Interactions`,
        count: interactionsWith.length + interactionsResultingIn.length,
        showWhenEmpty,
        content: () => (
            <div class="space-y-4">
                <Show when={interactionsWith.length}>
                    <div>
                        <h4 class="text-sm text-muted-foreground mb-2"><Trans>Interact with this placeable</Trans></h4>
                        <RecipeSelect
                            recipes={interactionsWith}
                            nameFor={getInteractionName}
                            render={ia => <InteractionPanel interaction={ia}/>}
                        />
                    </div>
                </Show>
                <Show when={interactionsResultingIn.length}>
                    <div>
                        <h4 class="text-sm text-muted-foreground mb-2"><Trans>Result of other placeable interaction</Trans></h4>
                        <RecipeSelect
                            recipes={interactionsResultingIn}
                            nameFor={getInteractionName}
                            render={ia => <InteractionPanel interaction={ia}/>}
                        />
                    </div>
                </Show>
            </div>
        ),
    };
}

// ─── Knowledge Usage Tab ─────────────────────────────────────────

const KNOWLEDGE_USAGE_TYPE_LABELS: Partial<Record<EdgeTable, MessageDescriptor>> = {
    ability_unlock_desc: msg`Ability`,
    collectible_desc: msg`Collectible`,
    construction_recipe_desc: msg`Construction Recipe`,
    crafting_recipe_desc: msg`Crafting Recipe`,
    equipment_desc: msg`Equipment`,
    extraction_recipe_desc: msg`Extraction Recipe`,
    paving_tile_desc: msg`Paving Tile`,
    pillar_shaping_desc: msg`Pillar Shaping`,
    placeable_interaction_desc: msg`Placeable Interaction`,
    placeable_placement_desc: msg`Placeable Placement`,
    resource_placement_recipe_desc: msg`Resource Placement Recipe`,
    traveler_trade_order_desc: msg`Traveler Trade`,
    traveler_task_knowledge_requirement_desc: msg`Traveler Task`,
};

/** A table without a label shows its schema name, so a newly referencing table is still listed. */
function usageTypeLabel(table: EdgeTable): string {
    trackUILocale();
    const label = KNOWLEDGE_USAGE_TYPE_LABELS[table];
    return label ? i18n._(label) : table;
}

const KNOWLEDGE_USAGE_LINKS: Partial<Record<EdgeTable, (row: any) => JSX.Element>> = {
    ability_unlock_desc: (row: AbilityUnlockDesc) => {
        const abilityData = row.abilityData;
        switch (abilityData?.tag) {
            case "Custom": {
                const ability = BitCraftTables.AbilityCustomDesc.indexedBy("id")().get(abilityData.value);
                if (!ability) return <Trans>Unknown</Trans>;
                return <AbilityLink id={ability.id} name={ability.abilityName} iconPath={ability.iconPath}/>;
            }
            case "Prospecting": {
                const prospecting = BitCraftTables.ProspectingDesc.indexedBy("id")().get(abilityData.value);
                if (!prospecting) return <Trans>Unknown</Trans>;
                return <ProspectingLink id={prospecting.id} name={prospecting.name} iconPath={prospecting.iconAssetPath}/>;
            }
        }
        return <Trans>Unknown</Trans>;
    },
    collectible_desc: (row: CollectibleDesc) => <CollectibleLink id={row.id} name={row.name}/>,
    construction_recipe_desc: (row: ConstructionRecipeDesc) => {
        const building = buildingForConstruction(row);
        return building
            ? <BuildingLink id={building.id} name={building.name}/>
            : <span class="text-muted-foreground">Building #{row.buildingDescriptionId}</span>;
    },
    crafting_recipe_desc: (row: CraftingRecipeDesc) => {
        const stack = row.craftedItemStacks[0];
        const name = getCraftingRecipeName(row);
        if (!stack) return <span>{name}</span>;
        return stack.itemType.tag === ItemType.Cargo.tag
            ? <CargoLink id={stack.itemId} name={name}/>
            : <ItemLink id={stack.itemId} name={name}/>;
    },
    equipment_desc: (row: EquipmentDesc) => {
        const item = BitCraftTables.ItemDesc.indexedBy("id")().get(row.itemId);
        return <ItemLink id={row.itemId} name={item?.name}/>;
    },
    extraction_recipe_desc: (row: ExtractionRecipeDesc) => {
        const resource = resourceForExtraction(row);
        return resource
            ? <IconLink href={`/database/resource/${resource.id}`} icon={pageIcon("Resources")}>{getExtractionRecipeName(row)}</IconLink>
            : <span class="text-muted-foreground">{getExtractionRecipeName(row)}</span>;
    },
    paving_tile_desc: (row: PavingTileDesc) =>
        <IconLink href={`/database/paving/${row.id}`} icon={pageIcon("Paving")}>{row.name}</IconLink>,
    pillar_shaping_desc: (row: PillarShapingDesc) =>
        <IconLink href={`/database/pillar-shaping/${row.id}`} icon={pageIcon("Pillar Shaping")}>{row.name}</IconLink>,
    placeable_interaction_desc: (row: PlaceableInteractionDesc) => <PlaceableLinkById id={row.placeableId}/>,
    placeable_placement_desc: (row: PlaceablePlacementDesc) => <PlaceableLinkById id={row.placedPlaceableId}/>,
    resource_placement_recipe_desc: (row: ResourcePlacementRecipeDesc) => {
        const resource = BitCraftTables.ResourceDesc.indexedBy("id")().get(row.resourceDescriptionId);
        return <IconLink href={`/database/resource/${row.resourceDescriptionId}`} icon={pageIcon("Resources")}>{resource?.name ?? row.name}</IconLink>;
    },
    traveler_trade_order_desc: (row: TravelerTradeOrderDesc) =>
        <IconLink href={`/database/traveler-trade/${row.id}`} icon={pageIcon("Traveler Trades")}>{getTravelerTradeName(row)}</IconLink>,
    traveler_task_knowledge_requirement_desc: (row: TravelerTaskKnowledgeRequirementDesc) => {
        const task = BitCraftTables.TravelerTaskDesc.indexedBy("id")().get(row.travelerTaskId);
        const label = task ? getTravelerTaskName(task) : `Traveler Task #${row.travelerTaskId}`;
        return <IconLink href={`/database/traveler-task/${row.travelerTaskId}`} icon={pageIcon("Traveler Tasks")}>{label}</IconLink>;
    },
};

function knowledgeUsageLink(usage: KnowledgeUsage) {
    const link = KNOWLEDGE_USAGE_LINKS[usage.table];
    if (link) return link(usage.row);
    const name = typeof usage.row.name === "string" ? usage.row.name : `#${usage.row.id ?? "?"}`;
    return <span class="text-muted-foreground">{name}</span>;
}

export function knowledgeUsedByTab(usages: KnowledgeUsage[]): RelationshipTab {
    return {
        id: "used-by",
        label: msg`Used By`,
        count: usages.length,
        showWhenEmpty: false,
        content: () => (
            <RelTable<KnowledgeUsage>
                data={usages}
                columns={[
                    {header: msg`Type`, cell: usage => <span>{usageTypeLabel(usage.table)}</span>},
                    {header: msg`Used By`, cell: knowledgeUsageLink},
                ]}
            />
        ),
    };
}

export function knowledgeTab(knowledges: SecondaryKnowledgeDesc[]): RelationshipTab {
    return {
        id: "knowledge",
        label: msg`Knowledge`,
        count: knowledges.length,
        showWhenEmpty: false,
        content: () => (
            <RelTable<SecondaryKnowledgeDesc> data={knowledges} columns={[
                {header: msg`Knowledge`, cell: desc => <KnowledgeLink id={desc.id} name={desc.name}/>}
            ]}/>
        )
    }
}

export function abilitiesTab(abilities: AbilityCustomDesc[], showWhenEmpty: boolean = false): RelationshipTab {
    return {
        id: "abilities",
        label: msg`Abilities`,
        count: abilities.length,
        showWhenEmpty,
        content: () => (
            <RelTable data={abilities} columns={[
                {header: msg`Ability`, cell: a => <AbilityLink id={a.id} name={a.abilityName} iconPath={a.iconPath}/>},
            ]}/>
        ),
    };
}
