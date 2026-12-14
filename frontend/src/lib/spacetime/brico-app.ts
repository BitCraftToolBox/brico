/**
 * brico's own module: account and identity, linked integrations, saved craft filters and
 * watches, bounty rules and payouts, comments.
 *
 * Connections are normally OIDC-authenticated (SpacetimeAuth): `lib/account/state.tsx` seeds the
 * token with `primeToken` before the first dial.
 */
import type {ServerDescriptor} from "@bctb/live";
import {DbConnection, tables} from "@brico/bindings/brico-app";
import {PRISM_SERVER} from "~/lib/spacetime/prism";

/** A table reference from the generated query builder, also a whole-table query. */
export type BricoAppTable = (typeof tables)[keyof typeof tables];

export type BricoAppConnection = InstanceType<typeof DbConnection>;

/**
 * Defaults to the prism host, where `brico-app` is deployed. Set `VITE_BRICO_APP_HOST` and
 * `VITE_BRICO_APP_MODULE` in `frontend/.env.local` to use a local `spacetime start`.
 *
 * A stored token whose first dial fails is dropped (it has most likely expired), so the retry is
 * anonymous and resources that need no login, such as the public bounty view, still come up.
 */
export const BRICO_APP_SERVER: ServerDescriptor<BricoAppConnection> = {
    uri: import.meta.env.VITE_BRICO_APP_HOST as string ?? PRISM_SERVER.uri,
    module: import.meta.env.VITE_BRICO_APP_MODULE as string ?? "brico-app",
    tokenNamespace: "brico-app",
    builder: () => DbConnection.builder(),
    tables,
    dropTokenOnConnectError: true,
};
