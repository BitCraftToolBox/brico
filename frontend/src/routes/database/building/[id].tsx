import {ItemType, ResourceDesc} from "@bctb/bindings/region/types";
import {sourceRow} from "@bctb/i18n";
import {msg, t} from "@lingui/core/macro";
import {useLingui} from "@lingui/solid";
import {Trans} from "@lingui/solid/macro";
import {useParams} from "@solidjs/router";
import {createMemo, Show} from "solid-js";

import {modelTab} from "~/components/model-viewer/model-tab";
import {DetailGroup, DetailPageLayout, DetailProperty, RelTable} from "~/components/shared/DetailPageLayout";
import {BuildingIcon} from "~/components/shared/GameIcon";
import {ItemStackArray, ItemStackIcon} from "~/components/shared/ItemStacks";
import {RecipeSelect, ResourceDepletionPanel} from "~/components/shared/RecipeDisplay";
import {Tooltip, TooltipContent, TooltipTrigger} from "~/components/ui/tooltip";
import {BitCraftTables, useTablesLoading} from "~/lib/bitcraft-data";
import {getBuildingTier} from "~/lib/bitcraft-utils";
import {chatLink} from "~/lib/chat-links";
import {BiomeLink, BuffLinkById, LinkedList, PlaceableLink, ResourceLink} from "~/lib/game-links";
import {trackUILocale} from "~/lib/i18n";
import {gateParts, wallRunParts} from "~/lib/models";
import {ogImageForAsset} from "~/lib/og-meta";
import {getInteractionName} from "~/lib/placeables";
import {constructionRecipeForBuilding, deconstructionRecipeForBuilding, interiorResourcesForBuilding, InteriorResourceSpawn, resourcesSpawningBuilding} from "~/lib/relations";
import {constructionCombinedSingleTab} from "~/lib/table-utils/detail-tab-builders";
import {fixFloat, readableSeconds, undefinedIfZero} from "~/lib/utils";

