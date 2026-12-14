/**
 * prism.ts — the bridge's connection to prism's `relay-module` (the BitCraft read-mirror).
 *
 * The connection's feeds drive a `RowCache` (`row-cache.ts`), which keeps the joined craft rows
 * current; the coalescer then ticks the consumer at most once per interval. The periodic
 * reconciliation compares the cache against a full read of the connection's rows
 * (`readSnapshot`). A craft's *recipe* is not subscribed to — that's static
 * game data, read from offline BSATN via `../game-data/recipes.ts`.
 */
import {
    type AnyTableRef,
    applyBatch,
    createCoalescer,
    createRegistry,
    feedListener,
    type LiveConnection,
    type RowOf,
    type SupervisorOptions,
    type TableListener,
    wholeTable
} from "@bctb/live";
import {DbConnection, tables} from "@bctb/prism-bindings";
import type {ClaimInfo, ClaimMember, CraftMeta, CraftProgress, PlayerState, Region} from "@bctb/prism-bindings/types";
import type {SpacetimeTarget} from "../config.ts";
import type {RecipeIndex} from "../game-data/recipes.ts";
import type {Logger} from "../log.ts";
import {relayDriftTotal, snapshotBuildDuration, startStep} from "../metrics.ts";
import {findDrift, type RowCache} from "./row-cache.ts";

/** How much progress-per-player has arrived on a still-open craft, for the payout phase's per-contributor entitlement math. */
type ContributionMap = Map<bigint, Map<bigint, bigint>>;

/** Everything the bridge reads out of the relay, joined by the ids the filter engine needs. */
export interface CraftSnapshot {
    /** Only `Active` crafts — see `isOpen`. */
    crafts: CraftMeta[];
    /**
     * Every `craft_meta` entityId currently mirrored, even if not 'Active'. Used to clear
     * bounties from crafts when they become canceled/collected.
     */
    allCraftIds: Set<bigint>;
    /** Keyed by the craft's `entityId`; `craft_progress` has no region column. */
    progress: Map<bigint, CraftProgress>;
    claims: Map<bigint, ClaimInfo>;
    /** Keyed by `` `${claimEntityId}:${playerEntityId}` `` — a *specific* player's claim access. */
    claimMembers: Map<string, ClaimMember>;
    /** Cumulative contribution per craft, per contributor — `craftId -> playerId -> effort`. Feeds
     * the payout phase's `computeEntitlement`, never the filter engine (which only needs the
     * craft-level totals `buildCraftSubject` already derives from `craft_progress`). */
    contributions: ContributionMap;
    /** `claimEntityId -> playerEntityId[]` with `owner === true` for that claim — every owner, not
     * just a specific player's own membership row (unlike `claimMembers`), since bounty resolution
     * needs to ask "who owns this claim" independent of whom the craft's own owner is. */
    claimOwners: Map<bigint, bigint[]>;
    players: Map<bigint, PlayerState>;
    regions: Map<number, Region>;
    /** When this snapshot was built, for staleness reporting. */
    builtAtMs: number;
}

export const EMPTY_SNAPSHOT: CraftSnapshot = {
    crafts: [],
    allCraftIds: new Set(),
    progress: new Map(),
    claims: new Map(),
    claimMembers: new Map(),
    contributions: new Map(),
    claimOwners: new Map(),
    players: new Map(),
    regions: new Map(),
    builtAtMs: 0,
};

/**
 * Crafts that are actually live work.
 *
 * `craft_meta` retains a craft for 24 hours after it leaves the game, flipping `status` to
 * `Claimed`/`Removed` instead of deleting the row, so history stays queryable. Every consumer has
 * to apply this filter itself — the relay does not drop the row, and its query builder can't
 * compare a sum-typed column server-side, so it can't be pushed into the subscription either.
 * Without it the bridge would fire watch notifications for a day's worth of dead orders.
 */
function isOpen(craft: CraftMeta): boolean {
    return craft.status.tag === "Active";
}

