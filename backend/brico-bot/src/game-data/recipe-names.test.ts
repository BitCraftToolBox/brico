/**
 * Checks the shipped game data against the naming rules in `@bctb/model` that work around
 * placeholder-less recipe names. A failure here means a game update added a new generic name or
 * moved Animal Swill: review the new recipes, then update `GENERIC_RECIPE_NAMES` or
 * `ANIMAL_SWILL_ITEM_ID`.
 */
import {ANIMAL_SWILL_ITEM_ID, GENERIC_RECIPE_NAMES, hasNamePlaceholder} from "@bctb/model";
import assert from "node:assert/strict";
import path from "node:path";
import {test} from "node:test";

import {PACKAGE_ROOT} from "../config.ts";
import {createGameDataStore, GameTables} from "./store.ts";

/** The BSATN checkout the bot reads by default (`BRICO_BOT_GAME_DATA_DIR`'s default). */
const store = createGameDataStore(path.resolve(PACKAGE_ROOT, "../../frontend/public/bsatn/static"));

test("every crafting recipe name without placeholders is a known generic name", async () => {
    const recipes = await store.load(GameTables.craftingRecipe);
    const unknown = new Map<string, number[]>();
    for (const recipe of recipes) {
        if (hasNamePlaceholder(recipe.name) || GENERIC_RECIPE_NAMES.has(recipe.name)) continue;
        unknown.set(recipe.name, [...(unknown.get(recipe.name) ?? []), recipe.id]);
    }
    assert.deepEqual(Object.fromEntries(unknown), {}, "new placeholder-less recipe names (name → recipe ids)");
});

test("ANIMAL_SWILL_ITEM_ID is Animal Swill and still made by generic recipes", async () => {
    const [items, recipes] = await Promise.all([store.load(GameTables.item), store.load(GameTables.craftingRecipe)]);
    assert.equal(items.find(item => item.id === ANIMAL_SWILL_ITEM_ID)?.name, "Animal Swill");
    const generic = recipes.filter(r => !hasNamePlaceholder(r.name) && r.craftedItemStacks[0]?.itemId === ANIMAL_SWILL_ITEM_ID);
    assert.ok(generic.length > 0, "no generic recipe makes Animal Swill any more; the special case can go");
});
