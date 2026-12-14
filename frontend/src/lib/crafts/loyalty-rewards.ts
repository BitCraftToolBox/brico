/**
 * loyalty-rewards.ts — `/account/loyalty`'s own view of `brico-app`'s `my_loyalty_reward`.
 */
import {wholeTable} from "@bctb/live";
import {useLiveConnection} from "@bctb/live/solid";
import {tables} from "@brico/bindings/brico-app";
import type {LoyaltyReward} from "@brico/bindings/brico-app/types";
import {type Accessor, createEffect, createSignal, untrack} from "solid-js";
import {Timestamp} from "spacetimedb";
import {useAccount} from "~/lib/account/state";
import {BRICO_APP_SERVER} from "~/lib/spacetime/brico-app";

export interface LoyaltyRewardsHandle {
    /** The caller's own loyalty-reward rows, as a payer. */
    rewards: Accessor<LoyaltyReward[]>;
    upsert: (payeePlayerId: bigint, currency: string, ratioNumerator: bigint, ratioDenominator: bigint) => Promise<void>;
    remove: (payeePlayerId: bigint, currency: string) => Promise<void>;
}

export function createLoyaltyRewards(): LoyaltyRewardsHandle {
    const acc = useAccount();
    const conn = useLiveConnection(BRICO_APP_SERVER);
    const [rewards, setRewards] = createSignal<LoyaltyReward[]>([]);

    function readRows() {
        setRewards(conn.rows(tables.myLoyaltyReward).toArray());
    }

    let release: (() => void) | null = null;
    function subscribe() {
        if (release) return;
        // Untracked so the request adds no dependencies to the calling effect.
        const request = untrack(() =>
            conn.request({key: "loyalty-rewards:self", tables: [wholeTable(tables.myLoyaltyReward)]}, {onChange: readRows})
        );
        release = request.release;
    }
    function unsubscribe() {
        release?.();
        release = null;
        setRewards([]);
    }

    createEffect(() => {
        if (acc.isLoggedIn()) subscribe(); else unsubscribe();
    });

    async function upsert(payeePlayerId: bigint, currency: string, ratioNumerator: bigint, ratioDenominator: bigint): Promise<void> {
        const active = conn.active();
        if (!active) throw new Error("Not connected.");
        await active.reducers.upsertLoyaltyReward({payeePlayerId, currency, ratioNumerator, ratioDenominator, updatedAt: Timestamp.now()});
    }

    async function remove(payeePlayerId: bigint, currency: string): Promise<void> {
        const active = conn.active();
        if (!active) throw new Error("Not connected.");
        await active.reducers.deleteLoyaltyReward({payeePlayerId, currency});
    }

    return {rewards, upsert, remove};
}
