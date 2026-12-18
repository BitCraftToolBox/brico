import {ItemType} from "@bctb/bindings/region/types";
import {msg} from "@lingui/core/macro";
import {useParams} from "@solidjs/router";
import {createMemo, Show} from "solid-js";
import {lootTab} from "~/components/fun/BricoLootBox";
import {modelTab} from "~/components/model-viewer/model-tab";
import {DetailPageLayout} from "~/components/shared/DetailPageLayout";
import {CargoIcon} from "~/components/shared/GameIcon";
import {BitCraftTables, useTablesLoading} from "~/lib/bitcraft-data";
import {chatLink} from "~/lib/chat-links";
import {ogImageForAsset} from "~/lib/og-meta";
import {interactionsInvolvingItem, placementsConsumingItem} from "~/lib/placeables";
import {
    abilitiesInvolvingItem,
    buildingsWithFuelOutput,
    claimResearchRequiring,
    constructionRecipesConsuming,
    conversionRecipesConsuming,
    conversionRecipesProducing,
    craftingRecipesConsuming,
    craftingRecipesProducing,
    deconstructionRecipesProducing,
    extractionRecipesConsuming,
    pavingTilesConsuming,
    pillarShapingRecipesConsuming,
    prospectingRequiring,
    questsRequiringItem,
    questsRewardingItem,
    questsWithStageConditionItem,
    resourcesYielding,
    terraformRecipesDropping,
    travelerTasksRequiring,
    travelerTasksRewarding,
    travelerTradesOffering,
    travelerTradesRequiring,
} from "~/lib/relations";
import {useSettings} from "~/lib/settings";
import {
    abilitiesTab,
    claimResearchTab,
    constructionCombinedTab,
    conversionTab,
    craftedFromTab,
    craftsIntoTab,
    depletionTab,
    enemyDropsTab,
    extractionTab,
    infrastructureFuelTab,
    itemListsTab,
    knowledgeTab,
    placeableInteractionsTab,
    placeablePlacementTab,
    prospectingUsesTab,
    questRequirementsTab,
    questRewardsTab,
    terraformDropsTab,
    travelerTasksTab,
    travelerTradesTab,
} from "~/lib/table-utils/detail-tab-builders";
import {fixFloat, readableSeconds, undefinedIfZero} from "~/lib/utils";
import {questDropAugmentedLists} from "~/routes/database/item/[id]";

