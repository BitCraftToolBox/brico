import {UI_LOCALES} from "@bctb/i18n/lingui";
import {formatter} from "@lingui/format-po";
import {defineConfig} from "@lingui/solid/config";

/**
 * UI-string catalogs (Lingui): one per language BitCraft ships (`UI_LOCALES` in `@bctb/i18n`), so
 * Crowdin has somewhere to deliver each, plus the `zu` pseudolocale. These are BCP-47, unlike the
 * game-text `DATA_LOCALES` (upstream CSV file names, with Japanese as `jp`).
 *
 * Locales other than `en` may be untranslated: an empty `msgstr` falls back to the message id,
 * which is the English source, so an untranslated catalog renders as English.
 */
export default defineConfig({
    locales: [...UI_LOCALES, "zu"],
    sourceLocale: "en",
    orderBy: "messageId",
    format: formatter({lineNumbers: false}),
    catalogs: [
        {
            path: "src/locales/{locale}/messages",
            include: ["src"],
        },
    ],
});
