import {BiomeDesc, ProspectingDesc} from "@brico/bitcraft-bindings/types";
import {msg} from "@lingui/core/macro";
import {Trans} from "@lingui/solid/macro";
import {useParams} from "@solidjs/router";
import {createMemo, For, Show} from "solid-js";
import {lootTab} from "~/components/fun/BricoLootBox";
import {FontIcon} from "~/components/icons/font-icons";
import {modelTab} from "~/components/model-viewer/model-tab";
import {DetailPageLayout, RelTable} from "~/components/shared/DetailPageLayout";
import {ResourceIcon} from "~/components/shared/GameIcon";
import {ExtractionRecipePanel, RecipeSelect, ResourceDepletionPanel, ResourceGrowthPanel} from "~/components/shared/RecipeDisplay";
import {BitCraftTables, useTablesLoading} from "~/lib/bitcraft-data";
import {chatLink} from "~/lib/chat-links";
import {BiomeLink, BuildingLink, IconLink} from "~/lib/game-links";
import {ogImageForAsset} from "~/lib/og-meta";
import {prospectingForResource} from "~/lib/recipe-stats";
import {
    biomesForResource,
    enemiesForResource,
    extractionRecipeForResource,
    interiorBuildingsForResource,
    InteriorResourceSpawn,
    resourceGrowthFrom,
    resourceGrowthInto,
    resourcesYieldingResource
} from "~/lib/relations";
import {useSettings} from "~/lib/settings";
import {enemySpawnsTab} from "~/lib/table-utils/detail-tab-builders.tsx";
import {readableSeconds} from "~/lib/utils";