export default function CargoDetail() {
    const params = useParams();
    const isLoading = useTablesLoading(BitCraftTables.CargoDesc);
    const { easterEggs } = useSettings();
    const cargoIndex = BitCraftTables.CargoDesc.indexedBy("id");
    const knowledgeIndex = BitCraftTables.SecondaryKnowledgeDesc.indexedBy("id");
    const claimSupplyIndex = BitCraftTables.BuildingRepairsDesc.indexedBy("cargoId");

    const cargo = createMemo(() => {
        const id = parseInt(params.id as string ?? "", 10);
        if (isNaN(id)) return undefined;
        return cargoIndex().get(id);
    });

    const claimSupply = createMemo(() => {
        const c = cargo();
        if (!c) return undefined;
        return undefinedIfZero(claimSupplyIndex().get(c.id)?.repairValue);
    })

    const knowledge = createMemo(() => {
        const c = cargo();
        if (!c?.secondaryKnowledgeId) return [];
        const k = knowledgeIndex().get(c.secondaryKnowledgeId);
        return k ? [k] : [];
    });

    // ─── Per-type recipe/relationship finders ───────────────────

    const cargoType = ItemType.Cargo.tag;
    const cargoId = () => cargo()?.id;

    const craftedFrom = createMemo(() => cargoId() != null ? craftingRecipesProducing(cargoId()!, cargoType) : []);
    const craftsInto = createMemo(() => cargoId() != null ? craftingRecipesConsuming(cargoId()!, cargoType) : []);
    const terraformOutputs = createMemo(() => cargoId() != null ? terraformRecipesDropping(cargoId()!, cargoType) : []);
    const extractionUses = createMemo(() => cargoId() != null ? extractionRecipesConsuming(cargoId()!, cargoType) : []);
    const constructsInto = createMemo(() => cargoId() != null ? constructionRecipesConsuming(cargoId()!, cargoType) : []);
    const deconstructedFrom = createMemo(() => cargoId() != null ? deconstructionRecipesProducing(cargoId()!, cargoType) : []);
    const usedInPaving = createMemo(() => cargoId() != null ? pavingTilesConsuming(cargoId()!, cargoType) : []);
    const usedInPillarShaping = createMemo(() => cargoId() != null ? pillarShapingRecipesConsuming(cargoId()!, cargoType) : []);
    const conversionInputs = createMemo(() => cargoId() != null ? conversionRecipesConsuming(cargoId()!, cargoType) : []);
    const conversionOutputs = createMemo(() => cargoId() != null ? conversionRecipesProducing(cargoId()!, cargoType) : []);
    const taskRequires = createMemo(() => cargoId() != null ? travelerTasksRequiring(cargoId()!, cargoType) : []);
    const taskRewards = createMemo(() => cargoId() != null ? travelerTasksRewarding(cargoId()!, cargoType) : []);
    const tradeRequires = createMemo(() => cargoId() != null ? travelerTradesRequiring(cargoId()!, cargoType) : []);
    const tradeOffers = createMemo(() => cargoId() != null ? travelerTradesOffering(cargoId()!, cargoType) : []);
    const depletionSources = createMemo(() => cargoId() != null ? resourcesYielding(cargoId()!, cargoType) : []);
    const researchRequires = createMemo(() => cargoId() != null ? claimResearchRequiring(cargoId()!, cargoType) : []);
    const fuelBuildings = createMemo(() => cargoId() != null ? buildingsWithFuelOutput(cargoId()!, cargoType) : []);
    const prospectingUses = createMemo(() => cargoId() != null ? prospectingRequiring(cargoId()!, cargoType) : []);
    const {extractionDrops, enemyDrops, inItemLists} = questDropAugmentedLists(cargoId, cargoType);

    const questRequires = createMemo(() => {
        if (cargoId() == null) return [];
        const byReq = questsRequiringItem(cargoId()!, cargoType);
        const byCondition = questsWithStageConditionItem(cargoId()!, cargoType);
        const ids = new Set(byReq.map(q => q.id));
        return [...byReq, ...byCondition.filter(q => !ids.has(q.id))];
    });
    const questRewards = createMemo(() => cargoId() != null ? questsRewardingItem(cargoId()!, cargoType) : []);

    const placeablePlacements = createMemo(() => cargoId() != null ? placementsConsumingItem(cargoId()!, cargoType) : []);
    const placeableInteractions = createMemo(() => cargoId() != null ? interactionsInvolvingItem(cargoId()!, cargoType) : []);
    const abilities = createMemo(() => cargoId() != null ? abilitiesInvolvingItem(cargoId()!, cargoType) : []);

    return (
        <DetailPageLayout
            title={cargo()?.name ?? `Cargo #${params.id}`}
            breadcrumbHref="/database/cargo"
            loading={isLoading() && !cargo()}
            icon={<Show when={cargo()}>{(c) =>
                <CargoIcon cargo={c()} small={false} noInteract/>
            }</Show>}
            iconIsWide={true}
            name={cargo()?.name ?? "Cargo not found"}
            tier={cargo()?.tier}
            rarity={cargo()?.rarity?.tag}
            description={cargo()?.description}
            tag={cargo()?.tag}
            metaKind="cargo"
            metaImage={ogImageForAsset(cargo()?.iconAssetName)}
            details={[
                {label: msg`Supplies`, value: claimSupply()},
                {label: msg`Volume`, value: cargo()?.volume},
                {label: msg`Pick Up Time`, value: readableSeconds(cargo()?.pickUpTime)},
                {label: msg`Place Time`, value: readableSeconds(cargo()?.placeTime)},
                {label: msg`Movement Modifier`, value: cargo()?.movementModifier ? `${fixFloat(cargo()!.movementModifier)}x` : undefined},
                {label: msg`Blocks Path`, value: cargo()?.blocksPath ? true : undefined},
                {label: msg`Not Pickupable`, value: cargo()?.notPickupable ? true : undefined},
                //{label: "Despawn Time", value: readableSeconds(fixFloat(cargo()?.despawnTime))}, // game doesn't actually use this anymore, cargo are just DroppedItems now
                {label: msg`Can store in buildings`, value: cargo()?.cannotStoreInBuildings ? false : undefined},
                {label: msg`Can store in deployables`, value: cargo()?.cannotStoreInDeployables ? false : undefined},
                {label: msg`Can list on marketplace`, value: cargo()?.cannotListOnMarketplace ? false : undefined},
            ]}
            rawData={cargo()}
            spacetimeTable={BitCraftTables.CargoDesc.name}
            objectId={cargo()?.id}
            chatLink={chatLink("cargo", cargo()?.id)}
            tabs={!cargo() ? [] : [
                craftedFromTab(craftedFrom()),
                craftsIntoTab(craftsInto()),
                extractionTab(extractionDrops(), extractionUses()),
                depletionTab(extractionDrops(), extractionUses(), depletionSources()),
                enemyDropsTab(enemyDrops()),
                terraformDropsTab(terraformOutputs()),
                constructionCombinedTab(constructsInto(), deconstructedFrom(), usedInPaving(), usedInPillarShaping()),
                conversionTab(conversionInputs(), conversionOutputs()),
                travelerTasksTab(taskRewards(), taskRequires()),
                travelerTradesTab(tradeOffers(), tradeRequires()),
                questRequirementsTab(questRequires()),
                questRewardsTab(questRewards()),
                placeablePlacementTab(placeablePlacements()),
                placeableInteractionsTab(placeableInteractions()),
                abilitiesTab(abilities()),
                claimResearchTab(researchRequires()),
                infrastructureFuelTab(cargo()!.id, cargoType, fuelBuildings()),
                prospectingUsesTab(cargo()!.id, cargoType, prospectingUses()),
                itemListsTab(inItemLists()),
                knowledgeTab(knowledge()),
                modelTab(() => cargo() && {paths: [...new Set([cargo()!.modelAssetName, cargo()!.carriedModelAssetName])]}),
                ...(cargo()?.id === 92169812 && easterEggs() ? [lootTab()] : [])
            ]}
        />
    );
}
