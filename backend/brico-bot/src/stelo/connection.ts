/**
 * connection.ts — the bot's third SpacetimeDB connection, to Stelo, where escrowed bounty money
 * lives. The only reducer it calls is `create_transfer`.
 */
import {createRegistry, feedListener, type LiveConnection, type SupervisorOptions, wholeTable} from "@bctb/live";
import {DbConnection, tables} from "@brico/bindings/stelo";

import type {SteloConfig} from "../config.ts";
import type {Logger} from "../log.ts";
import type {SteloAuth} from "./auth.ts";
import type {SteloCache} from "./stelo-cache.ts";

/** The SDK types a procedure `Result` as `Ok | Err` but deserializes it as `{ok}` or `{err}`; this reads it as the latter. */
function unwrapResult<Ok>(result: unknown): {ok: Ok; err?: undefined} | {ok?: undefined; err: string} {
    return result as {ok: Ok} | {err: string};
}

export interface SteloConnection {
    readonly live: LiveConnection<DbConnection>;
    /** True while the subscription is applied. */
    readonly isLive: boolean;
    /** Hex identity this connection authenticated as; Stelo's `create_app_ticket` / the dev seed need it. */
    readonly identityHex: string | null;
    /** Sends one transfer (`pending = false`, idempotency key `ref`, `memo` starting with `ref`) and resolves when the reducer commits. */
    createTransfer(args: {fromAccountId: bigint; toAccountId: bigint; steloAmount: bigint; ref: string; memo: string}): Promise<void>;
    /** Accounts on one ledger whose address starts with `address`, from Stelo's public directory (no membership needed). */
    searchAddress(address: string, ledgerId: bigint): Promise<SteloDirectoryHit[]>;
    /** Up to 10 accounts on one ledger whose address or primary-user name starts with `term`; `scope` limits it to usernames or addresses. */
    searchAccounts(term: string, ledgerId: bigint, scope?: "Username" | "Address"): Promise<SteloDirectoryHit[]>;
    /** One account's public directory entry, or `undefined` if it does not exist. */
    lookupAccount(accountId: bigint): Promise<SteloDirectoryHit | undefined>;
    stop(): void;
}

/** An account as Stelo's public directory shows it. */
export interface SteloDirectoryHit {
    accountId: bigint;
    address: string;
    ledgerId: bigint;
    kind: {tag: string};
    primaryUsername: string | undefined;
}

export interface SteloConnectionOptions extends Pick<SupervisorOptions, "log" | "delayMs" | "maxDelayMs"> {
    config: SteloConfig;
    /** Supplies the dial token and is told about connect outcomes. */
    auth: SteloAuth;
    /** Reset each time the subscription applies (including after a reconnect), then fed every change. */
    cache: SteloCache;
    /** Called whenever Stelo's rows change, so the Stelo step re-runs. */
    onRowsChanged(): void;
}

export function startSteloConnection(options: SteloConnectionOptions): SteloConnection {
    const log: Logger = options.log.child("stelo");
    const {target} = options.config;
    const {cache} = options;
    const registry = createRegistry({tokens: options.auth.tokens, log: options.log});
    const live = registry.get({
        uri: target.uri,
        module: target.database,
        tokenNamespace: target.label,
        // Registered before the supervisor's own callbacks, so these run first, as `auth` expects.
        builder: () =>
            DbConnection.builder()
                .onConnect(() => options.auth.noteConnected())
                .onConnectError((_ctx, error) => options.auth.noteConnectError(error)),
        tables,
        backoff: {minDelayMs: options.delayMs, maxDelayMs: options.maxDelayMs},
    });
    const identityHex = () => live.identity()?.toHexString() ?? null;

    live.listen(tables.myAccounts, feedListener(cache.accounts));
    live.listen(tables.myAccountsMembers, feedListener(cache.members));
    live.listen(tables.myTransfers, feedListener(cache.transferRows));
    live.listen(tables.user, feedListener(cache.users));
    live.listen(tables.ledger, feedListener(cache.ledgers));

    const resource = live.request(
        {key: "brico-bot:stelo", tables: [tables.myAccounts, tables.myAccountsMembers, tables.myTransfers, tables.user, tables.ledger].map(wholeTable)},
        {onChange: options.onRowsChanged},
    );
    resource.onReady(ready => {
        if (!ready) return;
        log.info("initial subscription applied", {
            identity: identityHex() ?? "?",
            accounts: live.count(tables.myAccounts).toString(),
            transfers: live.count(tables.myTransfers).toString(),
        });
    });
    const isLive = () => resource.ready() && live.conn()?.isActive === true;
    /** The connection for a call, or a throw when it is not live. */
    const liveConn = (): DbConnection => {
        const conn = live.conn();
        if (!conn?.isActive || !resource.ready()) throw new Error("unavailable: stelo connection is not live");
        return conn;
    };

    async function searchAccounts(term: string, ledgerId: bigint, scope?: "Username" | "Address"): Promise<SteloDirectoryHit[]> {
        const conn = liveConn();
        const result = unwrapResult<SteloDirectoryHit[]>(await conn.procedures.accountSearch({term, ledgerId, scope: scope && {tag: scope}}));
        if (result.err !== undefined) throw new Error(result.err);
        return result.ok;
    }

    return {
        live,
        get isLive() {
            return isLive();
        },
        get identityHex() {
            return identityHex();
        },
        async createTransfer({fromAccountId, toAccountId, steloAmount, ref, memo}) {
            const conn = liveConn();
            await conn.reducers.createTransfer({
                sendingAccountId: fromAccountId,
                receivingAccountId: toAccountId,
                amount: steloAmount,
                memo,
                idempotencyKey: ref,
                pending: false,
            });
        },
        searchAddress: (address, ledgerId) => searchAccounts(address, ledgerId, "Address"),
        searchAccounts,
        async lookupAccount(accountId) {
            const conn = liveConn();
            const result = unwrapResult<SteloDirectoryHit>(await conn.procedures.accountLookup({accountId}));
            if (result.err !== undefined) {
                if (result.err === "account not found") return undefined;
                throw new Error(result.err);
            }
            return result.ok;
        },
        stop: () => {
            resource.dispose();
            registry.dispose();
        },
    };
}
