/**
 * Checks recipe display names over the shipped game data. A recipe name without placeholders is
 * completed with its output (or its input, for the names `GENERIC_RECIPE_NAMES` says so); a new
 * such name is reported as a test diagnostic, to review whether it should take its input instead.
 */
import {ANIMAL_SWILL_ITEM_ID, GENERIC_RECIPE_NAMES, hasNamePlaceholder} from "@bctb/model";
import assert from "node:assert/strict";
import path from "node:path";
import {test} from "node:test";

import {PACKAGE_ROOT} from "../config.ts";
import {loadRecipeDisplayIndex} from "./recipes.ts";
import {createGameDataStore, GameTables} from "./store.ts";

/** The BSATN checkout the bot reads by default (`BRICO_BOT_GAME_DATA_DIR`'s default). */
const store = createGameDataStore(path.resolve(PACKAGE_ROOT, "../../frontend/public/bsatn/static"));

test("every recipe without placeholders gets a name that says what it makes or unpacks", async t => {
    const [recipes, names] = await Promise.all([store.load(GameTables.craftingRecipe), loadRecipeDisplayIndex(store)]);
    const bare: number[] = [];
    const unlisted = new Map<string, number>();
    for (const recipe of recipes) {
        if (hasNamePlaceholder(recipe.name) || recipe.craftedItemStacks.length === 0) continue;
        if (names.get(recipe.id)?.name === recipe.name) bare.push(recipe.id);
        if (!GENERIC_RECIPE_NAMES.has(recipe.name)) unlisted.set(recipe.name, (unlisted.get(recipe.name) ?? 0) + 1);
    }
    assert.deepEqual(bare, [], "recipes whose name stayed the bare template (recipe ids)");
    for (const [name, count] of unlisted) {
        t.diagnostic(`"${name}" (${count} recipes) is not in GENERIC_RECIPE_NAMES, so it is completed with the output; check that this reads right`);
    }
});

test("ANIMAL_SWILL_ITEM_ID is Animal Swill and still made by generic recipes", async () => {
    const [items, recipes] = await Promise.all([store.load(GameTables.item), store.load(GameTables.craftingRecipe)]);
    assert.equal(items.find(item => item.id === ANIMAL_SWILL_ITEM_ID)?.name, "Animal Swill");
    const generic = recipes.filter(r => !hasNamePlaceholder(r.name) && r.craftedItemStacks[0]?.itemId === ANIMAL_SWILL_ITEM_ID);
    assert.ok(generic.length > 0, "no generic recipe makes Animal Swill any more; the special case can go");
});
