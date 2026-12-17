/**
 * main.ts — brico-bot's entrypoint.
 *
 * A long-running process: it dials two SpacetimeDB modules, keeps them alive, and runs the shared
 * filter engine over the join.
 *
 * The BitAuth/Discord link HTTP server below (`createLinkHttpServer`) is a consumer of the
 * `brico-app` connection, not of the bridge, so it starts and stops independently of the
 * relay/watch-matching machinery. A future Discord bot or report HTTP API attaches the same way:
 * each is a *consumer* of an existing connection, started after it and shut down with it.
 */
import {createFileTokenStore} from "@bctb/live/node";
import {createAppCache} from "./app/app-cache.ts";
import {createBountyEngine} from "./app/bounty-sink.ts";
import {startBricoAppConnection} from "./app/connection.ts";
import {startEntropySeeder} from "./app/entropy-seeder.ts";
import {createEscrowCache} from "./app/escrow-cache.ts";
import {createNotificationSink} from "./app/notification-sink.ts";
import {createAccountWatchSource} from "./app/watch-source.ts";
import {createDiscordOAuthClient} from "./auth/discord-oauth.ts";
import {createOidcClient} from "./auth/oidc-client.ts";
import {combineSinks, createBridge, createLoggingSink} from "./bridge.ts";
import {loadConfig, loadEnvFile} from "./config.ts";
import {commands as discordCommands} from "./discord/commands/index.ts";
import {createDisplayManager} from "./discord/display-manager.ts";
import {createIconRenderer} from "./discord/icon-composite.ts";
import {buildDiscordInstallAuthorizeUrl, resolveInstalledGuildId} from "./discord/install.ts";
import {createInteractionsHandler} from "./discord/interactions.ts";
import {createDiscordNotificationSink} from "./discord/notification-sink.ts";
import {registerGuildCommands} from "./discord/register-guild-commands.ts";
import {createDiscordRestClient} from "./discord/rest-client.ts";
import {syncAllGuildCommands} from "./discord/sync-guild-commands.ts";
import {loadItemIconIndex} from "./game-data/item-icons.ts";
import {loadRecipeDisplayIndex, loadRecipeIndex} from "./game-data/recipes.ts";
import {loadBuildingTierIndex} from "./game-data/buildings.ts";
import {loadSkillNameIndex} from "./game-data/skills.ts";
import {createGameDataStore} from "./game-data/store.ts";
import {createLinkHttpServer} from "./http-server.ts";
import {createLogger} from "./log.ts";
import {timeReducerCall} from "./metrics.ts";
import {createPrismRelay, type PrismRelay} from "./relay/prism.ts";
import {createRowCache} from "./relay/row-cache.ts";
import {createSteloAuth, type SteloAuth} from "./stelo/auth.ts";
import {startSteloConnection, type SteloConnection} from "./stelo/connection.ts";
import {createSteloManager, type SteloManager} from "./stelo/manager.ts";
import {createSteloCache} from "./stelo/stelo-cache.ts";

