/**
 * app-cache.test.ts — the `brico-app` mirror after random row operations, against state written
 * out directly from the table rows and against the drift check's fresh read, plus what `drain()`
 * reports.
 */
import assert from "node:assert/strict";
import {test} from "node:test";
import {Identity, Timestamp} from "spacetimedb";

import type {Logger} from "../log.ts";
import {fakeTable} from "../testing/fake-table.ts";
import {type AppCache, createAppCache, findAppDrift, readAppCache, tripleKey} from "./app-cache.ts";

function rng(seed: number) {
    let state = seed;
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 2 ** 32;
    };
}

const identity = (n: number) => new Identity(n.toString(16).padStart(64, "0"));
const ACCOUNTS = [identity(1), identity(2), identity(3)];
const warnings: string[] = [];
const spyLog: Logger = {debug() {}, info() {}, warn: message => void warnings.push(message), error() {}, child: () => spyLog};

function tables(cache: AppCache) {
    const t = {
        allLinkedIntegration: fakeTable<any>(r => String(r.id), cache.linkedIntegration),
        allBountyRule: fakeTable<any>(r => r.id, cache.bountyRule),
        allCraftBountyOverride: fakeTable<any>(r => String(r.craftId), cache.craftBountyOverride),
        allCraftBountyAssignment: fakeTable<any>(r => String(r.craftId), cache.craftBountyAssignment),
        allPrivateCraftBountyAssignment: fakeTable<any>(r => String(r.craftId), cache.privateCraftBountyAssignment),
        allCraftBountyEntitlement: fakeTable<any>(r => String(r.id), cache.craftBountyEntitlement),
        allLoyaltyReward: fakeTable<any>(r => String(r.id), cache.loyaltyReward),
        allLoyaltyRule: fakeTable<any>(r => String(r.id), cache.loyaltyRule),
        allLoyaltyBonusTotal: fakeTable<any>(r => String(r.id), cache.loyaltyBonusTotal),
        allBountyEntitlementTotal: fakeTable<any>(r => String(r.id), cache.bountyEntitlementTotal),
    };
    return {
        ...t,
        /** A fresh cache read from the tables, as the drift check builds one. */
        truth: () => readAppCache(ref => (t as Record<string, {iter(): Iterable<unknown>}>)[ref.accessorName].iter()),
        /** Resets every feed, as a subscription applying does. */
        reset: () => {
            for (const table of Object.values(t)) table.reset();
        },
    };
}

/**
 * The mirrored maps written out from the tables' rows without the cache's feeds, so a bug in a
 * feed's setter can't hide on both sides. `bountyRules` is left to the drift comparison.
 */
function expectedState(t: ReturnType<typeof tables>) {
    const rows = (table: {iter(): Iterable<any>}) => [...table.iter()];
    const byTriple = (list: any[]) => new Map(list.map(r => [tripleKey(r.payerAccountIdentity, r.payeePlayerId, r.currency), r]));
    const loyaltyRules = new Map<string, any[]>();
    for (const rule of rows(t.allLoyaltyRule).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
        const key = rule.payerAccountIdentity.toHexString();
        loyaltyRules.set(key, [...(loyaltyRules.get(key) ?? []), rule]);
    }
    return {
        playerAccounts: new Map(rows(t.allLinkedIntegration)
            .filter(r => r.provider === "bitcraft-rel" && r.revokedAt === undefined)
            .map(r => [BigInt(r.externalId), r.accountIdentity])),
        overrides: new Map(rows(t.allCraftBountyOverride).map(r => [r.craftId, r])),
        assignments: new Map([
            ...rows(t.allCraftBountyAssignment).map(r => [r.craftId, {...r, private: false}] as const),
            ...rows(t.allPrivateCraftBountyAssignment).map(r => [r.craftId, {...r, private: true}] as const),
        ]),
        entitlements: new Map(rows(t.allCraftBountyEntitlement).map(r => [`${r.craftId}:${r.playerId}:${r.currency}`, r])),
        loyaltyRewards: byTriple(rows(t.allLoyaltyReward)),
        loyaltyRules,
        entitlementTotals: byTriple(rows(t.allBountyEntitlementTotal)),
        loyaltyBonusTotals: byTriple(rows(t.allLoyaltyBonusTotal)),
    };
}

