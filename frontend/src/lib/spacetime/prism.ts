/**
 * prism's relay module: the live mirror of BitCraft's crafting and claim data.
 */
import type {ServerDescriptor} from "@bctb/live";
import {DbConnection, tables} from "@bctb/prism-bindings";

/** A table reference from the generated query builder, also a whole-table query. */
export type PrismTable = (typeof tables)[keyof typeof tables];

/** One prism query: a whole table, a `.where(...)`-narrowed table, or raw SQL. */
export type PrismQuery = string | PrismTable | ReturnType<PrismTable["where" | "leftSemijoin"]>;

export type PrismConnection = InstanceType<typeof DbConnection>;

/**
 * `VITE_RELAY_HOST`/`VITE_RELAY_MODULE` point this at a local relay for development. The token
 * namespace `prism` is part of the localStorage key of the identity tabs already hold. The identity
 * is anonymous, so a token the relay rejects is dropped and the next dial gets a new one.
 */
export const PRISM_SERVER: ServerDescriptor<PrismConnection> = {
    uri: import.meta.env.VITE_RELAY_HOST as string ?? "https://st.prism.brico.app",
    module: import.meta.env.VITE_RELAY_MODULE as string ?? "prism-release",
    tokenNamespace: "prism",
    builder: () => DbConnection.builder(),
    tables,
    dropTokenOnConnectError: true,
};
