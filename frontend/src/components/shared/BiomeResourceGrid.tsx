/**
 * Grid of the resources found in a biome: rows are extraction skills or resource tags (switchable),
 * columns are tiers. Rows with no resources are omitted; every tier column is always shown.
 */
import {ResourceDesc} from "@bctb/bindings/region/types";
import {sourceRow} from "@bctb/i18n";
import {Trans} from "@lingui/solid/macro";
import {createMemo, createSignal, For, Show} from "solid-js";
import {FontIcon} from "~/components/icons/font-icons";
import {ResourceIcon, TierIcon} from "~/components/shared/GameIcon";
import {Button} from "~/components/ui/button";
import {BitCraftTables} from "~/lib/bitcraft-data";
import {SKILL_ORDER} from "~/lib/crafts/options";
import {translateGameText} from "~/lib/game-text";
import {compareText} from "~/lib/i18n";
import {extractionRecipeForResource, resourcesInBiome} from "~/lib/relations";

type GridMode = "skill" | "tag";

/** Column key for every resource outside tiers 1-10; matches the tier `TierIcon` renders as untiered. */
const UNTIERED = -1;
/** Row key for resources whose extraction recipe has no skill requirement (or no recipe at all). */
const NO_SKILL = 0;

const TIERS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, UNTIERED];

const SKILL_RANK = new Map(SKILL_ORDER.map((id, index) => [id, index]));

const tierKey = (res: ResourceDesc) => res.tier >= 1 && res.tier <= 10 ? res.tier : UNTIERED;
const skillKey = (res: ResourceDesc) => extractionRecipeForResource(res.id)?.levelRequirements[0]?.skillId ?? NO_SKILL;

export function BiomeResourceGrid(props: { biomeType: number }) {
    const [mode, setMode] = createSignal<GridMode>("skill");
    const resources = createMemo(() => resourcesInBiome(props.biomeType));

    // Row keys are skill ids (number) or canonical English tags (string); cells are keyed `${row}:${tier}`.
    const grid = createMemo(() => {
        const byTag = mode() === "tag";
        const cells = new Map<string, ResourceDesc[]>();
        const rows = new Set<number | string>();
        for (const res of resources()) {
            const row = byTag ? sourceRow(res).tag : skillKey(res);
            const tier = tierKey(res);
            rows.add(row);
            const key = `${row}:${tier}`;
            const cell = cells.get(key);
            if (cell) cell.push(res);
            else cells.set(key, [res]);
        }
        for (const cell of cells.values()) cell.sort((a, b) => compareText(a.name, b.name));
        return {
            cells,
            rows: [...rows],
        };
    });

    const skills = BitCraftTables.SkillDesc.indexedBy("id");
    const rowSort = (a: number | string, b: number | string) => {
        if (typeof a === "string" || typeof b === "string") return compareText(translateGameText(String(a)), translateGameText(String(b)));
        if (a === NO_SKILL || b === NO_SKILL) return a === NO_SKILL ? 1 : -1;
        return (SKILL_RANK.get(a) ?? SKILL_RANK.size + a) - (SKILL_RANK.get(b) ?? SKILL_RANK.size + b);
    };
    const rows = createMemo(() => [...grid().rows].sort(rowSort));

    const RowLabel = (p: { row: number | string }) => {
        const skill = () => typeof p.row === "number" ? skills().get(p.row) : undefined;
        return (
            <Show when={typeof p.row === "string"} fallback={
                <Show when={skill()} fallback={<span class="text-muted-foreground">{p.row === NO_SKILL ? <Trans>None</Trans> : `#${p.row}`}</span>}>
                    {s => (
                        <div class="icon-text gap-1.5">
                            <Show when={s().iconAssetName}>{icon => <FontIcon codepoint={icon()} class="size-4"/>}</Show>
                            {s().name}
                        </div>
                    )}
                </Show>
            }>
                {translateGameText(p.row as string)}
            </Show>
        );
    };

    return (
        <div class="space-y-2">
            <div class="flex gap-1">
                <Button variant={mode() === "skill" ? "secondary" : "outline"} size="sm" onClick={() => setMode("skill")}>
                    <Trans>Skill</Trans>
                </Button>
                <Button variant={mode() === "tag" ? "secondary" : "outline"} size="sm" onClick={() => setMode("tag")}>
                    <Trans>Tag</Trans>
                </Button>
            </div>
            <div class="max-h-[90svh] overflow-auto rounded-md border">
                <table class="text-xs">
                    <thead class="sticky top-0 z-20 bg-background">
                        <tr class="h-8">
                            <th class="sticky left-0 z-20 bg-background p-1 text-center">
                                {mode() === "skill" ? <Trans>Skill</Trans> : <Trans>Tag</Trans>}
                            </th>
                            <For each={TIERS}>{tier => <th class="p-1"><TierIcon tier={tier}/></th>}</For>
                        </tr>
                    </thead>
                    <tbody>
                        <For each={rows()}>
                            {row => (
                                <tr>
                                    <td class="sticky left-0 z-10 whitespace-nowrap border border-input bg-background p-1 text-left font-medium">
                                        <RowLabel row={row}/>
                                    </td>
                                    <For each={TIERS}>
                                        {tier => (
                                            <td class="border border-input p-1 align-top">
                                                <div class="flex flex-wrap gap-1">
                                                    <For each={grid().cells.get(`${row}:${tier}`)}>
                                                        {res => <ResourceIcon res={res} small/>}
                                                    </For>
                                                </div>
                                            </td>
                                        )}
                                    </For>
                                </tr>
                            )}
                        </For>
                    </tbody>
                </table>
            </div>
        </div>
    );
}
