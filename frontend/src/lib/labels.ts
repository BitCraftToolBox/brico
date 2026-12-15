/**
 * Labels: display text resolvable from either translation system (`@bctb/i18n`'s `Label`). Game
 * vocabulary (`gameText(msg\`Items\`)`) goes through the game catalogs, unless a UI translator
 * overrides that label in Crowdin; see `docs/I18N.md`.
 *
 * Resolve inside a component with `useLabel()`. Outside one (a `msg` descriptor built at module
 * scope, say) store the `Label` and resolve at render time, never at construction, or it freezes
 * at the wrong locale.
 */

import {gameLabel, type Label, type LabelTranslators, resolveLabel} from "@bctb/i18n";
import {i18n} from "@lingui/core";
import {useLingui} from "@lingui/solid";
import {translateGameText} from "~/lib/game-text";

export {type GameLabel, isGameLabel, type Label, labelSource} from "@bctb/i18n";

/**
 * Marks a `msg` descriptor as game vocabulary (`@bctb/i18n`'s `gameLabel`). Pass `source` only when
 * the game words it differently: `gameText(msg\`Experience\`, "EXP")`.
 */
export const gameText = gameLabel;

/** Resolves a `Label` to display text. */
export type LabelResolver = (label: Label | string) => string;

/**
 * Returns a resolver for `Label` values, reactive on both the UI locale (Lingui's Solid context) and
 * the data locale. Call it inside JSX or a computation; a cached string does not follow the locale.
 */
export function useLabel(): LabelResolver {
    const {_} = useLingui();
    const translators: LabelTranslators = {ui: d => _(d), game: translateGameText};
    return label => resolveLabel(label, translators);
}

const globalTranslators: LabelTranslators = {ui: d => i18n._(d), game: translateGameText};

/**
 * Non-hook form of `useLabel`, for module-scope helpers that build JSX outside a component body
 * (e.g. `breadcrumb()`). Uses the module-global Lingui instance, so, as with the bare `t` macro
 * (see i18n.ts), the caller must call `trackUILocale()` first for reactivity.
 */
export function labelText(label: Label | string): string {
    return resolveLabel(label, globalTranslators);
}
