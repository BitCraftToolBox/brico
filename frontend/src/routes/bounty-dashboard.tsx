/**
 * `/bounty-dashboard#key=<api key>` — a craft owner's public dashboard: their open crafts that carry one of their
 * bounties (private ones included) and a leaderboard of who they pay.
 *
 * `/bounty-dashboard?share=<code>` — share mode: only the crafts table, showing the crafts matching the
 * filter behind a craft-filter share code, with public bounties. No key, no payees. A key in the hash wins.
 *
 * Unlinked and unindexed; the owner shares the URL. The key (an API key with the `publicDashboard`
 * scope) is read from the hash so it never reaches a server log or Referer header. Bounties and
 * payees come from the module's `dashboard_*` views, subscribed with the key; crafts and player names from the relay.
 */
import {useLiveConnection} from "@bctb/live/solid";
import {compileFilter} from "@brico/crafts/filter";
import {msg} from "@lingui/core/macro";
import {useLingui} from "@lingui/solid";
import {Plural, Trans} from "@lingui/solid/macro";
import {Meta, Title} from "@solidjs/meta";
import {A, useLocation, useSearchParams} from "@solidjs/router";
import type {CellContext, ColumnDef} from "@tanstack/solid-table";
import {createEffect, createMemo, createSignal, onCleanup, Show} from "solid-js";
import {craftColumns} from "~/components/crafts/craft-columns";
import {LiveTable} from "~/components/data-table/live-table";
import {ConnectionStatusIndicator} from "~/components/Nav.tsx";
import {ConnectionStatusBadge} from "~/components/shared/ConnectionStatusBadge";
import {Badge} from "~/components/ui/badge";
import BricoFace from "~/components/ui/brico-face.tsx";
import {createBountyAssignments} from "~/lib/crafts/bounty";
import {bountyFactsFrom, type DashboardPayeeRow, payeeRowsFrom, readDashboardKey} from "~/lib/crafts/dashboard";
import {createLiveDashboardFeed} from "~/lib/crafts/dashboard-live";
import {craftEntriesFrom} from "~/lib/crafts/entries";
import {CurrencyLabel} from "~/lib/crafts/filter-condition";
import {createCraftRelay, createPlayerNames} from "~/lib/crafts/relay";
import {redeemSharedFilter, type SharedFilter} from "~/lib/crafts/shared-filter";
import {uiLocale} from "~/lib/i18n";
import {TITLE_SUFFIX} from "~/lib/og-meta.ts";
import {useSettings} from "~/lib/settings.tsx";
import {BRICO_APP_SERVER} from "~/lib/spacetime/brico-app";

const CRAFT_COLUMNS = craftColumns(false);

type PayeeCell<TValue> = CellContext<DashboardPayeeRow, TValue>;

const bigintCell = (props: PayeeCell<bigint>) => <span class="tabular-nums">{props.getValue().toLocaleString(uiLocale())}</span>;

const PAYEE_COLUMNS: ColumnDef<DashboardPayeeRow, any>[] = [
    {
        id: "name",
        meta: {label: msg`Payee`},
        enableHiding: false,
        accessorFn: row => row.name,
        cell: (props: PayeeCell<string>) => <span class="font-medium">{props.getValue()}</span>,
    },
    {
        id: "currency",
        meta: {label: msg`Currency`},
        accessorFn: row => row.currency,
        cell: (props: PayeeCell<string>) => <CurrencyLabel currency={props.getValue()}/>,
    },
    {
        id: "effort",
        meta: {label: msg`Effort`, align: "right"},
        accessorFn: row => row.effortTotal,
        cell: bigintCell,
    },
    {
        id: "entitled",
        meta: {label: msg`Entitled`, align: "right"},
        accessorFn: row => row.earnedTotal,
        cell: bigintCell,
    },
    {
        id: "paid",
        meta: {label: msg`Paid`, align: "right"},
        accessorFn: row => row.paidTotal,
        cell: bigintCell,
    },
    {
        id: "difference",
        meta: {label: msg`Difference`, align: "right"},
        accessorFn: row => row.earnedTotal - row.paidTotal,
        cell: (props: PayeeCell<bigint>) => {
            const diff = props.getValue();
            return <Badge variant={diff > 0n ? "outline" : "secondary"} class="tabular-nums">{diff > 0n ? "+" : ""}{diff.toLocaleString(uiLocale())}</Badge>;
        },
    },
];