const flatRule = (id: string, account: Identity, filterJson: string, extra: object = {}) => ({
    id, accountIdentity: account, priority: 0, filterJson, private: false,
    value: {tag: "Flat", value: {ratioNumerator: 1n, ratioDenominator: 4n, currency: "hex-coin"}}, deletedAt: undefined, ...extra,
});

for (const seed of [1, 2, 3, 4]) {
    test(`the cache equals a fresh full read after random operations (seed ${seed})`, () => {
        const rand = rng(seed);
        const int = (n: number) => Math.floor(rand() * n);
        const pick = <T>(items: readonly T[]): T => items[int(items.length)]!;
        const chance = (p: number) => rand() < p;

        const cache = createAppCache(spyLog);
        const t = tables(cache);
        // Ledger rows are unique per (payer, payee, currency) in the module, so their ids are that key here.
        const triple = () => {
            const row = {payerAccountIdentity: pick(ACCOUNTS), payeePlayerId: BigInt(200 + int(3)), currency: pick(["hex-coin", "stelo"])};
            return {...row, id: tripleKey(row.payerAccountIdentity, row.payeePlayerId, row.currency)};
        };
        const tripleId = () => triple().id;

        const operations: (() => void)[] = [
            // At most one active link per player in the module, so each link id owns one player here.
            () => {
                const id = int(3);
                t.allLinkedIntegration.upsert({id: BigInt(id), accountIdentity: pick(ACCOUNTS), provider: pick(["bitcraft-rel", "bitcraft-rel", "discord"]), externalId: String(200 + id), revokedAt: chance(0.3) ? Timestamp.now() : undefined});
            },
            () => t.allLinkedIntegration.remove(String(int(3))),
            () => t.allBountyRule.upsert(flatRule(`rule${int(3)}`, pick(ACCOUNTS), JSON.stringify(pick([{field: "tier", cmp: "gte", value: 2}, {field: "payout", cmp: "gte", value: 1}])), {priority: int(2), deletedAt: chance(0.2) ? Timestamp.now() : undefined})),
            () => t.allBountyRule.remove(`rule${int(3)}`),
            () => t.allCraftBountyOverride.upsert({craftId: BigInt(int(4)), accountIdentity: pick(ACCOUNTS), ratioNumerator: BigInt(1 + int(2)), ratioDenominator: 2n, currency: "hex-coin", private: false}),
            () => t.allCraftBountyOverride.remove(String(int(4))),
            // A craft moving between the two assignment tables, delivering either table's change first.
            () => {
                const craftId = BigInt(int(4));
                const row = {craftId, ratioNumerator: BigInt(1 + int(2)), ratioDenominator: 4n, currency: "hex-coin", assignedByAccountIdentity: pick(ACCOUNTS)};
                const [into, other] = chance(0.5) ? [t.allCraftBountyAssignment, t.allPrivateCraftBountyAssignment] : [t.allPrivateCraftBountyAssignment, t.allCraftBountyAssignment];
                if (chance(0.5)) {
                    into.upsert(row);
                    other.remove(String(craftId));
                } else {
                    other.remove(String(craftId));
                    into.upsert(row);
                }
            },
            () => t.allCraftBountyAssignment.remove(String(int(4))),
            () => {
                const craftId = BigInt(int(4)), playerId = BigInt(200 + int(3));
                t.allCraftBountyEntitlement.upsert({id: `${craftId}:${playerId}`, craftId, playerId, currency: "hex-coin", lastAssignedEffort: BigInt(int(100)), updatedAt: Timestamp.now()});
            },
            () => t.allCraftBountyEntitlement.remove(`${int(4)}:${200 + int(3)}`),
            () => t.allLoyaltyReward.upsert({...triple(), ratioNumerator: 21n, ratioDenominator: 20n, updatedAt: Timestamp.now()}),
            () => t.allLoyaltyReward.remove(tripleId()),
            // A rule id may change payer: both payers' rule lists change.
            () => t.allLoyaltyRule.upsert({id: BigInt(int(3)), payerAccountIdentity: pick(ACCOUNTS), currency: "hex-coin", spec: {tag: "EffortThreshold", value: {allCurrencies: chance(0.5), threshold: BigInt(int(100))}}, bonusRatioNumerator: 1n, bonusRatioDenominator: 50n, updatedAt: Timestamp.now()}),
            () => t.allLoyaltyRule.remove(String(int(3))),
            () => t.allLoyaltyBonusTotal.upsert({...triple(), bonusRatioNumerator: 1n, bonusRatioDenominator: 40n, updatedAt: Timestamp.now()}),
            () => t.allLoyaltyBonusTotal.remove(tripleId()),
            () => t.allBountyEntitlementTotal.upsert({...triple(), total: 1n, totalEffort: BigInt(int(100)), remainderNumerator: 0n, remainderDenominator: 1n, updatedAt: Timestamp.now()}),
            () => t.allBountyEntitlementTotal.remove(tripleId()),
            // A subscription reapplying after a reconnect.
            () => pick([t.allLinkedIntegration, t.allBountyRule, t.allCraftBountyAssignment, t.allPrivateCraftBountyAssignment, t.allLoyaltyRule, t.allBountyEntitlementTotal]).reset(),
        ];

        for (let batch = 0; batch < 300; batch++) {
            for (let i = 1 + int(5); i > 0; i--) pick(operations)();
            assert.equal(findAppDrift(cache, t.truth()), null, `drift after batch ${batch}`);
            const expected = expectedState(t);
            for (const name of Object.keys(expected) as (keyof typeof expected)[]) {
                assert.deepStrictEqual(cache.state[name], expected[name], `${name} after batch ${batch}`);
            }
        }
    });
}

