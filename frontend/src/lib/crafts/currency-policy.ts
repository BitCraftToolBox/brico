/**
 * currency-policy.ts — the public `stelo_currency_policy` rows: what happens to a payee's escrow-backed
 * money of each currency when they have no wallet to receive it. Absent when the bot has no Stelo config.
 */
import {wholeTable} from "@bctb/live";
import {useLiveConnection} from "@bctb/live/solid";
import {tables} from "@brico/bindings/brico-app";
import {type Accessor, createSignal, onCleanup, untrack} from "solid-js";
import {isServer} from "solid-js/web";
import {BRICO_APP_SERVER} from "~/lib/spacetime/brico-app";

export interface CurrencyPolicy {
    action: "rollover" | "refund";
    /** The currency credited to the payee on a rollover. */
    rollTo: string | undefined;
    afterDays: number;
}

/** The published unclaimed-money policy by currency id. */
export function createCurrencyPolicies(): Accessor<ReadonlyMap<string, CurrencyPolicy>> {
    const conn = useLiveConnection(BRICO_APP_SERVER);
    const [policies, setPolicies] = createSignal<ReadonlyMap<string, CurrencyPolicy>>(new Map());

    function readRows() {
        const rows = conn.rows(tables.steloCurrencyPolicy).toArray();
        setPolicies(new Map(rows.map(row => [row.currency, {
            action: row.action === "rollover" ? "rollover" : "refund",
            rollTo: row.rollTo,
            afterDays: row.afterDays,
        }])));
    }

    if (!isServer) {
        const request = untrack(() => conn.request({key: "stelo-currency-policy", tables: [wholeTable(tables.steloCurrencyPolicy)]}, {onChange: readRows}));
        onCleanup(request.release);
    }
    return policies;
}
