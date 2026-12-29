// Minimal context helpers shared by `src/svelte/context.js` without pulling uploader UI or floating-ui.

import { mergeClassNames, type WidgetClassNames } from "./ClassNames";
import { mergeIcons, type WidgetIcons } from "./Icons";
import type { LocaleInput } from "./Locale";

interface Look {
  icons?: WidgetIcons;
  classNames?: WidgetClassNames;
  locale?: LocaleInput;
}

/** How a widget looks: its own options, over what `setCalmLensContext` gave. */
export const withProvidedLook = (provided: Look | undefined, own: Look): Look => ({
  icons: mergeIcons(provided?.icons, own.icons),
  classNames: mergeClassNames(provided?.classNames, own.classNames),
  locale: own.locale ?? provided?.locale,
});

export { mergeClassNames } from "./ClassNames";
export { mergeIcons } from "./Icons";
export { withProvidedOptions } from "./UploadController";
export { withUploadDefaults } from "./UploadDefaults";