/** The relay tables `readSnapshot` reads, shaped like `conn.db` (only `iter` is used). */
export interface RelayRows {
    craftMeta: {iter(): Iterable<CraftMeta>};
    craftProgress: {iter(): Iterable<CraftProgress>};
    claimInfo: {iter(): Iterable<ClaimInfo>};
    claimMember: {iter(): Iterable<ClaimMember>};
    craftContribution: {iter(): Iterable<{craftId: bigint; playerId: bigint; contribution: number | bigint}>};
    playerState: {iter(): Iterable<PlayerState>};
    region: {iter(): Iterable<Region>};
}

/** `RelayRows` over a live connection's current rows. */
export function relayRows(live: LiveConnection<DbConnection>): RelayRows {
    const rowsOf = <R extends AnyTableRef>(ref: R) => ({iter: () => live.rows(ref) as Iterable<RowOf<R>>});
    return {
        craftMeta: rowsOf(tables.craftMeta),
        craftProgress: rowsOf(tables.craftProgress),
        claimInfo: rowsOf(tables.claimInfo),
        claimMember: rowsOf(tables.claimMember),
        craftContribution: rowsOf(tables.craftContribution),
        playerState: rowsOf(tables.playerState),
        region: rowsOf(tables.region),
    };
}

function readClaimMembers(db: RelayRows): Pick<CraftSnapshot, "claimMembers" | "claimOwners"> {
    const claimMembers = new Map<string, ClaimMember>();
    const claimOwners = new Map<bigint, bigint[]>();
    for (const row of db.claimMember.iter()) {
        claimMembers.set(`${row.claimEntityId}:${row.playerEntityId}`, row);
        if (row.owner) {
            const owners = claimOwners.get(row.claimEntityId);
            if (owners) owners.push(row.playerEntityId);
            else claimOwners.set(row.claimEntityId, [row.playerEntityId]);
        }
    }
    return {claimMembers, claimOwners};
}

/** Reads every relay table into a snapshot. */
export function readSnapshot(db: RelayRows): CraftSnapshot {
    const progress = new Map<bigint, CraftProgress>();
    for (const row of db.craftProgress.iter()) progress.set(row.entityId, row);

    const claims = new Map<bigint, ClaimInfo>();
    for (const row of db.claimInfo.iter()) claims.set(row.entityId, row);

    const {claimMembers, claimOwners} = readClaimMembers(db);

    const contributions: ContributionMap = new Map();
    for (const row of db.craftContribution.iter()) {
        let byPlayer = contributions.get(row.craftId);
        if (!byPlayer) {
            byPlayer = new Map();
            contributions.set(row.craftId, byPlayer);
        }
        byPlayer.set(row.playerId, BigInt(row.contribution));
    }

    const players = new Map<bigint, PlayerState>();
    for (const row of db.playerState.iter()) players.set(row.entityId, row);

    const regions = new Map<number, Region>();
    for (const row of db.region.iter()) regions.set(row.id, row);

    const allCraftMeta = [...db.craftMeta.iter()];
    const allCraftIds = new Set(allCraftMeta.map(craft => craft.entityId));

    return {
        crafts: allCraftMeta.filter(isOpen),
        allCraftIds,
        progress,
        claims,
        claimMembers,
        contributions,
        claimOwners,
        players,
        regions,
        builtAtMs: Date.now(),
    };
}

export interface PrismRelay {
    readonly connection: LiveConnection<DbConnection>;
    start(): void;
    stop(): void;
    /**
     * Marks the coalescer dirty so the next tick (within `snapshotIntervalMs`) runs, even though
     * nothing in prism itself changed — used to promptly reflect a `brico-app`-only change (a bounty
     * rule or loyalty reward edit) without a second timer.
     */
    mark(): void;
}

export interface PrismRelayOptions extends Pick<SupervisorOptions, "tokens" | "log" | "delayMs" | "maxDelayMs"> {
    target: SpacetimeTarget;
    /** How long row changes are coalesced before `onTick` runs. */
    snapshotIntervalMs: number;
    /** Reset each time the subscription applies (including after a reconnect), then fed every change; the consumer drains it from `onTick`. */
    cache: RowCache;
    recipes: RecipeIndex;
    /** Called once per coalesced tick, once the subscription has applied. */
    onTick(): void;
    /** How often to compare the cache against a full read of the connection's rows, adopting that read on drift. 0 disables. */
    reconcileIntervalMs: number;
}

