import {Accessor, createContext, createMemo, JSX, useContext} from "solid-js";
import {isServer} from "solid-js/web";
import {activeDataLocale} from "~/lib/data-translation";
import {
    createGlobalSearchIndex,
    globalSearch as runGlobalSearch,
    type GlobalSearchIndex,
    type GroupedResults,
    type ObjectMatch,
    quickSearch as runQuickSearch,
    tableSearchPks as runTableSearchPks,
} from "~/lib/global-search";

interface GlobalSearchContextValue {
    globalSearch: (query: string, maxPerTable?: number, scoreCutoff?: number) => GroupedResults;
    quickSearch: (query: string, maxResults?: number) => ObjectMatch[];
    /**
     * Primary keys of the rows of `tableKey` matching `query`; `undefined` means no filter. Reactive
     * in the index, so it re-evaluates when the data locale changes or data finishes loading.
     */
    tableSearchPks: (tableKey: string, query: string) => Set<string | number> | undefined;
}

const GlobalSearchContext = createContext<GlobalSearchContextValue>();

/**
* Server: one index per isolate, built on the first non-empty query. Server rows are always English
* and don't change once loaded, and most renders never search, so it isn't built per request.
*/
let serverIndex: GlobalSearchIndex | null = null;

export function GlobalSearchProvider(props: { children: JSX.Element; isReady: Accessor<boolean> }) {
    const index: Accessor<GlobalSearchIndex | null> = isServer
        ? () => serverIndex ??= props.isReady() ? createGlobalSearchIndex() : null
        : createMemo<GlobalSearchIndex | null>(() => {
            // `createGlobalSearchIndex()` snapshots name/description/tag into Fuse at build time, so
            // the whole index has to be rebuilt when the data locale changes.
            activeDataLocale();
            return props.isReady() ? createGlobalSearchIndex() : null;
        });

    // Empty queries don't read the index, so they never build it on the server.
    const contextValue: GlobalSearchContextValue = {
        globalSearch: (query, maxPerTable = 10, scoreCutoff = 0.2) => (
            runGlobalSearch(query.trim() ? index() : null, query, maxPerTable, scoreCutoff)
        ),
        quickSearch: (query, maxResults = 15) => runQuickSearch(query.trim() ? index() : null, query, maxResults),
        tableSearchPks: (tableKey, query) => runTableSearchPks(query.trim() ? index() : null, tableKey, query),
    };

    return (
        <GlobalSearchContext.Provider value={contextValue}>
            {props.children}
        </GlobalSearchContext.Provider>
    );
}

export function useGlobalSearch(): GlobalSearchContextValue {
    const ctx = useContext(GlobalSearchContext);
    if (!ctx) throw new Error("useGlobalSearch() must be used within a <GlobalSearchProvider>");
    return ctx;
}
