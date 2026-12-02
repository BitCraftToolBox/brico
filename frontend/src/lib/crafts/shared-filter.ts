/** shared-filter.ts — resolving a `?share=<code>` craft-filter share code to the filter it carries. */
import {type FilterNode, parseFilter} from "@brico/crafts/filter";
import type {BricoAppConnection} from "~/lib/spacetime/brico-app";

export interface SharedFilter {
    name: string;
    filter: FilterNode;
}

/**
 * Redeems a share code and returns the first filter in it that parses; null when the code carries
 * none. Rejects when the code is invalid or expired.
 */
export async function redeemSharedFilter(conn: BricoAppConnection, code: string): Promise<SharedFilter | null> {
    const result = await conn.procedures.readSharedFilters({code: code.trim().toUpperCase()});
    for (const row of result.filters) {
        let json: unknown;
        try {
            json = JSON.parse(row.filterJson);
        } catch {
            continue;
        }
        const filter = parseFilter(json);
        if (filter) return {name: row.name, filter};
    }
    return null;
}
