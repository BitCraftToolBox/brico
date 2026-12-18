/**
 * The app's game-text locale state (`@bctb/i18n/solid`), reading the game's catalogs from the asset
 * CDN. Client-only: the server always renders English. See `docs/I18N.md`.
 */
import {createGameText} from "@bctb/i18n/solid";
import {httpSource} from "@bctb/static-data";
import {ASSET_CDN_BASE} from "~/lib/bitcraft-utils";

export const gameText = createGameText({source: httpSource(`${ASSET_CDN_BASE}/I18N`)});

/** The data locale whose text is displayed. Reactive. */
export const activeDataLocale = gameText.activeDataLocale;

/** Requests a data locale; `activeDataLocale` follows once its catalog has loaded. Throws on the server. */
export const setActiveDataLocale = gameText.setDataLocale;

/** True while a locale switch is waiting on its catalog. */
export const dataTranslationsPending = gameText.pending;

/** A locale's catalog (`undefined` while loading, on failure, and for `en`), starting its download. */
export const translationsFor = gameText.catalogFor;

/**
 * Translates one exact English game string into the active data locale; returns it unchanged on a
 * miss. For text that row translation can't reach: sum-type tags (via `~/lib/game-strings`) and app
 * labels that reuse the game's wording (via `gameText()` in `~/lib/labels`). Reactive.
 */
export const translateGameText = gameText.text;