export default function DashboardPage() {
    const {_} = useLingui();
    const location = useLocation();
    const {devMenusEnabled} = useSettings();
    const [searchParams] = useSearchParams();
    // `?share=<code>` selects share mode, unless a key is also present.
    const shareCode = createMemo(() => {
        const code = searchParams.share;
        return typeof code === "string" && code.trim() && !readDashboardKey(location.hash) ? code : null;
    });
    const key = createMemo(() => shareCode() ? null : readDashboardKey(location.hash));
    const {data, error} = createLiveDashboardFeed(key);
    const relay = createCraftRelay();
    const {names: playerNames} = createPlayerNames();
    const bountyAssignments = createBountyAssignments();
    const conn = useLiveConnection(BRICO_APP_SERVER);

    // undefined while redeeming, null when the code is invalid or carries no usable filter.
    const [sharedFilter, setSharedFilter] = createSignal<SharedFilter | null | undefined>(undefined);
    createEffect(() => {
        const code = shareCode();
        const active = conn.active();
        if (!code || !active) return;
        let stale = false;
        onCleanup(() => { stale = true; });
        redeemSharedFilter(active, code)
            .then(filter => { if (!stale) setSharedFilter(filter); })
            .catch(() => { if (!stale) setSharedFilter(null); });
    });

    const bounties = createMemo(() => bountyFactsFrom(data()?.bounties ?? []));
    // The relay snapshot holds only open crafts, so a bounty on a collected craft drops out on its own; a finished craft awaiting pickup is left out too.
    const keyCrafts = createMemo(() => craftEntriesFrom(relay.snapshot(), bounties()).filter(entry => bounties().has(entry.id) && !entry.complete));
    const sharedCrafts = createMemo(() => {
        const shared = sharedFilter();
        if (!shared) return [];
        const test = compileFilter(shared.filter);
        return craftEntriesFrom(relay.snapshot(), bountyAssignments()).filter(entry => test(entry.subject));
    });
    const crafts = () => shareCode() ? sharedCrafts() : keyCrafts();
    const title = () => (shareCode() ? sharedFilter()?.name : data()?.name) || undefined;
    const payees = createMemo(() => payeeRowsFrom(data()?.payees ?? [], playerNames()));

    return (
        <div class="mx-auto flex min-h-dvh max-w-7xl flex-col gap-6 px-4 py-6">
            <Title>{`${title() ?? _(msg`Bounty dashboard`)} - ${TITLE_SUFFIX}`}</Title>
            <Meta name="robots" content="noindex, nofollow"/>
            <div class="flex flex-wrap">
                <h1 class="text-3xl font-bold flex flex-row gap-1">
                    <A href="/" class="inline-flex items-center" activeClass={""}>
                        <BricoFace class="inline size-8"/>
                    </A>
                    <Show when={title()} fallback={<Trans>Bounty dashboard</Trans>}>
                        {name => name()}
                    </Show>
                </h1>
                <div class="ml-auto flex flex-row gap-1">
                    <Show when={devMenusEnabled()}>
                        <ConnectionStatusIndicator/>
                    </Show>
                    <ConnectionStatusBadge connections={[relay]}/>
                </div>
            </div>

            <Show when={shareCode()}>
                <Show when={sharedFilter() === null}>
                    <p class="text-sm text-error"><Trans>This share link is invalid or has expired.</Trans></p>
                </Show>
                <Show when={sharedFilter()}>
                    <section class="flex flex-col gap-2">
                        <LiveTable
                            name="dashboard-shared-crafts"
                            columns={CRAFT_COLUMNS}
                            data={crafts()}
                            initialState={{sorting: [{id: "bounty", desc: true}, {id: "remaining", desc: true}]}}
                            getRowId={entry => entry.id}
                            empty={relay.ready() ? <Trans>No crafts match this link.</Trans> : <Trans>Loading…</Trans>}
                            paginationLabel={<Plural value={crafts().length} one="# craft" other="# crafts"/>}
                        />
                    </section>
                </Show>
            </Show>

            <Show
                when={!shareCode() && key()}
                fallback={<Show when={!shareCode()}><p class="text-sm text-muted-foreground"><Trans>This link has no dashboard key.</Trans></p></Show>}
            >
                <Show when={error() === "invalid_key"}>
                    <p class="text-sm text-error"><Trans>This dashboard key is invalid or has been revoked.</Trans></p>
                </Show>
                <Show when={error() === "unavailable"}>
                    <p class="text-sm text-error">
                        <Trans>Couldn't refresh the dashboard.</Trans>{" "}
                        <Show when={data()}><Trans>Showing the last data received.</Trans></Show>
                    </p>
                </Show>

                <Show when={error() !== "invalid_key"}>
                    <section class="flex flex-col gap-2">
                        <h2 class="text-xl font-semibold"><Trans>Active bounties</Trans></h2>
                        <LiveTable
                            name="dashboard-crafts"
                            columns={CRAFT_COLUMNS}
                            data={crafts()}
                            initialState={{sorting: [{id: "bounty", desc: true}, {id: "remaining", desc: true}]}}
                            getRowId={entry => entry.id}
                            empty={data() && relay.ready() ? <Trans>No open crafts have a bounty.</Trans> : <Trans>Loading…</Trans>}
                            paginationLabel={<Plural value={crafts().length} one="# craft with a bounty" other="# crafts with a bounty"/>}
                        />
                    </section>
    
                    <section class="flex flex-col gap-2">
                        <h2 class="text-xl font-semibold"><Trans>Contributors</Trans></h2>
                        <LiveTable
                            name="dashboard-payees"
                            columns={PAYEE_COLUMNS}
                            data={payees()}
                            initialState={{sorting: [{id: "effort", desc: true}]}}
                            getRowId={row => row.id}
                            searchColumnId="name"
                            empty={data() ? <Trans>No contributors yet.</Trans> : <Trans>Loading…</Trans>}
                        />
                    </section>
                </Show>
            </Show>
        </div>
    );
}
