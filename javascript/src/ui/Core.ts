// Core functionality shared by the web bindings.

export type {
  AssetDisplay,
  AssetDocumentOptions,
  AssetImageOptions,
  AssetImageSource,
  AssetOptions,
  AssetSessionState,
  AssetSpreadsheetOptions,
  AssetVideoOptions,
  AssetView,
  MediaPlayback,
} from "./Asset";
export {
  AssetSession,
  assetAlt,
  getAssetAspectRatio,
  getAssetView,
  getAssetViewKey,
  getPeakHeights,
  getPlayedPercent,
  INSTANT_LOAD_MS,
  isImageReady,
  pickAssetSource,
} from "./Asset";
export type { AudioOptions, AudioView } from "./Audio";
export { getAudioView } from "./Audio";
export type { ImageResizeOptions } from "./BrowserResize";
export { createUploadController } from "./BrowserUpload";
export type { WidgetClassNames } from "./ClassNames";
export { clearClassNames, mergeClassNames, syncClassNames } from "./ClassNames";
export { renderWidgetCrashFallback } from "./ErrorFallback";
export type { FileType, UploadOptionsByType, UploadTypeOptions } from "./FileAccept";
export { isFileAccepted, toInputAccept } from "./FileAccept";
export type { IconName, WidgetIcons } from "./Icons";
export {
  ICON_ATTRIBUTES,
  ICONS,
  iconAttributes,
  iconPath,
  mergeIcons,
  OUTCOME_ICONS,
} from "./Icons";
export type { ImageOptions, ImageView } from "./Image";
export { getImageView, IMAGE_PLACEHOLDER_PROPERTY, placeholderCssValue } from "./Image";
export type { WidgetLoading } from "./LazyMount";
export { whenNearViewport } from "./LazyMount";
export type {
  CalmLensLocale,
  CalmLensLocaleMessages,
  LocaleDirection,
  LocaleInput,
} from "./Locale";
export {
  clearLocaleAttributes,
  getRegisteredLocale,
  isRtlLocale,
  localeCode,
  localeDirection,
  registerLocale,
  resolveLocaleMessages,
  syncLocaleAttributes,
} from "./Locale";
export { AUDIO_STYLES, MEDIA_STYLES } from "./MediaStyles";
export type { CalmLensMessages, UploaderView, UploadItemView } from "./Messages";
export {
  DEFAULT_MESSAGES,
  describeUploader,
  describeUploadItem,
  formatBytes,
  formatMessage,
  getDropzoneHint,
  getUploadItemMessage,
  getUploadItemOutcome,
  isUploadItemBusy,
  resolveMessages,
} from "./Messages";
export { type FirstPressOptions, startOnFirstPress } from "./music/FirstPress";
export { MUSIC_STYLES } from "./music/Styles";
export {
  createMusicPlayer,
  type MusicPlayer,
  type MusicPlayerOptions,
  renderMusicPlayer,
} from "./music/Widget";
export { createProgressFetch, type ProgressFetchOptions } from "./ProgressFetch";
export type {
  AssetDisplayOptions,
  AssetEventHandlers,
  AssetProps,
  UploaderDisplayOptions,
  UploaderProps,
} from "./Props";
export { ASSET_FILE_ICON_SIZE } from "./Props";
export { PICKER_STYLES } from "./picker/Styles";
export type {
  ResumableUploadOptions,
  ResumableUploadRecord,
  ResumableUploadStorage,
} from "./ResumableUpload";
export type {
  MentionCandidate,
  MentionOptions,
  RichTextBlock,
  RichTextInline,
} from "./RichTextParse";
export { parseRichText } from "./RichTextParse";
export { ASSET_STYLES, CALMLENS_STYLES, UPLOADER_STYLES } from "./Styles";
export type { CalmLensTheme } from "./Theme";
export { CALMLENS_THEME, resolveTheme } from "./Theme";
export { toTrustedHtml } from "./TrustedHtml";
export type {
  CalmLensProvidedOptions,
  CalmLensUpload,
  CropOptions,
  CustomUploadContext,
  CustomUploadResult,
  UploadClient,
  UploadControllerOptions,
  UploadFile,
  UploadItem,
  UploadNotice,
  UploadSnapshot,
  UploadStage,
} from "./UploadController";
export {
  UploadController,
  withProvidedOptions,
} from "./UploadController";
export type { UploaderThemeOptions } from "./UploaderTheme";
export { syncUploaderTheme, uploaderColorScheme, uploaderThemeKey } from "./UploaderTheme";
export type { VideoOptions, VideoView } from "./Video";
export { getVideoView } from "./Video";
export type {
  VirtualGridInput,
  VirtualWindowInput,
  VirtualWindowRange,
} from "./VirtualWindow";
export { computeVirtualGridRange, computeVirtualRange } from "./VirtualWindow";
export type { VttThumbnailCue } from "./VttThumbnails";
export { parseVttThumbnails } from "./VttThumbnails";
export { VIEWER_RULES } from "./viewers/ViewerStyles";
export { WIDGET_STYLES } from "./WidgetStyles";