export default function BuildingDetail() {
    const {_} = useLingui();
    const params = useParams();
    const isLoading = useTablesLoading(BitCraftTables.BuildingDesc);
    const buildingIndex = BitCraftTables.BuildingDesc.indexedBy("id");
    const buildingTypeIndex = BitCraftTables.BuildingTypeDesc.indexedBy("id");
    const wallIndex = BitCraftTables.WallDesc.indexedBy("buildingId");
    const gateIndex = BitCraftTables.GateDesc.indexedBy("buildingId");
    const elevatorIndex = BitCraftTables.ElevatorDesc.indexedBy("buildingId");
    const floatingPlatformIndex = BitCraftTables.FloatingPlatformDesc.indexedBy("buildingId");
    const placeableInteractionIndex = BitCraftTables.PlaceableInteractionDesc.indexedBy("id");
    const buildingClaimIndex = BitCraftTables.BuildingClaimDesc.indexedBy("buildingId");

    const building = createMemo(() => {
        const id = parseInt(params.id as string ?? "", 10);
        if (isNaN(id)) return undefined;
        return buildingIndex().get(id);
    });

    const tier = createMemo(() => building() ? getBuildingTier(building()!) : undefined);

    const constructionRecipe = createMemo(() => {
        const b = building();
        if (!b) return undefined;
        return constructionRecipeForBuilding(b.id);
    });

    const deconstructionRecipe = createMemo(() => {
        const b = building();
        if (!b) return undefined;
        return deconstructionRecipeForBuilding(b.id);
    });

    // The game reads only one building_buff_desc per building (`activate_building_buff` reducer),
    // and game data has at most one each; its `buffs` list can grant several.
    const buildingBuffDescs = createMemo(() => {
        const b = building();
        const desc = b ? BitCraftTables.BuildingBuffDesc.indexedBy("buildingId")().get(b.id) : undefined;
        return desc ? [desc] : [];
    });

    const extractedFrom = createMemo(() => {
        const b = building();
        if (!b) return [];
        return resourcesSpawningBuilding(b.id);
    });

    const interiorResources = createMemo(() => {
        const b = building();
        return b ? interiorResourcesForBuilding(b.id) : [];
    });

    const buffCount = createMemo(() =>
        buildingBuffDescs().reduce((sum, b) => sum + b.buffs.length, 0)
    );

    // `tag` is a game concept here, not display text, so match the untranslated value.
    const empireCurrencyId = createMemo(() =>
        BitCraftTables.ItemDesc.get()?.find(i => sourceRow(i).tag === "Empire Currency")?.id
    );

    const floatingPlatform = createMemo(() => {
        const b = building();
        return b ? floatingPlatformIndex().get(b.id) : undefined;
    });

    const platformBiomes = createMemo(() => {
        const platform = floatingPlatform();
        if (!platform) return [];
        const ordinals = BitCraftTables.FloatingPlatformDesc.tagToOrdinal("allowedBiomes");
        const biomeIndex = BitCraftTables.BiomeDesc.indexedBy("biomeType", true)();
        return platform.allowedBiomes.map(biome => {
            const biomeType = ordinals.get(biome.tag);
            return {tag: biome.tag, biomeType, name: biomeType === undefined ? undefined : biomeIndex.get(biomeType)?.name};
        });
    });

    const infrastructureFuels = createMemo(() => building()?.infrastructureFuels ?? []);

    const infrastructureInteractions = createMemo(() => {
        const ids = building()?.infrastructurePlaceableInteractionIds ?? [];
        const interactions = placeableInteractionIndex();
        return ids.flatMap(id => {
            const interaction = interactions.get(id);
            return interaction ? [interaction] : [];
        });
    });

    const functionNames = createMemo(() => {
        const b = building();
        if (!b) return [];
        trackUILocale();
        const idx = buildingTypeIndex();
        return b.functions.map(f => {
            const bt = idx.get(f.functionType);
            const name = bt?.name ?? `#${f.functionType}`;
            const level = f.level;
            return t`${name} Lvl ${level}`;
        });
    });

    const detailGroups = createMemo((): DetailGroup[] => {
        const b = building();
        if (!b) return [];
        trackUILocale();
        const groups: DetailGroup[] = [];

        groups.push({
            properties: [
                {label: msg`Max Health`, value: b.maxHealth},
                {label: msg`Ignore Damage`, value: b.ignoreDamage ? true : undefined},
                {label: msg`Defense Level`, value: b.defenseLevel},
                {label: msg`Decay`, value: b.decay > 0 ? fixFloat(b.decay) : undefined},
                {label: msg`Maintenance`, value: undefinedIfZero(fixFloat(b.maintenance))},
                {label: msg`Light Radius`, value: undefinedIfZero(fixFloat(b.lightRadius))},
                {label: msg`Rested Buff Duration`, value: readableSeconds(undefinedIfZero(fixFloat(b.restedBuffDuration)))},
                {label: msg`Wilderness`, value: b.wilderness ? true : undefined},
                {label: msg`Unenterable`, value: b.unenterable ? true : undefined},
                {label: msg`Not Deconstructible`, value: b.notDeconstructible ? true : undefined},
                {label: msg`Destroy On Unclaim`, value: b.destroyOnUnclaim ? true : undefined},
            ],
        });

        const claimInfo = buildingClaimIndex().get(b.id);
        if (claimInfo) {
            groups.push({
                heading: msg`Claim`,
                properties: [
                    {label: msg`Radius`, value: claimInfo.radius},
                ]
            })
        }

        b.functions.forEach(f => {
            const bt = buildingTypeIndex().get(f.functionType);
            const funcName = bt?.name ?? `Function #${f.functionType}`;
            const funcProps: DetailProperty[] = [];
            if (f.craftingSlots > 0) funcProps.push({label: msg`Crafting Slots`, value: f.craftingSlots});
            if (f.refiningSlots > 0) funcProps.push({label: msg`Total Passive Slots`, value: f.refiningSlots});
            if ((f.craftingSlots > 0 && f.concurrentCraftsPerPlayer > 1) || f.refiningSlots > 0)
                funcProps.push({label: msg`Crafts per Player`, value: f.concurrentCraftsPerPlayer});
            if (f.storageSlots > 0) funcProps.push({label: msg`Storage Slots`, value: `${f.storageSlots} × ${f.itemSlotSize / 6000}`});
            if (f.cargoSlots > 0) funcProps.push({label: msg`Cargo Slots`, value: `${f.cargoSlots} × ${f.cargoSlotSize / 6000}`});
            if (f.tradeOrders > 0) funcProps.push({label: msg`Trade Orders`, value: f.tradeOrders});
            if (f.housingSlots > 0) funcProps.push({label: msg`Housing Slots`, value: f.housingSlots});
            if (f.housingIncome > 0) funcProps.push({label: msg`Housing Income`, value: () => (
                <Tooltip openOnTouchStart>
                    <TooltipTrigger class="decoration-dotted underline">
                        {f.housingIncome}
                    </TooltipTrigger>
                    <TooltipContent class="max-w-[90svw]">
                        <Trans>hex coin per day per occupied slot</Trans>
                    </TooltipContent>
                </Tooltip>
            )});
            if (f.terraform) funcProps.push({label: msg`Terraform`, value: true});

            if (funcProps.length > 0) {
                groups.push({heading: t`${funcName} Lvl ${f.level}`, properties: funcProps});
            }
        });

        const platform = floatingPlatform();
        if (platform) {
            groups.push({
                heading: t`Floating Platform`,
                properties: [
                    {label: msg`Max Water Depth`, value: platform.maxWaterDepth},
                    {label: msg`Supports Buildings`, value: platform.supportsBuildings},
                    {label: msg`Target Elevation`, value: platform.targetElevation},
                    {label: msg`Max per Player`, value: undefinedIfZero(platform.maxPerPlayer)},
                ],
            });
        }

        if (b.infrastructureRadius > 0) {
            groups.push({
                heading: t`Infrastructure`,
                properties: [
                    {label: msg`Radius`, value: b.infrastructureRadius},
                    {label: msg`Max Fuel`, value: undefinedIfZero(fixFloat(b.infrastructureMaxFuel))},
                    {label: msg`Fuel Drain per Hour`, value: undefinedIfZero(fixFloat(b.infrastructureFuelDrainPerHour))},
                    {label: msg`Fuel Label`, value: b.infrastructureFuelLabel || undefined},
                ],
            });
        }

        return groups;
    });

    return (
        <DetailPageLayout
            title={building()?.name ?? `Building #${params.id}`}
            breadcrumbHref="/database/building"
            breadcrumbTitle={msg`Structure`}
            loading={isLoading() && !building()}
            icon={<Show when={building()}>{(b) =>
                <BuildingIcon building={b()} small={false} noInteract/>
            }</Show>}
            name={building()?.name ?? "Building not found"}
            tier={tier()}
            tag={functionNames().length > 0 ? functionNames().join(", ") : undefined}
            description={building()?.description}
            metaKind="structure"
            metaImage={ogImageForAsset(building()?.iconAssetName)}
            details={detailGroups()}
            rawData={building()}
            spacetimeTable={BitCraftTables.BuildingDesc.name}
            objectId={building()?.id}
            chatLink={chatLink("build", building()?.id)}
            tabs={[
                constructionCombinedSingleTab(constructionRecipe(), deconstructionRecipe()),
                {
                    id: "buffs",
                    label: msg`Buffs`,
                    count: buffCount(),
                    showWhenEmpty: false,
                    content: () => {
                        return <RelTable
                            data={buildingBuffDescs()}
                            columns={[
                                {
                                    header: msg`Cost`,
                                    cell: row => (
                                        <Show when={row.empireCurrencyCost} fallback={<Trans>None</Trans>}>
                                            <Show when={empireCurrencyId()}>{id => (
                                                <ItemStackIcon
                                                    stack={{itemId: id(), quantity: row.empireCurrencyCost, itemType: ItemType.Item as any, durability: undefined}}
                                                    small showName
                                                />
                                            )}</Show>
                                        </Show>
                                    ),
                                },
                                {
                                    header: msg`Buffs`,
                                    cell: row => <LinkedList>
                                        {row.buffs.map(e => (
                                            <BuffLinkById buffId={e.buffId} duration={e.duration}/>
                                        ))}
                                    </LinkedList>,
                                },
                            ]}
                        />;
                    },
                },
                {
                    id: "extracted-from",
                    label: msg`Extracted from`,
                    count: extractedFrom().length,
                    showWhenEmpty: false,
                    content: () => (
                        <RecipeSelect<ResourceDesc>
                            recipes={extractedFrom()}
                            nameFor={r => r.name}
                            render={r => <ResourceDepletionPanel resource={r}/>}
                        />
                    ),
                },
                {
                    id: "interior-spawns",
                    label: msg`Interior Spawns`,
                    count: interiorResources().length,
                    showWhenEmpty: false,
                    content: () => (
                        <RelTable<InteriorResourceSpawn>
                            data={interiorResources()}
                            columns={[
                                {header: msg`Resource`, cell: row => <ResourceLink id={row.resource.id} name={row.resource.name}/>},
                                {header: msg`Spawn Points`, cell: row => row.spawnPoints},
                            ]}
                        />
                    ),
                },
                {
                    id: "platform-biomes",
                    label: msg`Allowed Biomes`,
                    count: platformBiomes().length,
                    showWhenEmpty: false,
                    content: () => (
                        <LinkedList>
                            {platformBiomes().map(b => b.biomeType === undefined
                                ? b.tag
                                : <BiomeLink biomeType={b.biomeType} name={b.name}/>)}
                        </LinkedList>
                    ),
                },
                {
                    id: "infrastructure-fuels",
                    label: msg`Fuels`,
                    count: infrastructureFuels().length,
                    showWhenEmpty: false,
                    content: () => (
                        <RelTable
                            data={infrastructureFuels()}
                            columns={[
                                {header: msg`Input`, cell: row => (
                                    <ItemStackArray
                                        stacks={[{itemId: row.itemId, quantity: 1, itemType: ItemType.Item as any, durability: undefined}]}
                                    />
                                )},
                                {
                                    header: msg`Output`,
                                    cell: row => <ItemStackArray stacks={row.outputs}/>
                                },
                                {header: msg`Fuel`, cell: row => fixFloat(row.fuel)},
                            ]}
                        />
                    ),
                },
                {
                    id: "infrastructure-interactions",
                    label: msg`Interactions`,
                    count: infrastructureInteractions().length,
                    showWhenEmpty: false,
                    content: () => (
                        <RelTable
                            data={infrastructureInteractions()}
                            columns={[
                                {
                                    header: msg`Interaction`,
                                    cell: row => <PlaceableLink id={row.placeableId} name={getInteractionName(row)}/>,
                                },
                            ]}
                        />
                    ),
                },
                modelTab(() => {
                    const b = building();
                    if (!b) return undefined;
                    // A wall building's own model is empty; the wall is its posts and sections.
                    const wall = wallIndex().get(b.id);
                    if (wall) {
                        return {options: [
                            {parts: wallRunParts({largePost: wall.largePostAssetName, smallPost: wall.smallPostAssetName, sections: wall.wallAssetNames})},
                        ]};
                    }
                    const gate = gateIndex().get(b.id);
                    if (gate) {
                        return {options: [
                            {parts: gateParts({
                                model: b.modelAssetName,
                                smallPost: gate.smallPostAssetName,
                                walkableX: b.footprint.filter(f => f.footprintType.tag === "Walkable").map(f => f.x),
                                hitboxX: b.footprint.filter(f => f.footprintType.tag === "Hitbox").map(f => f.x),
                            })},
                        ]};
                    }
                    const elevator = elevatorIndex().get(b.id);
                    if (elevator) {
                        // The building's own model is empty; the elevator is its three parts.
                        return {
                            options: [
                                {label: _(msg`Basket`), parts: [{id: "model", path: elevator.basketAddress}]},
                                {label: _(msg`Top platform`), parts: [{id: "model", path: elevator.topPlatformAddress}]},
                                {label: _(msg`Bottom platform`), parts: [{id: "model", path: elevator.bottomPlatformAddress}]},
                            ],
                        };
                    }
                    return {paths: [b.modelAssetName]};
                }),
            ]}
        />
    );
}