async function main(): Promise<void> {
    const envFile = loadEnvFile();
    const config = loadConfig();
    const log = createLogger(config.logLevel);

    if (envFile) log.info("loaded env file", {file: envFile});
    log.info("starting brico-bot bridge worker", {
        node: process.version,
        prism: `${config.prism.uri}/${config.prism.database}`,
        bricoApp: config.bricoApp ? `${config.bricoApp.uri}/${config.bricoApp.database}` : "(disabled)",
        stelo: config.stelo ? `${config.stelo.target.uri}/${config.stelo.target.database}` : "(disabled)",
        discordBot: config.discordBot ? "(enabled)" : "(disabled)",
        snapshotIntervalMs: config.snapshotIntervalMs,
        stateDir: config.stateDir,
        gameDataDir: config.gameDataDir,
    });

    // Loaded once, up front, and fatal on failure: every craft's `effortRequired`/`skill`/`tier`/
    // `item` is derived from this, so a bridge that started matching without it would silently
    // treat every craft as effort-0 and item-less rather than failing loudly.
    const gameData = createGameDataStore(config.gameDataDir);
    const recipes = await loadRecipeIndex(gameData);
    log.info("loaded static recipe data", {gameDataDir: config.gameDataDir, recipes: recipes.size});

    // Recipe/skill/icon display data for the Discord features; loaded even when the bot is disabled.
    const recipeNames = await loadRecipeDisplayIndex(gameData);

    const skillNames = await loadSkillNameIndex(gameData);
    const buildingTiers = await loadBuildingTierIndex(gameData);

    // Backs `GET /icons/:shape/:id.webp`.
    const itemIcons = await loadItemIconIndex(gameData);
    const iconRenderer = createIconRenderer(config.assetCdnBase);

    const tokens = createFileTokenStore(config.stateDir);
    const supervisor = {
        tokens,
        log,
        delayMs: config.reconnectDelayMs,
        maxDelayMs: config.reconnectMaxDelayMs,
    };

    // Forward reference: `app`'s own callbacks are only ever invoked later (once its socket is
    // live), by which point `relay` below is already assigned — this lets `app` (constructed first,
    // so the watch source can consult it from the very first prism snapshot) reach `relay.mark()`
    // without restructuring construction order.
    let relay: PrismRelay | undefined;
    const appCache = createAppCache(log.child("app"));
    const escrowCache = createEscrowCache();

    // The brico-app connection comes up first so the watch source can consult it from the very
    // first prism snapshot. Non-blocking — the socket dials in the background — and an unreachable
    // or disabled brico-app leaves the prism half of the bridge entirely untouched.
    const app = startBricoAppConnection({
        ...supervisor,
        target: config.bricoApp,
        cache: appCache,
        escrow: escrowCache,
        reconcileIntervalMs: config.reconcileIntervalMs,
        onRowsChanged: () => {
            log.debug("brico-app rows changed");
            // No second timer: piggyback on prism's own coalesced tick, so a rule/reward edit with
            // no coincidental prism activity still lands within one `snapshotIntervalMs`.
            relay?.mark();
        },
        // Forward reference: `discordBot`/`discordRest` are declared below but assigned before the socket is live.
        onReady: () => {
            if (!discordBot || !discordRest) return;
            const conn = app.live?.conn();
            if (!conn) return;
            void syncAllGuildCommands({rest: discordRest, applicationId: discordBot.applicationId, conn, log: log.child("discord")}).catch(cause => {
                log.error("guild command resync failed", {error: cause instanceof Error ? cause.message : String(cause)});
            });
        },
    });
    if (app.disabledReason) log.warn("brico-app half of the bridge is not running", {reason: app.disabledReason});

    // Local copy so closures below can narrow it (TS won't narrow `config.discordBot` across them).
    const discordBot = config.discordBot;

    // Shared REST client for all outgoing Discord calls.
    const discordRest = discordBot ? createDiscordRestClient(discordBot.token) : null;

    // The Stelo connection holds escrowed bounty money. It needs brico-app too, since every transfer
    // is recorded there first; without either, escrowed currencies simply never get funded.
    let stelo: SteloConnection | null = null;
    let steloAuth: SteloAuth | null = null;
    let steloManager: SteloManager | null = null;
    if (config.stelo && config.bricoApp) {
        const steloCache = createSteloCache();
        steloAuth = createSteloAuth({config: config.stelo, tokens, log});
        steloAuth.start();
        stelo = startSteloConnection({
            log,
            delayMs: supervisor.delayMs,
            maxDelayMs: supervisor.maxDelayMs,
            auth: steloAuth,
            config: config.stelo,
            cache: steloCache,
            onRowsChanged: () => relay?.mark(),
        });
        steloManager = createSteloManager({
            config: config.stelo,
            app,
            stelo,
            escrow: escrowCache,
            steloCache,
            playerAccounts: () => appCache.state.playerAccounts,
            playerName: playerId => cache.snapshot.players.get(playerId)?.name,
            discord: discordRest ? {rest: discordRest, frontendOrigin: new URL(config.linkReturnUrl).origin} : undefined,
            log,
        });
    } else if (config.stelo) {
        log.warn("Stelo escrow is disabled because brico-app is disabled");
    }

    // The BitAuth/Discord OAuth relying-party HTTP surface. Independent of the bridge/watch
    // matching below; it only ever calls `noteIntegrationLinkExternal` on the same `brico-app`
    // connection.
    const bitauthClient = config.bitauth
        ? createOidcClient({
            issuer: config.bitauth.issuer,
            clientId: config.bitauth.clientId,
            clientSecret: config.bitauth.clientSecret,
            redirectUri: config.bitauth.redirectUri,
            scope: config.bitauth.scope,
        })
        : null;
    const discordOAuthClient = config.discordOAuth ? createDiscordOAuthClient(config.discordOAuth) : null;
    if (!bitauthClient) log.warn("BitAuth linking is disabled — set BITAUTH_CLIENT_ID/BITAUTH_CLIENT_SECRET to enable it");
    if (!discordOAuthClient) log.warn("Discord OAuth linking is disabled — set DISCORD_OAUTH_CLIENT_ID/DISCORD_OAUTH_CLIENT_SECRET to enable it");

    // Slash commands. No gateway: interactions arrive as signed HTTP POSTs on the HTTP server below.
    const discordInteractions = discordBot && discordRest
        ? createInteractionsHandler({
            publicKey: discordBot.publicKey,
            leaves: discordCommands,
            deps: {
                log: log.child("discord"),
                app,
                linkReturnUrl: config.linkReturnUrl,
                rest: discordRest,
                applicationId: discordBot.applicationId,
                players: () => cache.snapshot.players,
                appCache,
                directTransfers: steloManager?.direct,
            },
            log: log.child("discord"),
        })
        : null;
    if (!discordInteractions) log.warn("Discord bot is disabled — set DISCORD_BOT_TOKEN/DISCORD_PUBLIC_KEY/DISCORD_APPLICATION_ID to enable it");

    // Self-serve install flow. Requires the client secret: the token exchange is how the granted guild
    // is trusted, so the callback's own `guild_id` query param is never used.
    const installClientSecret = discordBot?.installClientSecret ?? null;
    const discordInstall = discordBot && discordRest && installClientSecret
        ? {
            buildAuthorizeUrl: () => buildDiscordInstallAuthorizeUrl({
                applicationId: discordBot.applicationId,
                redirectUri: `${config.httpBaseUrl}/discord/install/callback`,
            }),
            resolveInstalledGuildId: (code: string) => resolveInstalledGuildId({
                applicationId: discordBot.applicationId,
                clientSecret: installClientSecret,
                redirectUri: `${config.httpBaseUrl}/discord/install/callback`,
                code,
            }),
            onInstalled: async ({guildId}: {guildId: string}) => {
                const conn = app.live?.conn();
                if (!conn) throw new Error("brico-app connection is not live");
                await timeReducerCall("upsert_discord_guild_install", conn.reducers.upsertDiscordGuildInstall({guildId, commandMode: "flat"}));
                await registerGuildCommands(discordRest, discordBot.applicationId, guildId, "flat");
            },
        }
        : null;
    if (discordBot && discordRest && !installClientSecret) {
        log.warn("Discord self-serve install is disabled — set DISCORD_BOT_CLIENT_SECRET to enable /discord/install (the manual invite flow still works without it)");
    }

    // Periodically refreshes `/crafts display` messages from the bridge's per-snapshot rows (`onRowsComputed`).
    const displayManager = config.discordBot && discordRest
        ? createDisplayManager({
            app,
            rest: discordRest,
            recipeNames,
            skillNames,
            buildingTiers,
            frontendOrigin: new URL(config.linkReturnUrl).origin,
            botHttpBaseUrl: config.httpBaseUrl,
            assetCdnBase: config.assetCdnBase,
            log: log.child("discord"),
        })
        : null;

    // Discord half of the notification sink; combined with the in-site sink below.
    const discordNotificationSink = config.discordBot && discordRest
        ? createDiscordNotificationSink({
            app,
            rest: discordRest,
            recipeNames,
            skillNames,
            buildingTiers,
            frontendOrigin: new URL(config.linkReturnUrl).origin,
            log: log.child("discord"),
        })
        : null;

    const linkHttp = createLinkHttpServer({
        host: config.httpHost,
        port: config.httpPort,
        log: log.child("http"),
        returnUrl: config.linkReturnUrl,
        returnUrlAllowedOrigins: config.linkReturnUrlAllowedOrigins,
        bitauth: bitauthClient,
        discordOAuth: discordOAuthClient,
        noteExternalLink: async ({code, externalId, externalHandle}) => {
            const conn = app.live?.conn();
            if (!conn) throw new Error("brico-app connection is not live");
            await timeReducerCall("note_integration_link_external", conn.reducers.noteIntegrationLinkExternal({code, externalId, externalHandle}));
        },
        accountForLinkCode: code => {
            const conn = app.live?.conn();
            if (!conn) return undefined;
            for (const row of conn.db.allIntegrationLinkRequest.iter()) {
                if (row.code === code) return row.accountIdentity;
            }
            return undefined;
        },
        linkAdditionalBitauthAccounts: async ({accountIdentity, accounts}) => {
            const conn = app.live?.conn();
            if (!conn) throw new Error("brico-app connection is not live");
            for (const {sub, name} of accounts) {
                try {
                    await timeReducerCall("link_integration", conn.reducers.linkIntegration({
                        accountIdentity,
                        provider: "bitcraft-rel",
                        externalId: sub,
                        externalHandle: name,
                    }));
                } catch (cause) {
                    log.warn("linking additional BitAuth character failed", {sub, error: cause instanceof Error ? cause.message : String(cause)});
                }
            }
        },
        discordInteractions,
        discordInstall,
        icons: {index: itemIcons, renderer: iconRenderer},
    });
    linkHttp.start();

    const watches = createAccountWatchSource(app, log.child("watches"));

    const bounty = createBountyEngine(app, appCache, log, steloManager ? {escrow: escrowCache, gate: steloManager.funding, status: steloManager.fundingStatus} : undefined);

    const cache = createRowCache(recipes);
    const bridge = createBridge({
        log,
        cache,
        watches,
        sink: combineSinks(
            createLoggingSink(log),
            createNotificationSink(app, log),
            ...(discordNotificationSink ? [discordNotificationSink] : []),
        ),
        recipes,
        bounty,
        stelo: steloManager ?? undefined,
        appCache,
        onRowsComputed: rows => displayManager?.onRowsComputed(rows),
    });

    relay = createPrismRelay({
        ...supervisor,
        target: config.prism,
        snapshotIntervalMs: config.snapshotIntervalMs,
        cache,
        recipes,
        reconcileIntervalMs: config.reconcileIntervalMs,
        onTick: () => bridge.onTick(),
    });
    relay.start();

    // Time-based Stelo work (payout sweeps, retry backoff, resending an unechoed transfer) has no row change to trigger it.
    const steloTimer = steloManager ? setInterval(() => relay?.mark(), 10_000) : null;
    steloTimer?.unref();

    const entropySeeder = startEntropySeeder(app, log, 60_000);

    const heartbeat = config.heartbeatMs > 0
        ? setInterval(() => {
            log.info(`heartbeat prism=${relay.connection.status()} bricoApp=${app.live?.status() ?? "disabled"} stelo=${stelo?.live.status() ?? "disabled"} ${bridge.describe()}`);
        }, config.heartbeatMs)
        : null;

    let shuttingDown = false;
    const shutdown = (signal: string) => {
        if (shuttingDown) return;
        shuttingDown = true;
        log.info("shutting down", {signal, summary: bridge.describe()});
        if (heartbeat) clearInterval(heartbeat);
        if (steloTimer) clearInterval(steloTimer);
        entropySeeder.stop();
        displayManager?.stop();
        linkHttp.stop();
        relay.stop();
        app.stop();
        stelo?.stop();
        steloAuth?.stop();
        // Give the SDK's close frames a moment, then exit rather than trusting every handle to be
        // released — a bridge worker that hangs on SIGTERM gets SIGKILLed by its supervisor anyway.
        setTimeout(() => process.exit(0), 250).unref();
    };
    process.on("SIGINT", () => shutdown("SIGINT"));
    process.on("SIGTERM", () => shutdown("SIGTERM"));

    // A rejected promise inside an SDK callback must not silently leave the bridge half-alive.
    process.on("unhandledRejection", reason => {
        log.error("unhandled rejection", {error: reason instanceof Error ? reason.stack ?? reason.message : String(reason)});
    });
}

main().catch(cause => {
    console.error(cause);
    process.exit(1);
});
