/**
 * payout-schedule.ts — the public `stelo_payout_schedule` singleton: when the interval payout sweep
 * last ran and how often it runs. Readable without logging in; absent when the bot has no Stelo config.
 */
import {wholeTable} from "@bctb/live";
import {useLiveConnection} from "@bctb/live/solid";
import {tables} from "@brico/bindings/brico-app";
import {type Accessor, createMemo, createSignal, onCleanup, untrack} from "solid-js";
import {isServer} from "solid-js/web";
import {type PayoutTime, payoutTime} from "~/lib/crafts/report-math";
import {BRICO_APP_SERVER} from "~/lib/spacetime/brico-app";

/** The next sweep time, or `undefined` while the schedule row is missing. Re-evaluated once a minute. */
export function createNextPayout(): Accessor<PayoutTime | undefined> {
    const conn = useLiveConnection(BRICO_APP_SERVER);
    const [schedule, setSchedule] = createSignal<{intervalMicros: bigint; lastSweepAtMicros: bigint} | undefined>(undefined, {
        equals: (a, b) => a?.intervalMicros === b?.intervalMicros && a?.lastSweepAtMicros === b?.lastSweepAtMicros,
    });
    const [now, setNow] = createSignal(Date.now());

    function readRows() {
        const row = conn.rows(tables.steloPayoutSchedule).next().value;
        setSchedule(row ? {intervalMicros: row.intervalMicros, lastSweepAtMicros: row.lastSweepAt.microsSinceUnixEpoch} : undefined);
    }

    if (!isServer) {
        const request = untrack(() => conn.request({key: "stelo-payout-schedule", tables: [wholeTable(tables.steloPayoutSchedule)]}, {onChange: readRows}));
        onCleanup(request.release);
        const timer = setInterval(() => setNow(Date.now()), 60_000);
        onCleanup(() => clearInterval(timer));
    }

    return createMemo(() => {
        const current = schedule();
        return current ? payoutTime(current, now()) : undefined;
    });
}
