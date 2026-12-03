import {msg} from "@lingui/core/macro";
import {useLingui} from "@lingui/solid";
import {Trans} from "@lingui/solid/macro";
import {throttle} from "@solid-primitives/scheduled"
import {useLocation} from "@solidjs/router";
import type {Table} from "@tanstack/solid-table"

import {TbOutlineClipboardCheck as IconClipboardCheck, TbOutlineLink as IconLink, TbOutlineX as IconX} from "solid-icons/tb"
import {createSignal, For, onCleanup, Show} from "solid-js";
import {Button} from "~/components/ui/button"
import {TextField, TextFieldInput} from "~/components/ui/text-field"
import {useSettings} from "~/lib/settings";
import {ensurePagesVisible} from "~/lib/utils";

import {TableFacetedFilter, TableFacetedFilterProps} from "./table-faceted-filter"
import {TableViewOptions} from "./table-view-options"

type DataTableToolbarProps<TData> = {
    table: Table<TData>
    filters?: TableFacetedFilterProps<TData>[]
    /** Whether the table has a search box. */
    searchable: boolean
    /** The committed search text (the table's global filter state holds the matching ids, not the text). */
    query: string
}

export function TableToolbar<TData>(props: DataTableToolbarProps<TData>) {
    const { tablePageSize } = useSettings();
    const {_} = useLingui();
    const isFiltered = () => props.table.getState().columnFilters.length > 0
        || props.query
        || props.table.getState().sorting.length > 0 && (props.table.getState().sorting.length !== 1 || props.table.getState().sorting[0].id !== "pk");

    const [currentSearch, setCurrentSearch] = createSignal<string>(props.query || "");

    // Leading throttled global filter setter (fires immediately, then throttles to 300ms)
    const throttledSetGlobalFilter = throttle((value: string) => {
        props.table.setGlobalFilter(value);
        ensurePagesVisible(props.table);
    }, 300);

    onCleanup(() => {
        throttledSetGlobalFilter.clear();
    });

    const resetAllFilters = () => {
        setCurrentSearch("");
        throttledSetGlobalFilter.clear();
        props.table.setGlobalFilter("");
        props.table.resetColumnFilters();
        props.table.resetSorting();
        props.table.setPageSize(tablePageSize());
        ensurePagesVisible(props.table);
    }

    function setFilter(value: string) {
        setCurrentSearch(value);
        if (!value) {
            throttledSetGlobalFilter.clear();
            props.table.setGlobalFilter("");
            return;
        }
        throttledSetGlobalFilter(value);
    }

    function handleKeyDown(e: KeyboardEvent) {
        if (e.key === "Escape") {
            if (currentSearch()) {
                setCurrentSearch("");
                throttledSetGlobalFilter.clear();
                props.table.setGlobalFilter("");
                return;
            } else if (isFiltered()) {
                resetAllFilters();
                return;
            } else {
                if (e.target instanceof HTMLInputElement) {
                    e.target.blur();
                }
            }
        }
        if (e.key !== "Enter") return;
        const value = currentSearch() ?? "";
        if (value) throttledSetGlobalFilter(value);
    }

    const [filtersSaved, setFiltersSaved] = createSignal(false);
    const current = useLocation();
    function saveFilters() {
        const params = new URLSearchParams();

        if (props.query) params.set("q", props.query);

        for (const [index, columnSort] of props.table.getState().sorting.entries()) {
            // Persist explicit sort priority order for stable multi-sort restoration
            params.set(`sort.${index}.id`, columnSort.id);
            params.set(`sort.${index}.dir`, columnSort.desc ? "desc" : "asc");
        }

        for (const {id, value} of props.table.getState().columnFilters) {
            let filterOpts = props.filters?.find(f => f.column?.id === id);
            if (!filterOpts) continue;
            if (filterOpts.type === "value" || filterOpts.type === "bool") {
                // value-based (multi-select) — each selected value is a separate param
                for (const v of value as unknown[]) {
                    params.append(id, String(v));
                }
            } else if (filterOpts.type === "range") {
                // number range — stored as [min, max] tuple but keyed as .min / .max
                const [min, max] = value as [number, number];
                params.set(`${id}.min`, String(min));
                params.set(`${id}.max`, String(max));

            } else if (filterOpts.type === "stat") {
                const {requireAll, stats} = value as {requireAll: boolean; stats: Record<string, [number, number]>};
                params.set(`${id}.requireAll`, String(requireAll));
                for (const [key, [min, max]] of Object.entries(stats)) {
                    // skip empty/default stat entries
                    if (min == null && max == null) continue;
                    params.set(`${id}.${key}.min`, String(min));
                    params.set(`${id}.${key}.max`, String(max));
                }
            }
        }

        const qs = params.toString();
        const url = `${window.location.origin}${current.pathname}${qs ? `?${qs}` : ""}`;
        navigator.clipboard.writeText(url).then(() => {
            setFiltersSaved(true);
            setTimeout(() => setFiltersSaved(false), 1500);
        });
    }

    return (
        <div class="flex flex-col gap-2">
            <div class="flex items-center justify-between">
                <div class="flex space-x-2">
                    <Show when={props.searchable}>
                        <TextField value={currentSearch()} onChange={setFilter} class="w-auto lg:w-[250px]">
                            <TextFieldInput placeholder={_(msg`Search...`)} class="h-8" onKeyDown={handleKeyDown}/>
                        </TextField>
                    </Show>
                    <Show when={isFiltered() || props.table.getState().pagination.pageSize != tablePageSize()}>
                        <Button
                            variant="outline"
                            onClick={resetAllFilters}
                            class="h-8 w-auto px-2 sm:px-3"
                        >
                            <Trans>Reset Filters</Trans>
                            <IconX/>
                        </Button>
                    </Show>
                    <Show when={isFiltered()}>
                        <Button
                            variant="outline"
                            onClick={saveFilters}
                            class="h-8 w-auto px-2 sm:px-3"
                        >
                            <Show when={filtersSaved()} fallback={<Trans>Link Filters <IconLink class="ml-1"/></Trans>}>
                                <Trans>Link Copied! <IconClipboardCheck class="ml-1"/></Trans>
                            </Show>
                        </Button>
                    </Show>
                </div>
                <TableViewOptions table={props.table}/>
            </div>
            <div class="flex flex-wrap items-center gap-2 w-full max-h-20 overflow-y-auto sm:justify-normal justify-center">
                <For each={props.filters}>
                    {(filter) => <TableFacetedFilter {...filter} />}
                </For>
            </div>
        </div>
    );
}