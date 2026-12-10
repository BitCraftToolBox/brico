import {ProspectingDesc} from "@brico/bitcraft-bindings/types";
import {msg} from "@lingui/core/macro";
import {useParams} from "@solidjs/router";
import {createMemo, Show} from "solid-js";
import {BiomeResourceGrid} from "~/components/shared/BiomeResourceGrid";
import {DetailPageLayout, RelTable} from "~/components/shared/DetailPageLayout";
import {BitCraftTables, useTablesLoading} from "~/lib/bitcraft-data";
import {ProspectingLink} from "~/lib/game-links";
import {ogImageForPage} from "~/lib/og-meta";
import {prospectingForBiome, resourcesInBiome} from "~/lib/relations";

export default function BiomeDetail() {
    const params = useParams();
    const isLoading = useTablesLoading(BitCraftTables.BiomeDesc, BitCraftTables.CompendiumResourceBiomes, BitCraftTables.ResourceDesc, BitCraftTables.ExtractionRecipeDesc, BitCraftTables.SkillDesc);
    const index = BitCraftTables.BiomeDesc.indexedBy("biomeType", true);

    const biome = createMemo(() => {
        const id = parseInt(params.id as string ?? "", 10);
        if (isNaN(id)) return undefined;
        return index().get(id);
    });

    const prospectingEntries = createMemo(() => {
        const b = biome();
        if (!b) return [];
        return prospectingForBiome(b.biomeType);
    });

    const resourceCount = createMemo(() => {
        const b = biome();
        return b ? resourcesInBiome(b.biomeType).length : 0;
    });

    return (
        <DetailPageLayout
            title={biome()?.name ?? `Biome #${params.id}`}
            breadcrumbHref="/database/biome"
            loading={isLoading() && !biome()}
            name={biome()?.name ?? "Biome not found"}
            description={biome()?.description}
            metaKind="biome"
            metaImage={ogImageForPage("Biomes")}
            details={[
                {label: msg`Hazard`, value: biome()?.hazardLevel},
                {label: msg`Disallow Player Build`, value: biome()?.disallowPlayerBuild},
            ]}
            rawData={biome()}
            spacetimeTable={BitCraftTables.BiomeDesc.spacetimeName}
            objectId={biome()?.biomeType}
            tabs={[
                {
                    id: "resources", label: msg`Resources`, count: resourceCount(), showWhenEmpty: false,
                    content: () => <Show when={biome()}>{b => <BiomeResourceGrid biomeType={b().biomeType}/>}</Show>,
                },
                {
                    id: "prospecting", label: msg`Prospecting`, count: prospectingEntries().length,
                    content: () => (
                        <RelTable<ProspectingDesc>
                            data={prospectingEntries()}
                            columns={[
                                {header: msg`Name`, cell: (row) => (
                                    <ProspectingLink id={row.id} name={row.name} iconPath={row.iconAssetPath}/>
                                )},
                                {header: msg`Description`, cell: (row) => <span class="text-muted-foreground text-xs">{row.description}</span>},
                            ]}
                        />
                    ),
                },
            ]}
        />
    );
}
