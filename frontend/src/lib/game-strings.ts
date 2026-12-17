/**
 * Display labels for sum-type tags (`ItemDesc.rarity.tag`, `CsvStatEntry.id.tag`, …). Row translation
 * never touches tags, which stay canonical in the data; a tag is shown in two steps: tag → official
 * English name (`@bctb/i18n`'s `*Name` functions and name tables; stats come from
 * `character_stat_desc`), then English name → active data locale (`translateGameText`).
 *
 * The `*Label` functions do both and are reactive. Sort, filter, compare and build URLs with the
 * `*Name` functions instead.
 */
import {
    characterStatNames,
    collectibleTypeName,
    deployableTypeName,
    equipmentSlotName,
    rarityName,
    skillCategoryName,
    statName as statNameFrom,
    surfaceTypeName,
} from "@bctb/i18n";
import {BitCraftTables, derivedTableLookup} from "~/lib/bitcraft-data";
import {translateGameText} from "~/lib/game-text";

export {collectibleTypeName, deployableTypeName, equipmentSlotName, rarityName, skillCategoryName, surfaceTypeName};

const statNames = derivedTableLookup(BitCraftTables.CharacterStatDesc, characterStatNames);

/** English name for a stat tag, from `character_stat_desc`. Reactive. */
export const statName = (tag: string | undefined) => statNameFrom(statNames(), tag);

export const statLabel = (tag: string | undefined) => translateGameText(statName(tag));
export const collectibleTypeLabel = (tag: string | undefined) => translateGameText(collectibleTypeName(tag));
export const rarityLabel = (tag: string | undefined) => translateGameText(rarityName(tag));
export const equipmentSlotLabel = (tag: string | undefined) => translateGameText(equipmentSlotName(tag));
export const skillCategoryLabel = (tag: string | undefined) => translateGameText(skillCategoryName(tag));
export const deployableTypeLabel = (tag: string | undefined) => translateGameText(deployableTypeName(tag));
export const surfaceTypeLabel = (tag: string | undefined) => translateGameText(surfaceTypeName(tag));
