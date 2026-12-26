// The framework-agnostic core of the upload widget and `CalmLensAsset`. `calmlens/react`,
// `calmlens/vue`, `calmlens/svelte` and `calmlens/elements` render it;
// import it directly to build your own UI on the same upload queue, asset views and viewers.

import type { AssetAvailability } from "./client/CalmLensTypes";
import type { CalmLensUpload, UploadItem, UploadSnapshot } from "./ui/BrowserUpload";
import type { CommentsApiError, RatingSummary, WidgetAuthor, WidgetPost } from "./ui/comments/Api";
import type { ComposerSubmittedResult } from "./ui/composer/Widget";
import type { PickedAsset } from "./ui/picker/Api";

export { assetWidget } from "./asset/Elements";
export { chatWidget } from "./chat/Elements";
export { commentsWidget } from "./comments/Element";
export { composerWidget } from "./composer/Elements";
export { cropperWidget } from "./cropper/Elements";
export { filmstripWidget } from "./filmstrip/Elements";
export { audioWidget, videoWidget } from "./media/Elements";
export { pageStripWidget } from "./pages/Elements";
export { photoEditorWidget } from "./photos/Elements";
export { mediaPickerWidget } from "./picker/Elements";
export { reviewQueueWidget } from "./queue/Elements";
export { reportDialogWidget } from "./report/Elements";
export { reviewsWidget } from "./reviews/Element";
export type { MountedViewerKind } from "./ui/AssetViewerMount";
export {
  AssetViewerMount,
  getMountedViewerOptions,
  isMountedViewerKind,
} from "./ui/AssetViewerMount";
export {
  type AttachableWidget,
  type AttachedWidget,
  attach,
  type RenderedAttributes,
  renderWidget,
} from "./ui/Attach";
export { widgetButtons } from "./ui/Button";
export * from "./ui/Core";
export * from "./ui/chat";
export * from "./ui/comments";
export * from "./ui/composer";
export * from "./ui/cropper";
export * from "./ui/filmstrip";
export { imageWidget } from "./ui/ImageWidget";
export type { HlsLoader, PdfLoaders } from "./ui/MediaLibraries";
export { enableHls, enablePdf } from "./ui/MediaLibraries";
export { MediaStreamPlayer } from "./ui/MediaStream";
export * from "./ui/pages";
export * from "./ui/photos";
export * from "./ui/picker";
export * from "./ui/queue";
export * from "./ui/report";
export * from "./ui/reviews";
export * from "./ui/ServerPreview";
export * from "./ui/SiteTheme";
export * from "./ui/ThemeColors";
export type { TimelineOptions, TimelineRange } from "./ui/timeline";
export * from "./ui/viewers";
export * from "./ui/waveform";
export { uploaderWidget } from "./uploader/Elements";
export {
  documentViewerWidget,
  documentWidget,
  spreadsheetViewerWidget,
  spreadsheetWidget,
  textViewerWidget,
  textWidget,
} from "./viewers/Elements";
export { waveformWidget } from "./waveform/Elements";

// The events of every widget, so a listener on an attached widget's element knows its `detail`
declare global {
  interface HTMLElementEventMap {
    "calmlens-uploaded": CustomEvent<CalmLensUpload>;
    "calmlens-rejected": CustomEvent<UploadItem>;
    "calmlens-failed": CustomEvent<UploadItem>;
    "calmlens-removed": CustomEvent<UploadItem>;
    "calmlens-change": CustomEvent<UploadSnapshot>;
    "calmlens-load": CustomEvent<undefined>;
    "calmlens-error": CustomEvent<Error>;
    "calmlens-availability-change": CustomEvent<AssetAvailability>;
    "calmlens-age-confirm-request": CustomEvent<undefined>;
    "calmlens-play": CustomEvent<undefined>;
    "calmlens-ended": CustomEvent<undefined>;
    "calmlens-timeupdate": CustomEvent<number>;
    "calmlens-select": CustomEvent<PickedAsset[]>;
    "calmlens-cancel": CustomEvent<undefined>;
    "calmlens-selection-change": CustomEvent<PickedAsset[]>;
    "calmlens-comment-posted": CustomEvent<WidgetPost>;
    "calmlens-session-change": CustomEvent<WidgetAuthor | null>;
    "calmlens-count-change": CustomEvent<number>;
    "calmlens-load-error": CustomEvent<CommentsApiError>;
    "calmlens-sign-in-request": CustomEvent<undefined>;
    "calmlens-review-posted": CustomEvent<WidgetPost>;
    "calmlens-summary-change": CustomEvent<RatingSummary>;
    "calmlens-submitted": CustomEvent<ComposerSubmittedResult>;
    "calmlens-text-change": CustomEvent<string>;
    "calmlens-attachments-change": CustomEvent<readonly File[]>;
    "calmlens-composer-error": CustomEvent<unknown>;
    "calmlens-unavailable": CustomEvent<undefined>;
  }
}
