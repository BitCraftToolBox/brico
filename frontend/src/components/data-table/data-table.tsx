import {useSearchParams} from "@solidjs/router";
import {
    type Column,
    ColumnDef,
    type ColumnSort,
    createSolidTable,
    FilterFn,
    getCoreRowModel,
    getFacetedMinMaxValues,
    getFacetedRowModel,
    getFacetedUniqueValues,
    getFilteredRowModel,
    getPaginationRowModel,
    getSortedRowModel,
    InitialTableState,
    VisibilityState
} from "@tanstack/solid-table"
import {createEffect, createMemo, createSignal, For, Show, splitProps} from "solid-js"
import {Dynamic} from "solid-js/web";
import {TableColumnHeader} from "~/components/data-table/table-column-header";
import {TableFacetedFilterProps} from "~/components/data-table/table-faceted-filter";

import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "~/components/ui/table"
import {useGlobalSearch} from "~/lib/global-search-context";
import {useLabel} from "~/lib/labels";
import {useSettings} from "~/lib/settings";
import {AccessorProp} from "~/lib/table-utils/base";

import {TablePagination} from "./table-pagination"
import {TableToolbar} from "./table-toolbar"

type OptionsFnOrValue<TData, TResult> = ((col: Column<TData> | undefined) => TResult) | TResult;

type DataTableProps<TData> = {
    name: string
    idAccessor: AccessorProp<TData, any>
    columns: ColumnDef<TData>[]
    data: TData[]
    facetedFilters?: FilterSetupProps<TData, any>[]
    /** `tableKey` of the global-search table whose documents back the search box; omit for no search. */
    searchTable?: string
    initialState?: InitialTableState
}

export type FilterSetupProps<TData, TResult> = Omit<TableFacetedFilterProps<TData>, "table" | "column" | "options"> & {
    column?: string
    options: OptionsFnOrValue<TData, TResult>
}

