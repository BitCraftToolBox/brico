/**
 * The SharedWorker that holds the prism relay connection for every tab of the origin.
 */
import {serveSharedRegistry} from "@bctb/live/worker";
import {PRISM_SERVER} from "./prism";

serveSharedRegistry({servers: [PRISM_SERVER]});
