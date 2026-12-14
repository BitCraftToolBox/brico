import {createRelationGraph} from "@bctb/model";
import {EDGES, TABLE_KEYS} from "@bctb/model/edges";
import {BitCraftTables} from "~/lib/bitcraft-data";

const tablesByName = new Map<string, {get(): readonly object[] | undefined}>(Object.values(BitCraftTables).map(t => [t.name, t]));

/**
 * The relation graph over the registered static tables (`@bctb/model`'s generated edges). Queries
 * read the tables' `get()`, so they are reactive and see translated rows; edges into tables outside
 * the registry resolve to nothing.
 */
export const relationGraph = createRelationGraph({
    edges: EDGES,
    keys: TABLE_KEYS,
    rows: table => tablesByName.get(table)?.get(),
});