test("drain reports what changed and then resets", () => {
    const cache = createAppCache(spyLog);
    const t = tables(cache);
    t.reset();
    assert.equal(cache.drain().full, true, "a reset is a full pass");
    assert.deepEqual(cache.drain(), {full: false, resolveAll: false, overrideCrafts: new Set(), assignmentCrafts: new Set(), totals: new Map(), loyaltyRulePayers: new Set()});

    t.allCraftBountyOverride.upsert({craftId: 7n, accountIdentity: ACCOUNTS[0], ratioNumerator: 1n, ratioDenominator: 2n, currency: "hex-coin", private: false});
    t.allCraftBountyAssignment.upsert({craftId: 8n, ratioNumerator: 1n, ratioDenominator: 2n, currency: "hex-coin", assignedByAccountIdentity: ACCOUNTS[0]});
    t.allBountyEntitlementTotal.upsert({id: 1n, payerAccountIdentity: ACCOUNTS[1], payeePlayerId: 201n, currency: "stelo", total: 1n, totalEffort: 4n, remainderNumerator: 0n, remainderDenominator: 1n, updatedAt: Timestamp.now()});
    t.allLoyaltyRule.upsert({id: 1n, payerAccountIdentity: ACCOUNTS[2], currency: "stelo", spec: {tag: "EffortThreshold", value: {allCurrencies: false, threshold: 5n}}, bonusRatioNumerator: 1n, bonusRatioDenominator: 50n, updatedAt: Timestamp.now()});
    t.allLoyaltyReward.upsert({id: 1n, payerAccountIdentity: ACCOUNTS[2], payeePlayerId: 201n, currency: "stelo", ratioNumerator: 21n, ratioDenominator: 20n, updatedAt: Timestamp.now()});

    const delta = cache.drain();
    assert.deepEqual([...delta.overrideCrafts], [7n]);
    assert.deepEqual([...delta.assignmentCrafts], [8n]);
    assert.deepEqual([...delta.totals.keys()], [tripleKey(ACCOUNTS[1], 201n, "stelo")]);
    assert.deepEqual([...delta.loyaltyRulePayers], [ACCOUNTS[2].toHexString()]);
    assert.equal(delta.resolveAll, false, "overrides, assignments and loyalty rows never re-resolve every craft");
    assert.equal(cache.drain().overrideCrafts.size, 0);

    t.allLinkedIntegration.upsert({id: 1n, accountIdentity: ACCOUNTS[0], provider: "bitcraft-rel", externalId: "200", revokedAt: undefined});
    assert.equal(cache.drain().resolveAll, true);
    assert.equal(cache.state.playerAccounts.get(200n)?.isEqual(ACCOUNTS[0]), true);

    t.allLinkedIntegration.upsert({id: 1n, accountIdentity: ACCOUNTS[0], provider: "bitcraft-rel", externalId: "200", revokedAt: Timestamp.now()});
    assert.equal(cache.drain().resolveAll, true);
    assert.equal(cache.state.playerAccounts.size, 0, "a revoked link no longer resolves");
});

