// Uploader, icon and context core shared by the Svelte uploader and context modules, kept free of
// comments, picker, composer, viewers and lit-html so importing `CalmLensUploader` bundles nothing else.

export {
  createUploadController,
  type UploaderProps,
} from "./BrowserUpload";
export { widgetButtons } from "./Button";
export { mergeClassNames, syncClassNames } from "./ClassNames";
export { toInputAccept } from "./FileAccept";
export {
  ICON_ATTRIBUTES,
  type IconName,
  iconPath,
  mergeIcons,
  OUTCOME_ICONS,
  type WidgetIcons,
} from "./Icons";
export { localeCode, localeDirection, resolveLocaleMessages } from "./Locale";
export {
  describeUploader,
  describeUploadItem,
  isUploadItemBusy,
  resolveMessages,
} from "./Messages";
export { type UploadController, withProvidedOptions } from "./UploadController";
export {
  closeUploaderDialog,
  focusUploader,
  openUploaderDialog,
  uploaderModalParts,
  uploaderSurface,
} from "./UploaderModal";
export { syncUploaderTheme, uploaderThemeKey } from "./UploaderTheme";