const RELAY_TABLES = [
    tables.craftMeta,
    tables.craftProgress,
    tables.claimInfo,
    tables.claimMember,
    tables.craftContribution,
    tables.playerState,
    tables.region,
];

export function createPrismRelay(options: PrismRelayOptions): PrismRelay {
    const log: Logger = options.log.child("relay");
    const {cache} = options;
    let lastReconcileMs = Date.now();

    const registry = createRegistry({tokens: options.tokens, log: options.log});
    const live = registry.get({
        uri: options.target.uri,
        module: options.target.database,
        tokenNamespace: options.target.label,
        builder: () => DbConnection.builder(),
        tables,
        backoff: {minDelayMs: options.delayMs, maxDelayMs: options.maxDelayMs},
    });
    let resource: ReturnType<typeof live.request> | null = null;
    const ready = () => resource?.ready() === true && live.conn()?.isActive === true;

    const reconcile = () => {
        const stop = startStep("reconcile");
        const truth = readSnapshot(relayRows(live));
        const drift = findDrift(cache, truth, options.recipes);
        if (drift) {
            relayDriftTotal.inc();
            log.error("row cache drifted from the relay tables; adopting a full read", drift);
            cache.load(truth);
            coalescer.mark();
        }
        stop();
    };

    const rebuild = () => {
        if (!ready()) return;
        const stopTick = startStep("tick_total");
        options.onTick();
        stopTick();
        if (options.reconcileIntervalMs > 0 && Date.now() - lastReconcileMs >= options.reconcileIntervalMs) {
            lastReconcileMs = Date.now();
            reconcile();
        }
    };
    const coalescer = createCoalescer(rebuild, options.snapshotIntervalMs);

    // The resets of one apply arrive back to back, before `onReady`; this times them together.
    let stopBuildTimer: (() => void) | null = null;
    const timed = <T>(listener: TableListener<T>): TableListener<T> => ({
        reset(rows) {
            stopBuildTimer ??= snapshotBuildDuration.startTimer();
            listener.reset(rows);
        },
        batch: batch => listener.batch(batch),
    });
    live.listen(tables.craftMeta, timed(feedListener(cache.craftMeta, coalescer.mark)));
    live.listen(tables.craftProgress, timed(feedListener(cache.craftProgress, coalescer.mark)));
    live.listen(tables.craftContribution, timed(feedListener(cache.craftContribution, coalescer.mark)));
    live.listen(tables.claimInfo, timed(feedListener(cache.claimInfo, coalescer.mark)));
    live.listen(tables.claimMember, timed(feedListener(cache.claimMember, coalescer.mark)));
    live.listen(tables.region, timed(feedListener(cache.region, coalescer.mark)));
    // A player's `online` flag and region churn constantly and nothing reads them; only a rename
    // changes what a row says, so only that wakes the coalescer.
    live.listen(tables.playerState, timed({
        reset(rows) {
            cache.playerState.reset(rows);
            coalescer.mark();
        },
        batch(batch) {
            applyBatch(cache.playerState, batch);
            if (batch.inserts.length > 0 || batch.deletes.length > 0 || batch.updates.some(({before, after}) => before.name !== after.name)) coalescer.mark();
        },
    }));

    return {
        connection: live,
        start() {
            coalescer.start();
            resource = live.request({key: "brico-bot:relay", tables: RELAY_TABLES.map(wholeTable)});
            resource.onReady(isReady => {
                if (!isReady) return;
                stopBuildTimer?.();
                stopBuildTimer = null;
                lastReconcileMs = Date.now();
                coalescer.flush();
                log.info("initial snapshot applied", {
                    openCrafts: cache.baseRows.size,
                    claims: cache.snapshot.claims.size,
                    claimMembers: cache.snapshot.claimMembers.size,
                    contributingCrafts: cache.snapshot.contributions.size,
                    players: cache.snapshot.players.size,
                    regions: cache.snapshot.regions.size,
                });
            });
        },
        stop() {
            coalescer.stop();
            resource?.dispose();
            registry.dispose();
        },
        mark: coalescer.mark,
    };
}
