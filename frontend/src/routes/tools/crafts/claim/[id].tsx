/**
 * claim/[id].tsx — every building in one claim that has open crafts, addressed by the claim entity id.
 */
import type {BuildingDesc, BuildingTypeDesc} from "@brico/bitcraft-bindings/types";
import {msg} from "@lingui/core/macro";
import {Plural, Trans} from "@lingui/solid/macro";
import {A, useParams} from "@solidjs/router";
import {createComputed, createMemo, For, Show} from "solid-js";
import {createStore, reconcile} from "solid-js/store";
import MainLayout from "~/components/MainLayout";
import {ConnectionStatusBadge} from "~/components/shared/ConnectionStatusBadge";
import {Card, CardContent} from "~/components/ui/card";
import {BitCraftTables} from "~/lib/bitcraft-data";
import {craftEntriesFrom} from "~/lib/crafts/entries";
import {createClaimRelay} from "~/lib/crafts/relay";
import {breadcrumb} from "~/lib/game-links";
import {uiLocale} from "~/lib/i18n";
import {useLabel} from "~/lib/labels";

const BROWSE_HREF = "/tools/crafts/browse";

/** The claim entity id from the URL; `null` for anything but a plain non-negative integer. */
function parseClaimId(raw: string | undefined): bigint | null {
    if (!raw || !/^\d+$/.test(raw)) return null;
    try {
        return BigInt(raw);
    } catch {
        return null;
    }
}

interface BuildingSummary {
    /** Building entity id as a decimal string; `"0"` groups crafts the relay has no building for. */
    id: string;
    name: string;
    inProgress: number;
    complete: number;
}

interface BuildingGroup {
    /** Store key; `BuildingTypeDesc` id, or `0` for buildings without a resolved function type. */
    id: string;
    typeName: string;
    buildings: BuildingSummary[];
}

/** A building's type: its `Crafting`-category function type if it has one, else its first resolvable one. */
function buildingTypeOf(
    desc: BuildingDesc | undefined,
    types: ReadonlyMap<number, BuildingTypeDesc>,
): BuildingTypeDesc | undefined {
    const resolved = (desc?.functions ?? []).flatMap(fn => types.get(fn.functionType) ?? []);
    return resolved.find(type => type.category.tag === "Crafting") ?? resolved[0];
}

export default function ClaimCrafts() {
    const params = useParams();
    const label = useLabel();

    const claimId = createMemo(() => parseClaimId(params.id as string | undefined));
    const relay = createClaimRelay(claimId);

    const entries = createMemo(() => craftEntriesFrom(relay.snapshot()));

    const claimName = createMemo(() => entries().find(entry => entry.claimName)?.claimName ?? null);

    const grouped = createMemo((): BuildingGroup[] => {
        const buildingDescs = BitCraftTables.BuildingDesc.indexedBy("id")();
        const typeDescs = BitCraftTables.BuildingTypeDesc.indexedBy("id")();
        const groups = new Map<string, BuildingGroup>();
        const buildings = new Map<string, BuildingSummary>();
        for (const entry of entries()) {
            let building = buildings.get(entry.buildingEntityId);
            if (!building) {
                const desc = buildingDescs.get(entry.buildingDescId);
                building = {
                    id: entry.buildingEntityId,
                    name: desc?.name ?? `Building #${entry.buildingDescId}`,
                    inProgress: 0,
                    complete: 0,
                };
                buildings.set(entry.buildingEntityId, building);
                const type = buildingTypeOf(desc, typeDescs);
                const groupId = String(type?.id ?? 0);
                let group = groups.get(groupId);
                if (!group) {
                    group = {id: groupId, typeName: type?.name ?? "", buildings: []};
                    groups.set(groupId, group);
                }
                group.buildings.push(building);
            }
            if (entry.complete) building.complete++;
            else building.inProgress++;
        }
        const byName = (a: string, b: string) => a.localeCompare(b, uiLocale());
        for (const group of groups.values()) {
            group.buildings.sort((a, b) => byName(a.name, b.name) || byName(a.id, b.id));
        }
        // The untyped group sorts last.
        return [...groups.values()].sort((a, b) =>
            (a.id === "0" ? 1 : 0) - (b.id === "0" ? 1 : 0) || byName(a.typeName, b.typeName));
    });

    // Reconciled by `id` so a snapshot updates the existing rows in place; handing `For` fresh objects
    // each time would tear down and rebuild every card (and drop hover state) on every relay tick.
    const [groups, setGroups] = createStore<BuildingGroup[]>([]);
    createComputed(() => setGroups(reconcile(grouped(), {key: "id"})));

    const buildingCount = () => groups.reduce((sum, group) => sum + group.buildings.length, 0);

    const title = () => claimName() ?? label(msg`Claim`);

    return (
        <MainLayout
            title={title()}
            ownHeading
            description="Live BitCraft crafts across the buildings of a single claim."
            navTitle={breadcrumb(BROWSE_HREF)}
        >
            <div class="mx-auto max-w-4xl space-y-4 pb-8">
                <div class="flex flex-wrap items-center gap-3">
                    <div>
                        <h1 class="text-3xl font-bold text-foreground">{title()}</h1>
                        <Show when={entries().length > 0}>
                            <p class="text-muted-foreground">
                                <Plural value={entries().length} one="# open craft" other="# open crafts"/>
                                {" · "}
                                <Plural value={buildingCount()} one="# building" other="# buildings"/>
                            </p>
                        </Show>
                    </div>
                    <div class="ml-auto flex flex-row gap-2">
                        <ConnectionStatusBadge connections={[relay]}/>
                    </div>
                </div>

                <Show
                    when={groups.length > 0}
                    fallback={
                        <p class="text-muted-foreground">
                            <Show when={claimId() !== null} fallback={<Trans>That is not a claim id.</Trans>}>
                                <Show when={relay.ready()} fallback={<Trans>Loading crafts…</Trans>}>
                                    <Trans>No open crafts in this claim.</Trans>
                                </Show>
                            </Show>
                        </p>
                    }
                >
                    <For each={groups}>
                        {group => (
                            <section class="space-y-2">
                                <h2 class="text-xl font-semibold text-foreground">
                                    <Show when={group.id !== "0"} fallback={<Trans>Other</Trans>}>
                                        {group.typeName}
                                    </Show>
                                </h2>
                                <div class="grid gap-3 sm:grid-cols-2">
                                    <For each={group.buildings}>
                                        {building => (
                                            <Show when={building.id !== "0"} fallback={<BuildingCard building={building}/>}>
                                                <A href={`/tools/crafts/building/${building.id}`} class="block">
                                                    <BuildingCard building={building}/>
                                                </A>
                                            </Show>
                                        )}
                                    </For>
                                </div>
                            </section>
                        )}
                    </For>
                </Show>

                <p class="text-sm text-muted-foreground">
                    <A href={BROWSE_HREF} class="hover:underline">
                        <Trans>← Back to the craft browser</Trans>
                    </A>
                </p>
            </div>
        </MainLayout>
    );
}

function BuildingCard(props: {building: BuildingSummary}) {
    return (
        <Card class="h-full transition-colors hover:bg-muted/50">
            <CardContent class="flex flex-col gap-1 p-4">
                <span class="truncate font-medium">{props.building.name}</span>
                <span class="text-sm text-muted-foreground">
                    <Trans>{props.building.inProgress} in progress · {props.building.complete} ready to pickup</Trans>
                </span>
            </CardContent>
        </Card>
    );
}
