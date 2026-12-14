/**
 * recipes.ts — the static half of a craft's recipe, read from `CraftingRecipeDesc`.
 */
import {type CargoDesc, type CraftingRecipeDesc, type ItemDesc, ItemType} from "@bctb/bindings/region/types";
import type {TableDef} from "@bctb/static-data";
import type {CraftInputItem} from "@brico/crafts/filter";
import type {IconShape} from "@brico/crafts/icon-render";
import {craftingRecipeDisplayName} from "@brico/crafts/names";
import type {RecipeStatic} from "@brico/crafts/subject";

import {GameTables, liveLookup, type Lookup, type StaticStore} from "./store.ts";

export type {RecipeStatic};

/** `"item:<id>"` or `"cargo:<id>"` for one recipe stack */
function keyFor(stack: {itemId: number; itemType: ItemType}): string {
    return `${stack.itemType.tag === ItemType.Item.tag ? "item" : "cargo"}:${stack.itemId}`;
}

/** A stack's item category, or `null` when its `ItemDesc`/`CargoDesc` row hasn't resolved. */
function tagFor(
    stack: {itemId: number; itemType: ItemType} | undefined,
    items: ReadonlyMap<number, ItemDesc>,
    cargo: ReadonlyMap<number, CargoDesc>,
): string | null {
    if (!stack) return null;
    const desc = stack.itemType.tag === ItemType.Item.tag ? items.get(stack.itemId) : cargo.get(stack.itemId);
    return desc?.tag ?? null;
}

function itemNameFor(
    stack: {itemId: number; itemType: ItemType} | undefined,
    items: ReadonlyMap<number, ItemDesc>,
    cargo: ReadonlyMap<number, CargoDesc>,
): string | undefined {
    if (!stack) return undefined;
    const desc = stack.itemType.tag === ItemType.Item.tag ? items.get(stack.itemId) : cargo.get(stack.itemId);
    return desc?.name;
}

/** Key into `ItemIconIndex` (`item-icons.ts`) for a recipe's output icon. */
export interface RecipeIconRef {
    shape: IconShape;
    id: number;
}

function iconRefFor(stack: {itemId: number; itemType: ItemType} | undefined): RecipeIconRef | null {
    if (!stack) return null;
    return {shape: stack.itemType.tag === ItemType.Item.tag ? "item" : "cargo", id: stack.itemId};
}

function toStatic(
    recipe: CraftingRecipeDesc,
    items: ReadonlyMap<number, ItemDesc>,
    cargo: ReadonlyMap<number, CargoDesc>,
): RecipeStatic {
    const requirement = recipe.levelRequirements[0];
    const stack = recipe.craftedItemStacks[0];
    const inputItems: CraftInputItem[] = recipe.consumedItemStacks.map(input => ({
        key: keyFor(input),
        tag: tagFor(input, items, cargo),
    }));
    return {
        effortRequired: recipe.actionsRequired,
        skillId: requirement?.skillId ?? null,
        buildingType: recipe.buildingRequirement?.buildingType ?? null,
        levelRequired: requirement?.level ?? 0,
        itemKey: stack ? keyFor(stack) : null,
        itemTag: tagFor(stack, items, cargo),
        inputItems,
    };
}

/** `craft_meta.recipeId` → the static facts about that recipe. */
export type RecipeIndex = Lookup<number, RecipeStatic>;

export interface RecipeDisplayInfo {
    /** See `@brico/crafts/names`'s `craftingRecipeDisplayName`. */
    name: string;
    /** `null` when the recipe crafts nothing (some recipe rows have an empty `craftedItemStacks`). */
    icon: RecipeIconRef | null;
}

/** `craft_meta.recipeId` → display info (name + icon). */
export type RecipeDisplayIndex = Lookup<number, RecipeDisplayInfo>;

const RECIPE_TABLES: readonly TableDef<unknown>[] = [GameTables.craftingRecipe, GameTables.item, GameTables.cargo];

/** Rejects if a table can't be loaded; afterwards the returned index follows the store. */
async function deriveFromRecipes<V>(
    store: StaticStore,
    build: (recipe: CraftingRecipeDesc, items: ReadonlyMap<number, ItemDesc>, cargo: ReadonlyMap<number, CargoDesc>) => V,
): Promise<Lookup<number, V>> {
    await Promise.all(RECIPE_TABLES.map(def => store.load(def)));
    return liveLookup(store.derived(RECIPE_TABLES, () => {
        const items = store.index(GameTables.item, "id", true);
        const cargo = store.index(GameTables.cargo, "id", true);
        return new Map((store.peek(GameTables.craftingRecipe) ?? []).map(recipe => [recipe.id, build(recipe, items, cargo)]));
    }));
}

export function loadRecipeIndex(store: StaticStore): Promise<RecipeIndex> {
    return deriveFromRecipes(store, toStatic);
}

/** Presentation-only recipe names/icons, kept out of `RecipeStatic`/`CraftSubject` since filters never use them. */
export function loadRecipeDisplayIndex(store: StaticStore): Promise<RecipeDisplayIndex> {
    return deriveFromRecipes(store, (recipe, items, cargo) => {
        const output = recipe.craftedItemStacks[0];
        return {
            name: craftingRecipeDisplayName(
                recipe.name,
                itemNameFor(output, items, cargo),
                itemNameFor(recipe.consumedItemStacks[0], items, cargo),
                recipe.buildingRequirement?.buildingType ?? null,
            ),
            icon: iconRefFor(output),
        };
    });
}