test("a bounty rule is usable only with a valid filter that does not depend on the bounty it assigns, and its failure is reported once", () => {
    warnings.length = 0;
    const cache = createAppCache(spyLog);
    const t = tables(cache);
    t.reset();

    t.allBountyRule.upsert(flatRule("good", ACCOUNTS[0], JSON.stringify({field: "tier", cmp: "gte", value: 2})));
    t.allBountyRule.upsert(flatRule("circular", ACCOUNTS[0], JSON.stringify({field: "payout", cmp: "gte", value: 1})));
    t.allBountyRule.upsert(flatRule("broken", ACCOUNTS[0], "{not json"));
    assert.deepEqual(cache.state.bountyRules.get(ACCOUNTS[0].toHexString())?.map(spec => spec.id), ["good"]);
    t.allBountyRule.upsert(flatRule("good", ACCOUNTS[0], JSON.stringify({field: "tier", cmp: "gte", value: 3})));
    assert.equal(cache.state.bountyRules.get(ACCOUNTS[0].toHexString())?.length, 1);
    assert.equal(warnings.length, 2, "each unusable rule warns once, however often rules are rebuilt");

    t.allBountyRule.upsert(flatRule("good", ACCOUNTS[0], JSON.stringify({field: "tier", cmp: "gte", value: 3}), {deletedAt: Timestamp.now()}));
    assert.equal(cache.state.bountyRules.has(ACCOUNTS[0].toHexString()), false, "a tombstoned rule is gone");
});

test("a craft's assignment survives the old table's delete arriving after the new table's insert", () => {
    const cache = createAppCache(spyLog);
    const t = tables(cache);
    const row = {craftId: 9n, ratioNumerator: 1n, ratioDenominator: 4n, currency: "hex-coin", assignedByAccountIdentity: ACCOUNTS[0]};
    t.allCraftBountyAssignment.upsert(row);
    t.allPrivateCraftBountyAssignment.upsert(row);
    t.allCraftBountyAssignment.remove("9");
    assert.equal(cache.state.assignments.get(9n)?.private, true);
});

test("a reset of one table replaces only that table and makes the next drain full", () => {
    const cache = createAppCache(spyLog);
    const t = tables(cache);
    const row = (craftId: bigint) => ({craftId, ratioNumerator: 1n, ratioDenominator: 4n, currency: "hex-coin", assignedByAccountIdentity: ACCOUNTS[0]});
    t.allCraftBountyAssignment.upsert(row(1n));
    t.allPrivateCraftBountyAssignment.upsert(row(2n));
    t.allCraftBountyOverride.upsert({craftId: 3n, accountIdentity: ACCOUNTS[0], ratioNumerator: 1n, ratioDenominator: 2n, currency: "hex-coin", private: false});
    cache.drain();

    // Rows the cache missed: a reset adopts them, and drops what the table no longer holds.
    t.allCraftBountyAssignment.rows.clear();
    t.allCraftBountyAssignment.rows.set("4", row(4n));
    t.allCraftBountyAssignment.reset();
    assert.deepEqual([...cache.state.assignments.keys()].sort(), [2n, 4n], "the private table's assignment survives");
    assert.equal(cache.state.overrides.size, 1);
    assert.equal(cache.drain().full, true);
    assert.equal(cache.drain().full, false, "only the drain right after a reset is full");
    assert.equal(findAppDrift(cache, t.truth()), null);

    t.allLoyaltyRule.upsert({id: 1n, payerAccountIdentity: ACCOUNTS[1], currency: "stelo", spec: {tag: "EffortThreshold", value: {allCurrencies: false, threshold: 5n}}, bonusRatioNumerator: 1n, bonusRatioDenominator: 50n, updatedAt: Timestamp.now()});
    t.allLoyaltyRule.rows.clear();
    t.allLoyaltyRule.reset();
    assert.equal(cache.state.loyaltyRules.size, 0);
    assert.equal(cache.drain().full, true);
});
