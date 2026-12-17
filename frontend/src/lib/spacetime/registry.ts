/**
 * The app's connection registry. The prism relay is read-only here, so tabs share it through
 * `live.worker.ts` (one socket and one subscription per resource for all tabs); `brico-app` calls
 * reducers and stays in each tab. Without SharedWorker support everything stays in the tab.
 */
import {type ConnectionRegistry, createLocalStorageTokenStore, createMemoryTokenStore, createRegistry} from "@bctb/live";
import {createSharedRegistry} from "@bctb/live/remote";
import {isServer} from "solid-js/web";
import {PRISM_SERVER} from "~/lib/spacetime/prism";

export function createAppRegistry(): ConnectionRegistry {
    if (isServer) return createRegistry({tokens: createMemoryTokenStore(), ssr: true});
    const tokens = createLocalStorageTokenStore();
    const local = createRegistry({tokens});
    if (import.meta.env.VITE_SHARED_LIVE === "false") return local;
    return createSharedRegistry({
        worker: () => new SharedWorker(new URL("./live.worker.ts", import.meta.url), {type: "module", name: "brico-live"}),
        shared: [PRISM_SERVER],
        local,
        tokens,
    });
}
