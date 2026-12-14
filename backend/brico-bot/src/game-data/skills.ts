/** skills.ts — skill id → display name index, read from offline BSATN game data. */
import {GameTables, liveLookup, type Lookup, type StaticStore} from "./store.ts";

/** `RecipeStatic.skillId` → that skill's display name. */
export type SkillNameIndex = Lookup<number, string>;

/** Rejects if `skill_desc` can't be loaded; afterwards the index follows the store. */
export async function loadSkillNameIndex(store: StaticStore): Promise<SkillNameIndex> {
    await store.load(GameTables.skill);
    return liveLookup(store.derived([GameTables.skill], () =>
        new Map((store.peek(GameTables.skill) ?? []).map(skill => [skill.id, skill.name]))));
}