export default function ResourceDetail() {
    const params = useParams();
    const { easterEggs } = useSettings();
    const isLoading = useTablesLoading(BitCraftTables.ResourceDesc, BitCraftTables.CompendiumResourceBiomes, BitCraftTables.BiomeDesc);
    const resourceIndex = BitCraftTables.ResourceDesc.indexedBy("id");

    const resource = createMemo(() => {
        const id = parseInt(params.id as string ?? "", 10);
        if (isNaN(id)) return undefined;
        return resourceIndex().get(id);
    });

    const extractionRecipe = createMemo(() => {
        const r = resource();
        if (!r) return undefined;
        return extractionRecipeForResource(r.id);
    });

    const enemies = createMemo(() => {
        const r = resource();
        if (!r) return [];
        return enemiesForResource(r);
    });

    const prospecting = createMemo(() => {
       const r = resource();
       if (!r) return [];
       return prospectingForResource(r.id);
    });

    const biomes = createMemo(() => resource() ? biomesForResource(resource()!.id) : []);
    const interiorBuildings = createMemo(() => resource() ? interiorBuildingsForResource(resource()!.id) : []);

    const hasDepletion = createMemo(() => (resource()?.onDestroyYield?.length ?? 0) > 0);
    const hasDepletionResource = createMemo(() => (resource()?.onDestroyYieldResourceId ?? 0) > 0);
    const hasDepletionBuildings = createMemo(() => (resource()?.onDestroyBuildingOutcomes?.length ?? 0) > 0);
    const yieldedByResource = createMemo(() => resource() ? resourcesYieldingResource(resource()!.id) : [])

    const growthInto = createMemo(() => resource() ? resourceGrowthInto(resource()!.id) : undefined);
    const growthFrom = createMemo(() => {
        const r = resource();
        if (!r) return undefined;
        const descs = resourceGrowthFrom(r.id);
        return descs?.sort((a, b) => a.time[0] - b.time[0])
    });

    const details = createMemo(() => {
        const r = resource();
        if (!r) return undefined;
        return [
            {
                properties: [
                    {label: msg`Max Health`, value: r.maxHealth},
                    {label: msg`Ignores Damage`, value: r.ignoreDamage ? true : undefined},
                    {label: msg`Show Time Left`, value: r.showTimeLeft ? true : undefined},
                    {label: msg`Flattenable`, value: r.flattenable ? true : undefined},
                    {label: msg`Compendium Entry`, value: !r.compendiumEntry ? false : undefined},
                ]
            },
            {
                heading: msg`Resource Spawning`,
                properties: [
                    {label: msg`Despawn Time`, value: r.despawnTime ? `${readableSeconds(r.despawnTime)}` : undefined},
                    {label: msg`Scheduled Respawn`, value: r.scheduledRespawnTime ? `${readableSeconds(r.scheduledRespawnTime)}` : undefined},
                    {label: msg`Not Respawning`, value: r.notRespawning ? true : undefined},
                    {label: msg`Spawn Priority`, value: r.spawnPriority},
                    ...(r.spawnsOnLand ? [{label: msg`Land Elevation`, value: `${r.landElevationMin}-${r.landElevationMax}`}] : []),
                    ...(r.spawnsInWater ? [{label: msg`Water Depth`, value: `${r.waterDepthMin}-${r.waterDepthMax}`}] : []),
                ]
            }
        ]
    });

    return (
        <DetailPageLayout
            title={resource()?.name ?? `Resource #${params.id}`}
            breadcrumbHref="/database/resource"
            loading={isLoading() && !resource()}
            icon={<Show when={resource()}>{r =>
                <ResourceIcon res={r()} small={false} noInteract/>
            }</Show>}
            name={resource()?.name ?? "Resource not found"}
            tier={resource()?.tier}
            rarity={resource()?.rarity?.tag}
            description={resource()?.description}
            tag={resource()?.tag}
            metaKind="resource"
            metaImage={ogImageForAsset(resource()?.iconAssetName)}
            details={details()}
            rawData={resource()}
            spacetimeTable={BitCraftTables.ResourceDesc.spacetimeName}
            objectId={resource()?.id}
            chatLink={chatLink("res", resource()?.id)}
            tabs={[
                {
                    id: "extraction",
                    label: msg`Extraction`,
                    count: extractionRecipe() ? 1 : 0,
                    content: () => <Show when={extractionRecipe()}>
                        {r => <ExtractionRecipePanel recipe={r()}/>}
                    </Show>,
                },
                {
                    id: "depletion",
                    label: msg`Depletion Drops`,
                    count: extractionRecipe() ? 0 : (resource()?.onDestroyYield?.length ?? 0) + (resource()?.onDestroyYieldResourceId ? 1 : 0) + (resource()?.onDestroyBuildingOutcomes?.length ?? 0),
                    showWhenEmpty: false,
                    content: () => <Show when={resource() && (hasDepletion() || hasDepletionResource() || hasDepletionBuildings())}>
                        <ResourceDepletionPanel resource={resource()!}/>
                    </Show>,
                },
                {
                    id: "from-depletion",
                    label: msg`Spawned from Resource`,
                    count: yieldedByResource()?.length ?? 0,
                    showWhenEmpty: false,
                    content: () => (
                        <div class="flex flex-col gap-4">
                            <For each={yieldedByResource()}>
                                {r => <ResourceDepletionPanel resource={r}/>}
                            </For>
                        </div>
                    )
                },
                {
                  id: "growth",
                  label: msg`Timed Growth`,
                  count: (growthFrom() ? 1 : 0) + (growthInto() ? 1 : 0),
                  showWhenEmpty: false,
                  content: () => (
                      <div class="space-y-4">
                          <Show when={growthFrom()}>{growthDescs =>
                              <div>
                                  <h4 class="text-sm text-muted-foreground mb-2"><Trans>Grows From</Trans></h4>
                                  <RecipeSelect
                                      recipes={growthDescs()}
                                      nameFor={gd => resourceIndex().get(gd.resourceId)?.name ?? "Resource #" + gd.resourceId}
                                      render={gd => <ResourceGrowthPanel growth={gd}/>}
                                  />
                              </div>
                          }</Show>
                          <Show when={growthInto()}>{growthDesc =>
                              <div>
                                  <h4 class="text-sm text-muted-foreground mb-2"><Trans>Grows Into</Trans></h4>
                                  <ResourceGrowthPanel growth={growthDesc()}/>
                              </div>
                          }</Show>
                      </div>
                  )
                },
                {
                    id: "prospecting",
                    label: msg`Spawned from Prospecting`,
                    count: prospecting().length,
                    showWhenEmpty: false,
                    content: () => (
                        <RelTable<ProspectingDesc>
                            data={prospecting()}
                            columns={[
                                {header: msg`Name`, cell: (row) => (
                                    <IconLink href={`/database/prospecting/${row.id}`} icon={<FontIcon codepoint={row.iconAssetPath} class="size-4 inline"/>}>
                                        {row.name}
                                    </IconLink>
                                )},
                                {header: msg`Description`, cell: (row) => <span class="text-muted-foreground text-xs">{row.description}</span>},
                            ]}
                        />
                    ),
                },
                {
                    id: "biomes",
                    label: msg`Biomes`,
                    count: biomes().length,
                    showWhenEmpty: false,
                    content: () => (
                        <RelTable<BiomeDesc>
                            data={biomes()}
                            columns={[
                                {header: msg`Name`, cell: (row) => <BiomeLink biomeType={row.biomeType} name={row.name}/>},
                                {header: msg`Description`, cell: (row) => <span class="text-muted-foreground text-xs">{row.description}</span>},
                            ]}
                        />
                    ),
                },
                {
                    id: "found-in",
                    label: msg`Found in`,
                    count: interiorBuildings().length,
                    showWhenEmpty: false,
                    content: () => (
                        <RelTable<InteriorResourceSpawn>
                            data={interiorBuildings()}
                            columns={[
                                {header: msg`Building`, cell: row => <BuildingLink id={row.building.id} name={row.building.name}/>},
                                {header: msg`Spawn Points`, cell: row => row.spawnPoints},
                            ]}
                        />
                    ),
                },
                enemySpawnsTab(enemies()),
                modelTab(() => resource() && {paths: [resource()!.modelAssetName]}),
                ...(resource()?.id === 1702339460 && easterEggs() ? [lootTab()] : [])
            ]}
        />
    );
}