export function DataTable<TData>(props: DataTableProps<TData>) {
    const {tableHiddenColumns, tableActionsFirst, getTableSession, tableNaturalSort} = useSettings();
    const [searchParams, setSearchParams] = useSearchParams()
    const label = useLabel();
    const {tableSearchPks} = useGlobalSearch();

    const columns = createMemo(() => {
        const idCol = {
            id: "pk",
            ...props.idAccessor,
            header: () => <></>,
        } satisfies ColumnDef<TData>;
        const cols = props.columns;
        if (tableActionsFirst()) {
            let actionsCol = cols.find(c => c.id === "actions");
            if (actionsCol) {
                return [idCol, actionsCol, ...cols.filter(c => c.id !== "actions")]
            }
        }
        return [idCol, ...cols]
    });

    // Restore persisted hidden columns for this table as the initial visibility state
    const persistedHidden: string[] = tableHiddenColumns()[props.name] ?? [];
    const initialColumnVisibility: VisibilityState = Object.fromEntries(
        persistedHidden.concat(["pk"]).map((id) => [id, false])
    );

    const [columnVisibility, setColumnVisibility] = createSignal<VisibilityState>(initialColumnVisibility)

    const session = getTableSession(props.name);
    const [columnFilters, setColumnFilters] = [session.columnFilters, session.setColumnFilters];
    const [sorting, setSorting] = [session.sorting, session.setSorting];
    const [globalFilter, setGlobalFilterRaw] = [session.globalFilter, session.setGlobalFilter];
    const [pagination, setPagination] = [session.pagination, session.setPagination];

    // `state.sorting` below always wins over tanstack's own `initialState`, so seed the session instead.
    if (!sorting().length && props.initialState?.sorting?.length) {
        setSorting(props.initialState.sorting);
    }

    const setGlobalFilter = (s: string) => {
        setSearchParams({q: s});
        setGlobalFilterRaw(s);
    };
    if (searchParams.q) {
        setGlobalFilterRaw(Array.isArray(searchParams.q) ? searchParams.q[0] : searchParams.q);
    }

    // Restore persisted column sorting from URL params (sort.<index>.id / sort.<index>.dir)
    const validColumnIds = new Set(
        props.columns
            .map((column) => column.id)
            .filter((id): id is string => typeof id === "string")
    );

    const orderedSortParts = new Map<number, {id?: string; dir?: string}>();
    for (const [key, rawValue] of Object.entries(searchParams)) {
        const match = key.match(/^sort\.(\d+)\.(id|dir)$/);
        if (!match) continue;

        const index = Number(match[1]);
        const part = match[2] as "id" | "dir";
        const value = Array.isArray(rawValue) ? rawValue[0] : rawValue;
        const current = orderedSortParts.get(index) ?? {};
        current[part] = value;
        orderedSortParts.set(index, current);
    }

    let urlSorting: ColumnSort[] = Array.from(orderedSortParts.entries())
        .sort(([a], [b]) => a - b)
        .flatMap(([, value]) => {
            if (!value.id || !validColumnIds.has(value.id)) return [];
            if (value.dir !== "asc" && value.dir !== "desc") return [];
            return [{id: value.id, desc: value.dir === "desc"}];
        });

    if (urlSorting.length > 0) {
        setSorting(urlSorting);
    }

    createEffect(() => {
        const current = sorting();
        const naturalOrder = tableNaturalSort();
        if (!current.length && naturalOrder === "pk") {
            setSorting([{id: "pk", desc: false}]);
        } else if (current.length === 1 && current[0].id === "pk" && naturalOrder === "db") {
            setSorting([]);
        } else if (current.length > 1 && current.some(s => s.id === "pk")) {
            setSorting(current.filter(s => s.id !== "pk"));
        }
    });

    // tanstack's `globalFilter` state is the set of matching row ids rather than the query text (kept
    // in `globalFilter()`). tanstack only re-filters when that state's reference changes, and this memo
    // reads both the query and the search index, so a locale switch or late-loading data re-filters too.
    const searchMatches = createMemo(() =>
        props.searchTable ? tableSearchPks(props.searchTable, globalFilter()) : undefined
    );

    const globalFilterFn: FilterFn<TData> = (row, _columnId, matches: Set<unknown>) => matches.has(row.getValue("pk"));

    const table = createSolidTable({
        meta: {
            name: props.name
        },
        get data() {
            return props.data
        },
        get columns() {
            return columns()
        },
        state: {
            get sorting() {
                return sorting()
            },
            get columnVisibility() {
                return columnVisibility()
            },
            get columnFilters() {
                return columnFilters()
            },
            get globalFilter() {
                return searchMatches()
            },
            get pagination() {
                return pagination()
            }
        },
        initialState: props.initialState,
        enableRowSelection: false,
        enableGlobalFilter: true,
        // Only the id column is tested, so the filter runs once per row.
        getColumnCanGlobalFilter: (column) => column.id === "pk",
        enableMultiSort: true,
        onSortingChange: setSorting,
        onColumnFiltersChange: setColumnFilters,
        onColumnVisibilityChange: setColumnVisibility,
        onGlobalFilterChange: setGlobalFilter,
        onPaginationChange: setPagination,
        globalFilterFn,
        getCoreRowModel: getCoreRowModel(),
        getFilteredRowModel: getFilteredRowModel(),
        getPaginationRowModel: getPaginationRowModel(),
        getSortedRowModel: getSortedRowModel(),
        getFacetedRowModel: getFacetedRowModel(),
        getFacetedUniqueValues: getFacetedUniqueValues(),
        getFacetedMinMaxValues: getFacetedMinMaxValues(),
    })

    props.columns.forEach(c => {
        if (c.header === undefined) {
            c.header = (props) => <TableColumnHeader column={props.column} title={label(props.column.columnDef.meta?.label ?? props.column.id)} table={table}></TableColumnHeader>;
        }
    });

    const filters = createMemo<TableFacetedFilterProps<TData>[]>(() => {
        return props.facetedFilters?.map((filter: FilterSetupProps<TData, any>) => {
            const [local, others] = splitProps(filter as FilterSetupProps<TData, any>, ["column", "options"])
            const col = local.column ? table.getColumn(local.column) : undefined;

            // If options is a function, bind it to the resolved column and pass it through
            // so the filter component can evaluate it reactively (re-running when data changes)
            const options = typeof local.options === 'function'
                ? () => (local.options as (col: Column<TData> | undefined) => any)(col)
                : local.options;

            return {
                table: table,
                column: col,
                options,
                ...others
            }
        }) || [];
    });

    return (
        <div class="px-2">
            <TableToolbar table={table} filters={filters()} searchable={!!props.searchTable} query={globalFilter()}/>
            <div class="rounded-md border mt-2">
                <Table>
                    <TableHeader>
                        <For each={table.getHeaderGroups()}>
                            {(headerGroup) => (
                                <TableRow>
                                    <For each={headerGroup.headers}>
                                        {(header) => (
                                            <TableHead colSpan={header.colSpan}>
                                                <Show when={!header.isPlaceholder}>
                                                    <Dynamic
                                                        component={header.column.columnDef.header}
                                                        {...header.getContext()}
                                                    />
                                                </Show>
                                            </TableHead>
                                        )}
                                    </For>
                                </TableRow>
                            )}
                        </For>
                    </TableHeader>
                    <TableBody>
                        <Show
                            when={table.getRowModel().rows?.length}
                            fallback={
                                <TableRow>
                                    <TableCell colSpan={props.columns.length} class="h-24 text-center">
                                        No results.
                                    </TableCell>
                                </TableRow>
                            }
                        >
                            <For each={table.getRowModel().rows}>
                                {(row) => (
                                    <TableRow data-state={row.getIsSelected() && "selected"}>
                                        <For each={row.getVisibleCells()}>
                                            {(cell: any) => (
                                                <TableCell>
                                                    <Dynamic
                                                        component={cell.column.columnDef.cell}
                                                        {...cell.getContext()}
                                                    />
                                                </TableCell>
                                            )}
                                        </For>
                                    </TableRow>
                                )}
                            </For>
                        </Show>
                    </TableBody>
                </Table>
            </div>
            <TablePagination table={table}/>
        </div>
    );
}