/**
 * connection.ts — the bridge's *second* SpacetimeDB connection, to brico's own `brico-app` module.
 */
import {createRegistry, feedListener, type LiveConnection, type SupervisorOptions, wholeTable} from "@bctb/live";
import {DbConnection, tables} from "@brico/bindings/brico-app";

import type {SpacetimeTarget} from "../config.ts";
import type {Logger} from "../log.ts";
import {appDriftTotal, startStep} from "../metrics.ts";
import {type AppCache, appFeeds, findAppDrift, readAppCache} from "./app-cache.ts";
import {type EscrowCache, escrowFeeds} from "./escrow-cache.ts";

/**
 * Tables/views the bridge subscribes to on `brico-app`, as one resource.
 *
 * `all_saved_craft_filter`/`all_craft_filter_notify_trigger` are the tables the bridge reads its
 * filters from; the real join lives in `watch-source.ts`'s `createAccountWatchSource`.
 */
const APP_TABLES = [
    tables.allAccount,
    tables.allLinkedIntegration,
    tables.allSavedCraftFilter,
    tables.allCraftFilterNotifyTrigger,
    tables.allDiscordNotifySink,
    tables.allDiscordNotifyTarget,
    tables.allBountyRule,
    tables.allCraftBountyOverride,
    tables.allCraftBountyAssignment,
    tables.allPrivateCraftBountyAssignment,
    tables.allCraftBountyEntitlement,
    tables.allLoyaltyReward,
    tables.allLoyaltyRule,
    tables.allLoyaltyBonusTotal,
    tables.allBountyEntitlementTotal,
    tables.allDiscordWatchDisplay,
    tables.allDiscordGuildInstall,
    tables.allCraftBountyEscrow,
    tables.allBountyEscrowWallet,
    tables.allBountyEscrowPool,
    tables.allBountyEscrowJournal,
    tables.allSteloTransfer,
    tables.allSteloWallet,
    tables.allSteloReceivingWallet,
    tables.allIntegrationLinkRequest,
    tables.allCraftBountyFunding,
    tables.allSteloWalletStatus,
    tables.allFundingNotifyTrigger,
    tables.allDiscordFundingNotifyTarget,
    tables.steloCurrencyPolicy,
    tables.steloPayoutSchedule,
];

/** `craft_bounty_assignment` is public, so it has rows even for an identity that is not a service principal. */
const PUBLIC_TABLES = new Set<string>([tables.allCraftBountyAssignment.sourceName]);

export interface BricoAppConnection {
    /** The connection, for reducer calls and the tables no cache mirrors. `null` when disabled. */
    readonly live: LiveConnection<DbConnection> | null;
    /** Why the connection is not running, or `null` when it is. */
    readonly disabledReason: string | null;
    /** True while the subscription is applied. */
    readonly isLive: boolean;
    /** Hex identity this connection authenticated as — what `register_service_principal` needs. */
    readonly identityHex: string | null;
    stop(): void;
}

export interface BricoAppOptions extends Pick<SupervisorOptions, "tokens" | "log" | "delayMs" | "maxDelayMs"> {
    /** `null` when `BRICO_APP_ENABLED` is off. */
    target: SpacetimeTarget | null;
    /** Called after every delivery that changed the module's rows, and when the subscription applies, so the watch source re-reads on the next snapshot. */
    onRowsChanged(): void;
    /** Mirror of the bounty tables: reset each time the subscription applies (including after a reconnect), then fed every change. */
    cache: AppCache;
    /** Mirror of the escrow, transfer-intent and Stelo wallet tables, fed the same way as `cache`. */
    escrow: EscrowCache;
    /** How often to compare the cache against the connection's current rows, adopting those on drift. 0 disables. */
    reconcileIntervalMs: number;
    /** Called each time the subscription is applied (including after a reconnect), after the caches are reset. */
    onReady?(): void;
}

export function startBricoAppConnection(options: BricoAppOptions): BricoAppConnection {
    const log: Logger = options.log.child("app");
    const {target} = options;

    if (!target) {
        return {
            live: null,
            disabledReason: "BRICO_APP_ENABLED is not set — set it (and BRICO_APP_HOST) to bring up the brico-app half of the bridge",
            isLive: false,
            identityHex: null,
            stop: () => {},
        };
    }

    const {cache, escrow} = options;
    const registry = createRegistry({tokens: options.tokens, log: options.log});
    const live = registry.get({
        uri: target.uri,
        module: target.database,
        tokenNamespace: target.label,
        builder: () => DbConnection.builder(),
        tables,
        backoff: {minDelayMs: options.delayMs, maxDelayMs: options.maxDelayMs},
    });
    const identityHex = () => live.identity()?.toHexString() ?? null;

    for (const {ref, feed} of [...appFeeds(cache), ...escrowFeeds(escrow)]) live.listen(ref, feedListener(feed));

    const resource = live.request(
        {key: "brico-bot:app", tables: APP_TABLES.map(wholeTable)},
        {onChange: options.onRowsChanged},
    );
    resource.onReady(ready => {
        if (!ready) return;
        const counts = APP_TABLES.map(ref => `${ref.sourceName}=${live.count(ref)}`).join(" ");
        log.info("initial subscription applied", {identity: identityHex() ?? "?", rows: counts});
        if (APP_TABLES.every(ref => PUBLIC_TABLES.has(ref.sourceName) || live.count(ref) === 0)) {
            // Almost always the authorization case rather than an empty database:
            // the `all_*` views return nothing to an unregistered identity.
            log.warn(
                "every subscribed view is empty — if this identity is not in service_principal that is expected; " +
                    `register it with: spacetime call ${target.database} register_service_principal '"${identityHex() ?? "<identity>"}"' '"brico-bot"'`,
            );
        }
        options.onReady?.();
    });

    const reconcileTimer = options.reconcileIntervalMs > 0
        ? setInterval(() => {
            if (!live.conn()?.isActive || !resource.ready()) return;
            const stop = startStep("reconcile");
            const drift = findAppDrift(cache, readAppCache(ref => live.rows(ref)));
            if (drift) {
                appDriftTotal.inc();
                log.error("app cache drifted from the brico-app tables; adopting the current rows", {tables: drift});
                for (const {ref, feed} of appFeeds(cache)) feed.reset(live.rows(ref));
                options.onRowsChanged();
            }
            stop();
        }, options.reconcileIntervalMs)
        : null;
    reconcileTimer?.unref();

    return {
        live,
        disabledReason: null,
        get isLive() {
            return resource.ready() && live.conn() !== null;
        },
        get identityHex() {
            return identityHex();
        },
        stop: () => {
            if (reconcileTimer) clearInterval(reconcileTimer);
            resource.dispose();
            registry.dispose();
        },
    };
}
