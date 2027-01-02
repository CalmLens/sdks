// Angular directives for every CalmLens widget. An option that only tells the app something is an
// output, under its own name, and every other option is an input.
import { Directive, EventEmitter, input, Output } from "@angular/core";
import {
  type AssetHandle,
  type AssetHostOptions,
  type AudioHostOptions,
  type ChatHandle,
  type ChatOptions,
  type CommentsHandle,
  type CommentsOptions,
  type ComposerHandle,
  type ComposerOptions,
  type CropperHandle,
  type CropperOptions,
  type DocumentViewerOptions,
  type FilmstripHandle,
  type FilmstripOptions,
  hostedAsset,
  hostedAudio,
  hostedChat,
  hostedComments,
  hostedComposer,
  hostedCropper,
  hostedDocument,
  hostedFilmstrip,
  hostedImage,
  hostedMediaPicker,
  hostedPageStrip,
  hostedPhotoEditor,
  hostedReportDialog,
  hostedReviewQueue,
  hostedReviews,
  hostedSpreadsheet,
  hostedText,
  hostedUploader,
  hostedVideo,
  hostedWaveform,
  type ImageHostOptions,
  type MediaPickerHandle,
  type MediaPickerOptions,
  type PageStripOptions,
  type PhotoEditorHandle,
  type PhotoEditorOptions,
  type PlayerHandle,
  type ReportDialogHandle,
  type ReportDialogOptions,
  type ReviewQueueHandle,
  type ReviewQueueOptions,
  type ReviewsHandle,
  type ReviewsOptions,
  type SpreadsheetViewerOptions,
  type TextViewerOptions,
  type UploaderHandle,
  type UploaderOptions,
  type VideoHostOptions,
  type WaveformHandle,
  type WaveformOptions,
} from "../hosted.js";
import { CalmLensWidget } from "./Widget.js";

export * from "../ui.js";
export { type CalmLensDefaults, provideCalmLens } from "./Defaults.js";
export { type CalmLensUploads, injectCalmLensUpload } from "./Upload.js";
export { CalmLensWidget, type WidgetRef } from "./Widget.js";
export type {
  AssetHandle,
  ChatHandle,
  CommentsHandle,
  ComposerHandle,
  CropperHandle,
  FilmstripHandle,
  MediaPickerHandle,
  PhotoEditorHandle,
  PlayerHandle,
  ReportDialogHandle,
  ReviewQueueHandle,
  ReviewsHandle,
  UploaderHandle,
  WaveformHandle,
};

type EventOf<Option> = Parameters<Extract<Option, (...values: never[]) => unknown>>[0];

/**
 * Shows any asset from its asset URL (public or signed), natively in the page: images, websites,
 * video and audio with their adaptive stream, documents, text and spreadsheets, or a preview still
 * or file icon. It reads `{src}/info` once mounted, unless `info` is given. Age-restricted content
 * stays behind its blurred placeholder and a reveal button; content the CDN refuses shows the
 * unavailable notice. `renderUnavailable` and `renderAgeGate`
 * return notices of your own.
 */
@Directive({
  selector: "cl-asset",
  exportAs: "clAsset",
  host: { style: "display: block" },
})
export class CalmLensAsset extends CalmLensWidget<AssetHostOptions, AssetHandle> {
  readonly src = input<AssetHostOptions["src"]>();
  readonly display = input<AssetHostOptions["display"]>();
  readonly viewerClaims = input<AssetHostOptions["viewerClaims"]>();
  readonly info = input<AssetHostOptions["info"]>();
  readonly alt = input<AssetHostOptions["alt"]>();
  readonly fit = input<AssetHostOptions["fit"]>();
  readonly aspectRatio = input<AssetHostOptions["aspectRatio"]>();
  readonly lazy = input<AssetHostOptions["lazy"]>();
  readonly fetchPriority = input<AssetHostOptions["fetchPriority"]>();
  readonly image = input<AssetHostOptions["image"]>();
  readonly video = input<AssetHostOptions["video"]>();
  readonly document = input<AssetHostOptions["document"]>();
  readonly spreadsheet = input<AssetHostOptions["spreadsheet"]>();
  readonly onExpired = input<AssetHostOptions["onExpired"]>();
  readonly messages = input<AssetHostOptions["messages"]>();
  readonly locale = input<AssetHostOptions["locale"]>();
  readonly classNames = input<AssetHostOptions["classNames"]>();
  readonly icons = input<AssetHostOptions["icons"]>();
  readonly renderUnavailable = input<AssetHostOptions["renderUnavailable"]>();
  readonly renderAgeGate = input<AssetHostOptions["renderAgeGate"]>();
  @Output() readonly onLoad = new EventEmitter<void>();
  @Output() readonly onError = new EventEmitter<EventOf<AssetHostOptions["onError"]>>();
  @Output() readonly onAvailabilityChange = new EventEmitter<
    EventOf<AssetHostOptions["onAvailabilityChange"]>
  >();
  @Output() readonly onAgeConfirmRequest = new EventEmitter<void>();
  @Output() readonly onPlay = new EventEmitter<void>();
  @Output() readonly onEnded = new EventEmitter<void>();
  @Output() readonly onTimeUpdate = new EventEmitter<EventOf<AssetHostOptions["onTimeUpdate"]>>();

  constructor() {
    super(hostedAsset);
  }
}

/**
 * Plays an audio asset: its adaptive (HLS) stream where there is one, otherwise its rendered file,
 * below its waveform.
 */
@Directive({
  selector: "cl-audio",
  exportAs: "clAudio",
  host: { style: "display: block" },
})
export class CalmLensAudio extends CalmLensWidget<AudioHostOptions, PlayerHandle> {
  readonly src = input.required<AudioHostOptions["src"]>();
  readonly stream = input<AudioHostOptions["stream"]>();
  readonly captions = input<AudioHostOptions["captions"]>();
  readonly captionsLanguage = input<AudioHostOptions["captionsLanguage"]>();
  readonly controls = input<AudioHostOptions["controls"]>();
  readonly autoPlay = input<AudioHostOptions["autoPlay"]>();
  readonly muted = input<AudioHostOptions["muted"]>();
  readonly loop = input<AudioHostOptions["loop"]>();
  readonly label = input<AudioHostOptions["label"]>();
  readonly viewerClaims = input<AudioHostOptions["viewerClaims"]>();
  readonly messages = input<AudioHostOptions["messages"]>();
  readonly locale = input<AudioHostOptions["locale"]>();
  readonly waveform = input<AudioHostOptions["waveform"]>();
  readonly peaks = input<AudioHostOptions["peaks"]>();
  readonly icons = input<AudioHostOptions["icons"]>();
  @Output() readonly onLoad = new EventEmitter<void>();
  @Output() readonly onError = new EventEmitter<void>();
  @Output() readonly onPlay = new EventEmitter<void>();
  @Output() readonly onEnded = new EventEmitter<void>();
  @Output() readonly onTimeUpdate = new EventEmitter<EventOf<AudioHostOptions["onTimeUpdate"]>>();

  constructor() {
    super(hostedAudio);
  }
}

/**
 * A conversation: its messages, and a box to write one. It shows what moderation did to each
 * message, and sends and receives through your own chat service.
 */
@Directive({
  selector: "cl-chat",
  exportAs: "clChat",
  host: { style: "display: block" },
})
export class CalmLensChat extends CalmLensWidget<ChatOptions, ChatHandle> {
  readonly items = input.required<ChatOptions["items"]>();
  readonly label = input<ChatOptions["label"]>();
  readonly hasOlder = input<ChatOptions["hasOlder"]>();
  readonly typing = input<ChatOptions["typing"]>();
  readonly disabled = input<ChatOptions["disabled"]>();
  readonly composer = input<ChatOptions["composer"]>();
  readonly reactionChoices = input<ChatOptions["reactionChoices"]>();
  readonly messages = input<ChatOptions["messages"]>();
  readonly theme = input<ChatOptions["theme"]>();
  readonly font = input<ChatOptions["font"]>();
  readonly icons = input<ChatOptions["icons"]>();
  readonly onSend = input<ChatOptions["onSend"]>();
  readonly onRetry = input<ChatOptions["onRetry"]>();
  readonly onReveal = input<ChatOptions["onReveal"]>();
  readonly classNames = input<ChatOptions["classNames"]>();
  readonly locale = input<ChatOptions["locale"]>();
  readonly virtualize = input<ChatOptions["virtualize"]>();
  @Output() readonly onReport = new EventEmitter<EventOf<ChatOptions["onReport"]>>();
  readonly onReact = input<ChatOptions["onReact"]>();
  readonly onLoadOlder = input<ChatOptions["onLoadOlder"]>();
  @Output() readonly onTyping = new EventEmitter<void>();
  @Output() readonly onError = new EventEmitter<EventOf<ChatOptions["onError"]>>();

  constructor() {
    super(hostedChat);
  }
}

/**
 * A page's comment thread: comments with their replies, the comment box, sign-in (with your
 * server's commenter `token` or `getToken`, or by email), likes, reports, live updates and the
 * commenter's own account.
 */
@Directive({
  selector: "cl-comments",
  exportAs: "clComments",
  host: { style: "display: block" },
})
export class CalmLensComments extends CalmLensWidget<CommentsOptions, CommentsHandle> {
  readonly projectId = input.required<CommentsOptions["projectId"]>();
  readonly thread = input.required<CommentsOptions["thread"]>();
  readonly namespace = input<CommentsOptions["namespace"]>();
  readonly url = input<CommentsOptions["url"]>();
  readonly title = input<CommentsOptions["title"]>();
  readonly token = input<CommentsOptions["token"]>();
  readonly getToken = input<CommentsOptions["getToken"]>();
  readonly tokenUrl = input<CommentsOptions["tokenUrl"]>();
  readonly pagePass = input<CommentsOptions["pagePass"]>();
  readonly sort = input<CommentsOptions["sort"]>();
  readonly baseUrl = input<CommentsOptions["baseUrl"]>();
  readonly cdnBaseUrl = input<CommentsOptions["cdnBaseUrl"]>();
  readonly messages = input<CommentsOptions["messages"]>();
  readonly icons = input<CommentsOptions["icons"]>();
  readonly live = input<CommentsOptions["live"]>();
  readonly headingLevel = input<CommentsOptions["headingLevel"]>();
  readonly origin = input<CommentsOptions["origin"]>();
  readonly classNames = input<CommentsOptions["classNames"]>();
  readonly locale = input<CommentsOptions["locale"]>();
  readonly loading = input<CommentsOptions["loading"]>();
  readonly markdown = input<CommentsOptions["markdown"]>();
  readonly mentions = input<CommentsOptions["mentions"]>();
  @Output() readonly onSignInRequest = new EventEmitter<void>();
  @Output() readonly onCommentPosted = new EventEmitter<
    EventOf<CommentsOptions["onCommentPosted"]>
  >();
  @Output() readonly onSessionChange = new EventEmitter<
    EventOf<CommentsOptions["onSessionChange"]>
  >();
  @Output() readonly onCountChange = new EventEmitter<EventOf<CommentsOptions["onCountChange"]>>();
  @Output() readonly onLoadError = new EventEmitter<EventOf<CommentsOptions["onLoadError"]>>();
  readonly fetch = input<CommentsOptions["fetch"]>();
  readonly WebSocket = input<CommentsOptions["WebSocket"]>();
  readonly createUploadClient = input<CommentsOptions["createUploadClient"]>();
  readonly initialPage = input<CommentsOptions["initialPage"]>();
  @Output() readonly onError = new EventEmitter<EventOf<CommentsOptions["onError"]>>();

  constructor() {
    super(hostedComments);
  }
}

/**
 * A box to write in with files: your own submit handler, uploads through an uploader with
 * `uploaderId` and `token`, and bundle uploads with `startAttachments`.
 */
@Directive({
  selector: "cl-composer",
  exportAs: "clComposer",
  host: { style: "display: block" },
})
export class CalmLensComposer extends CalmLensWidget<ComposerOptions, ComposerHandle> {
  readonly value = input<ComposerOptions["value"]>();
  readonly defaultValue = input<ComposerOptions["defaultValue"]>();
  readonly label = input<ComposerOptions["label"]>();
  readonly placeholder = input<ComposerOptions["placeholder"]>();
  readonly rows = input<ComposerOptions["rows"]>();
  readonly maxLength = input<ComposerOptions["maxLength"]>();
  readonly accept = input<ComposerOptions["accept"]>();
  readonly multiple = input<ComposerOptions["multiple"]>();
  readonly maxFiles = input<ComposerOptions["maxFiles"]>();
  readonly maxFileSizeInBytes = input<ComposerOptions["maxFileSizeInBytes"]>();
  readonly maxFileSize = input<ComposerOptions["maxFileSize"]>();
  readonly allowEmpty = input<ComposerOptions["allowEmpty"]>();
  readonly clearOnSubmit = input<ComposerOptions["clearOnSubmit"]>();
  readonly submitOnEnter = input<ComposerOptions["submitOnEnter"]>();
  readonly disabled = input<ComposerOptions["disabled"]>();
  readonly submitLabel = input<ComposerOptions["submitLabel"]>();
  readonly cancelLabel = input<ComposerOptions["cancelLabel"]>();
  readonly attachments = input<ComposerOptions["attachments"]>();
  readonly projectId = input<ComposerOptions["projectId"]>();
  readonly uploaderId = input<ComposerOptions["uploaderId"]>();
  readonly token = input<ComposerOptions["token"]>();
  readonly getToken = input<ComposerOptions["getToken"]>();
  readonly tokenUrl = input<ComposerOptions["tokenUrl"]>();
  readonly baseUrl = input<ComposerOptions["baseUrl"]>();
  readonly cdnBaseUrl = input<ComposerOptions["cdnBaseUrl"]>();
  readonly humanCheck = input<ComposerOptions["humanCheck"]>();
  readonly createUploadClient = input<ComposerOptions["createUploadClient"]>();
  readonly upload = input<ComposerOptions["upload"]>();
  readonly startAttachments = input<ComposerOptions["startAttachments"]>();
  readonly theme = input<ComposerOptions["theme"]>();
  readonly font = input<ComposerOptions["font"]>();
  readonly messages = input<ComposerOptions["messages"]>();
  readonly icons = input<ComposerOptions["icons"]>();
  readonly classNames = input<ComposerOptions["classNames"]>();
  readonly locale = input<ComposerOptions["locale"]>();
  @Output() readonly onChange = new EventEmitter<EventOf<ComposerOptions["onChange"]>>();
  @Output() readonly onAttachmentsChange = new EventEmitter<
    EventOf<ComposerOptions["onAttachmentsChange"]>
  >();
  readonly onSubmit = input<ComposerOptions["onSubmit"]>();
  @Output() readonly onSubmitted = new EventEmitter<EventOf<ComposerOptions["onSubmitted"]>>();
  @Output() readonly onCancel = new EventEmitter<void>();
  @Output() readonly onError = new EventEmitter<EventOf<ComposerOptions["onError"]>>();

  constructor() {
    super(hostedComposer);
  }
}

/**
 * Chooses what part of an image to keep: drag its corners, pick a shape, zoom, turn and mirror it.
 * `onChange` has the crop, and `cropTransform` makes a CDN transform of it, so the image can be
 * delivered cropped without uploading it again.
 */
@Directive({
  selector: "cl-cropper",
  exportAs: "clCropper",
  host: { style: "display: block" },
})
export class CalmLensCropper extends CalmLensWidget<CropperOptions, CropperHandle> {
  readonly src = input.required<CropperOptions["src"]>();
  readonly imageSize = input<CropperOptions["imageSize"]>();
  readonly value = input<CropperOptions["value"]>();
  readonly aspectRatio = input<CropperOptions["aspectRatio"]>();
  readonly shapes = input<CropperOptions["shapes"]>();
  readonly label = input<CropperOptions["label"]>();
  readonly disabled = input<CropperOptions["disabled"]>();
  readonly messages = input<CropperOptions["messages"]>();
  readonly theme = input<CropperOptions["theme"]>();
  readonly font = input<CropperOptions["font"]>();
  readonly icons = input<CropperOptions["icons"]>();
  readonly classNames = input<CropperOptions["classNames"]>();
  readonly locale = input<CropperOptions["locale"]>();
  @Output() readonly onChange = new EventEmitter<EventOf<CropperOptions["onChange"]>>();
  @Output() readonly onError = new EventEmitter<EventOf<CropperOptions["onError"]>>();

  constructor() {
    super(hostedCropper);
  }
}

/** Shows a PDF, or a document rendered as one, a page at a time with pdf.js (preview). */
@Directive({
  selector: "cl-document",
  exportAs: "clDocument",
  host: { style: "display: block" },
})
export class CalmLensDocument extends CalmLensWidget<DocumentViewerOptions, object> {
  readonly src = input.required<DocumentViewerOptions["src"]>();
  readonly asset = input.required<DocumentViewerOptions["asset"]>();
  readonly onExpired = input<DocumentViewerOptions["onExpired"]>();
  @Output() readonly onUnavailable = new EventEmitter<void>();
  readonly viewerClaims = input<DocumentViewerOptions["viewerClaims"]>();
  readonly label = input<DocumentViewerOptions["label"]>();
  readonly messages = input<DocumentViewerOptions["messages"]>();
  readonly locale = input<DocumentViewerOptions["locale"]>();
  readonly classNames = input<DocumentViewerOptions["classNames"]>();
  readonly icons = input<DocumentViewerOptions["icons"]>();
  readonly pdf = input<DocumentViewerOptions["pdf"]>();
  readonly initialPage = input<DocumentViewerOptions["initialPage"]>();

  constructor() {
    super(hostedDocument);
  }
}

/**
 * A video's frames along its length, which are also its controls: press play, click or drag along
 * them to seek, or use the arrow keys. It controls the `<video>` in `media`, or your own player
 * through `currentTime`, `duration`, `playing`, `onSeek` and `onPlayingChange`. With `range` and
 * `onRangeChange` it has handles to trim with.
 */
@Directive({
  selector: "cl-filmstrip",
  exportAs: "clFilmstrip",
  host: { style: "display: block" },
})
export class CalmLensFilmstrip extends CalmLensWidget<FilmstripOptions, FilmstripHandle> {
  readonly media = input<FilmstripOptions["media"]>();
  readonly currentTime = input<FilmstripOptions["currentTime"]>();
  readonly duration = input<FilmstripOptions["duration"]>();
  readonly playing = input<FilmstripOptions["playing"]>();
  readonly range = input<FilmstripOptions["range"]>();
  readonly minRange = input<FilmstripOptions["minRange"]>();
  readonly trackOnly = input<FilmstripOptions["trackOnly"]>();
  readonly label = input<FilmstripOptions["label"]>();
  readonly disabled = input<FilmstripOptions["disabled"]>();
  readonly messages = input<FilmstripOptions["messages"]>();
  readonly theme = input<FilmstripOptions["theme"]>();
  readonly font = input<FilmstripOptions["font"]>();
  readonly icons = input<FilmstripOptions["icons"]>();
  readonly classNames = input<FilmstripOptions["classNames"]>();
  readonly locale = input<FilmstripOptions["locale"]>();
  @Output() readonly onSeek = new EventEmitter<EventOf<FilmstripOptions["onSeek"]>>();
  @Output() readonly onPlayingChange = new EventEmitter<
    EventOf<FilmstripOptions["onPlayingChange"]>
  >();
  readonly onRangeChange = input<FilmstripOptions["onRangeChange"]>();
  readonly src = input<FilmstripOptions["src"]>();
  @Output() readonly onError = new EventEmitter<EventOf<FilmstripOptions["onError"]>>();

  constructor() {
    super(hostedFilmstrip);
  }
}

/**
 * A responsive image for an asset URL: `srcset` at several widths through the CDN's transforms,
 * lazy loading and a blurred placeholder while it loads. `class` goes to the `<img>`.
 */
@Directive({
  selector: "cl-image",
  exportAs: "clImage",
  host: { style: "display: contents" },
})
export class CalmLensImage extends CalmLensWidget<ImageHostOptions, object> {
  readonly src = input.required<ImageHostOptions["src"]>();
  readonly alt = input.required<ImageHostOptions["alt"]>();
  readonly widths = input<ImageHostOptions["widths"]>();
  readonly sizes = input<ImageHostOptions["sizes"]>();
  readonly lens = input<ImageHostOptions["lens"]>();
  readonly transform = input<ImageHostOptions["transform"]>();
  readonly width = input<ImageHostOptions["width"]>();
  readonly height = input<ImageHostOptions["height"]>();
  readonly eager = input<ImageHostOptions["eager"]>();
  readonly fetchPriority = input<ImageHostOptions["fetchPriority"]>();
  readonly placeholder = input<ImageHostOptions["placeholder"]>();
  readonly viewerClaims = input<ImageHostOptions["viewerClaims"]>();
  @Output() readonly onLoad = new EventEmitter<void>();
  @Output() readonly onError = new EventEmitter<void>();
  readonly class = input<string>();

  constructor() {
    super(hostedImage);
  }

  protected override elementClass(): string | undefined {
    return this.class();
  }
}

/**
 * Lists a site's folders and assets for your users to choose one or several, with search, and
 * calls `onSelect` with each chosen asset's ID and URL. It needs a client token from your server:
 * `token`, `getToken` or `tokenUrl`.
 */
@Directive({
  selector: "cl-media-picker",
  exportAs: "clMediaPicker",
  host: { style: "display: block" },
})
export class CalmLensMediaPicker extends CalmLensWidget<MediaPickerOptions, MediaPickerHandle> {
  readonly projectId = input<MediaPickerOptions["projectId"]>();
  readonly initialPage = input<MediaPickerOptions["initialPage"]>();
  readonly token = input<MediaPickerOptions["token"]>();
  readonly getToken = input<MediaPickerOptions["getToken"]>();
  readonly tokenUrl = input<MediaPickerOptions["tokenUrl"]>();
  readonly multiple = input<MediaPickerOptions["multiple"]>();
  readonly maxSelected = input<MediaPickerOptions["maxSelected"]>();
  readonly accept = input<MediaPickerOptions["accept"]>();
  readonly folderId = input<MediaPickerOptions["folderId"]>();
  readonly crop = input<MediaPickerOptions["crop"]>();
  readonly sources = input<MediaPickerOptions["sources"]>();
  readonly defaultSelected = input<MediaPickerOptions["defaultSelected"]>();
  readonly baseUrl = input<MediaPickerOptions["baseUrl"]>();
  readonly messages = input<MediaPickerOptions["messages"]>();
  readonly icons = input<MediaPickerOptions["icons"]>();
  readonly theme = input<MediaPickerOptions["theme"]>();
  readonly classNames = input<MediaPickerOptions["classNames"]>();
  readonly locale = input<MediaPickerOptions["locale"]>();
  readonly virtualize = input<MediaPickerOptions["virtualize"]>();
  @Output() readonly onSelect = new EventEmitter<EventOf<MediaPickerOptions["onSelect"]>>();
  @Output() readonly onCancel = new EventEmitter<void>();
  @Output() readonly onSelectionChange = new EventEmitter<
    EventOf<MediaPickerOptions["onSelectionChange"]>
  >();
  readonly fetch = input<MediaPickerOptions["fetch"]>();
  @Output() readonly onError = new EventEmitter<EventOf<MediaPickerOptions["onError"]>>();

  constructor() {
    super(hostedMediaPicker);
  }
}

/**
 * A PDF's pages in a row. With `onPagesChange` they can be dragged into order, left out and added
 * back, and `onSelect` says which one was picked. It draws them with pdf.js: see `enablePdf`.
 */
@Directive({
  selector: "cl-page-strip",
  exportAs: "clPageStrip",
  host: { style: "display: block" },
})
export class CalmLensPageStrip extends CalmLensWidget<PageStripOptions, object> {
  readonly src = input<PageStripOptions["src"]>();
  readonly document = input<PageStripOptions["document"]>();
  readonly pages = input<PageStripOptions["pages"]>();
  readonly selected = input<PageStripOptions["selected"]>();
  readonly rotate = input<PageStripOptions["rotate"]>();
  readonly label = input<PageStripOptions["label"]>();
  readonly disabled = input<PageStripOptions["disabled"]>();
  readonly pdf = input<PageStripOptions["pdf"]>();
  readonly messages = input<PageStripOptions["messages"]>();
  readonly theme = input<PageStripOptions["theme"]>();
  readonly font = input<PageStripOptions["font"]>();
  readonly icons = input<PageStripOptions["icons"]>();
  readonly classNames = input<PageStripOptions["classNames"]>();
  readonly locale = input<PageStripOptions["locale"]>();
  @Output() readonly onPagesChange = new EventEmitter<EventOf<PageStripOptions["onPagesChange"]>>();
  @Output() readonly onSelect = new EventEmitter<EventOf<PageStripOptions["onSelect"]>>();
  @Output() readonly onError = new EventEmitter<EventOf<PageStripOptions["onError"]>>();

  constructor() {
    super(hostedPageStrip);
  }
}

/**
 * A profile's photos: add, remove and reorder them, with each one checked as it uploads.
 */
@Directive({
  selector: "cl-photo-editor",
  exportAs: "clPhotoEditor",
  host: { style: "display: block" },
})
export class CalmLensPhotoEditor extends CalmLensWidget<PhotoEditorOptions, PhotoEditorHandle> {
  readonly photos = input.required<PhotoEditorOptions["photos"]>();
  readonly maxPhotos = input<PhotoEditorOptions["maxPhotos"]>();
  readonly label = input<PhotoEditorOptions["label"]>();
  readonly disabled = input<PhotoEditorOptions["disabled"]>();
  readonly messages = input<PhotoEditorOptions["messages"]>();
  readonly projectId = input<PhotoEditorOptions["projectId"]>();
  readonly uploaderId = input<PhotoEditorOptions["uploaderId"]>();
  readonly upload = input<PhotoEditorOptions["upload"]>();
  readonly checkStatus = input<PhotoEditorOptions["checkStatus"]>();
  readonly token = input<PhotoEditorOptions["token"]>();
  readonly getToken = input<PhotoEditorOptions["getToken"]>();
  readonly tokenUrl = input<PhotoEditorOptions["tokenUrl"]>();
  readonly accept = input<PhotoEditorOptions["accept"]>();
  readonly maxFileSizeInBytes = input<PhotoEditorOptions["maxFileSizeInBytes"]>();
  readonly maxFileSize = input<PhotoEditorOptions["maxFileSize"]>();
  readonly decisionTimeoutMs = input<PhotoEditorOptions["decisionTimeoutMs"]>();
  readonly baseUrl = input<PhotoEditorOptions["baseUrl"]>();
  readonly cdnBaseUrl = input<PhotoEditorOptions["cdnBaseUrl"]>();
  readonly humanCheck = input<PhotoEditorOptions["humanCheck"]>();
  readonly createClient = input<PhotoEditorOptions["createClient"]>();
  readonly checkUpload = input<PhotoEditorOptions["checkUpload"]>();
  readonly theme = input<PhotoEditorOptions["theme"]>();
  readonly font = input<PhotoEditorOptions["font"]>();
  readonly icons = input<PhotoEditorOptions["icons"]>();
  readonly onAdd = input<PhotoEditorOptions["onAdd"]>();
  readonly onRemove = input<PhotoEditorOptions["onRemove"]>();
  readonly onReorder = input<PhotoEditorOptions["onReorder"]>();
  readonly classNames = input<PhotoEditorOptions["classNames"]>();
  readonly locale = input<PhotoEditorOptions["locale"]>();
  @Output() readonly onError = new EventEmitter<EventOf<PhotoEditorOptions["onError"]>>();

  constructor() {
    super(hostedPhotoEditor);
  }
}

/**
 * A dialog where someone says what's wrong with a post, a message or a person.
 */
@Directive({
  selector: "cl-report-dialog",
  exportAs: "clReportDialog",
  host: { style: "display: block" },
})
export class CalmLensReportDialog extends CalmLensWidget<ReportDialogOptions, ReportDialogHandle> {
  readonly open = input<ReportDialogOptions["open"]>();
  readonly subject = input<ReportDialogOptions["subject"]>();
  readonly reasons = input<ReportDialogOptions["reasons"]>();
  readonly noteMaxLength = input<ReportDialogOptions["noteMaxLength"]>();
  readonly messages = input<ReportDialogOptions["messages"]>();
  readonly theme = input<ReportDialogOptions["theme"]>();
  readonly font = input<ReportDialogOptions["font"]>();
  readonly icons = input<ReportDialogOptions["icons"]>();
  readonly onReport = input<ReportDialogOptions["onReport"]>();
  readonly classNames = input<ReportDialogOptions["classNames"]>();
  readonly locale = input<ReportDialogOptions["locale"]>();
  @Output() readonly onClose = new EventEmitter<void>();
  @Output() readonly onError = new EventEmitter<EventOf<ReportDialogOptions["onError"]>>();

  constructor() {
    super(hostedReportDialog);
  }
}

/**
 * Shows your reviewers one waiting item at a time, and records what they decide. It reads and
 * decides through your server, so no API key reaches the browser.
 */
@Directive({
  selector: "cl-review-queue",
  exportAs: "clReviewQueue",
  host: { style: "display: block" },
})
export class CalmLensReviewQueue extends CalmLensWidget<ReviewQueueOptions, ReviewQueueHandle> {
  readonly load = input.required<ReviewQueueOptions["load"]>();
  readonly initialPage = input<ReviewQueueOptions["initialPage"]>();
  readonly onDecide = input.required<ReviewQueueOptions["onDecide"]>();
  readonly decisions = input<ReviewQueueOptions["decisions"]>();
  readonly coverMedia = input<ReviewQueueOptions["coverMedia"]>();
  readonly noteMaxLength = input<ReviewQueueOptions["noteMaxLength"]>();
  readonly messages = input<ReviewQueueOptions["messages"]>();
  readonly theme = input<ReviewQueueOptions["theme"]>();
  readonly font = input<ReviewQueueOptions["font"]>();
  readonly icons = input<ReviewQueueOptions["icons"]>();
  readonly classNames = input<ReviewQueueOptions["classNames"]>();
  readonly locale = input<ReviewQueueOptions["locale"]>();
  @Output() readonly onError = new EventEmitter<EventOf<ReviewQueueOptions["onError"]>>();

  constructor() {
    super(hostedReviewQueue);
  }
}

/**
 * A product or item reviews widget with aggregate ratings, rating breakdown histogram, filters,
 * sorting, verified badges, helpful votes, replies, live updates and reader sign-in.
 */
@Directive({
  selector: "cl-reviews",
  exportAs: "clReviews",
  host: { style: "display: block" },
})
export class CalmLensReviews extends CalmLensWidget<ReviewsOptions, ReviewsHandle> {
  readonly projectId = input.required<ReviewsOptions["projectId"]>();
  readonly thread = input.required<ReviewsOptions["thread"]>();
  readonly namespace = input<ReviewsOptions["namespace"]>();
  readonly url = input<ReviewsOptions["url"]>();
  readonly title = input<ReviewsOptions["title"]>();
  readonly token = input<ReviewsOptions["token"]>();
  readonly getToken = input<ReviewsOptions["getToken"]>();
  readonly tokenUrl = input<ReviewsOptions["tokenUrl"]>();
  readonly sort = input<ReviewsOptions["sort"]>();
  readonly headingLevel = input<ReviewsOptions["headingLevel"]>();
  readonly showTitle = input<ReviewsOptions["showTitle"]>();
  readonly allowReplies = input<ReviewsOptions["allowReplies"]>();
  readonly baseUrl = input<ReviewsOptions["baseUrl"]>();
  readonly origin = input<ReviewsOptions["origin"]>();
  readonly cdnBaseUrl = input<ReviewsOptions["cdnBaseUrl"]>();
  readonly messages = input<ReviewsOptions["messages"]>();
  readonly icons = input<ReviewsOptions["icons"]>();
  readonly live = input<ReviewsOptions["live"]>();
  readonly classNames = input<ReviewsOptions["classNames"]>();
  readonly locale = input<ReviewsOptions["locale"]>();
  readonly loading = input<ReviewsOptions["loading"]>();
  readonly markdown = input<ReviewsOptions["markdown"]>();
  readonly mentions = input<ReviewsOptions["mentions"]>();
  @Output() readonly onSignInRequest = new EventEmitter<void>();
  @Output() readonly onReviewPosted = new EventEmitter<EventOf<ReviewsOptions["onReviewPosted"]>>();
  @Output() readonly onSummaryChange = new EventEmitter<
    EventOf<ReviewsOptions["onSummaryChange"]>
  >();
  @Output() readonly onSessionChange = new EventEmitter<
    EventOf<ReviewsOptions["onSessionChange"]>
  >();
  @Output() readonly onCountChange = new EventEmitter<EventOf<ReviewsOptions["onCountChange"]>>();
  @Output() readonly onLoadError = new EventEmitter<EventOf<ReviewsOptions["onLoadError"]>>();
  readonly fetch = input<ReviewsOptions["fetch"]>();
  readonly WebSocket = input<ReviewsOptions["WebSocket"]>();
  readonly createUploadClient = input<ReviewsOptions["createUploadClient"]>();
  readonly initialPage = input<ReviewsOptions["initialPage"]>();
  @Output() readonly onError = new EventEmitter<EventOf<ReviewsOptions["onError"]>>();

  constructor() {
    super(hostedReviews);
  }
}

/** Shows a spreadsheet's sheets as tabs and paged tables, from its extracted text (preview). */
@Directive({
  selector: "cl-spreadsheet",
  exportAs: "clSpreadsheet",
  host: { style: "display: block" },
})
export class CalmLensSpreadsheet extends CalmLensWidget<SpreadsheetViewerOptions, object> {
  readonly src = input.required<SpreadsheetViewerOptions["src"]>();
  readonly asset = input.required<SpreadsheetViewerOptions["asset"]>();
  readonly onExpired = input<SpreadsheetViewerOptions["onExpired"]>();
  @Output() readonly onUnavailable = new EventEmitter<void>();
  readonly viewerClaims = input<SpreadsheetViewerOptions["viewerClaims"]>();
  readonly label = input<SpreadsheetViewerOptions["label"]>();
  readonly messages = input<SpreadsheetViewerOptions["messages"]>();
  readonly locale = input<SpreadsheetViewerOptions["locale"]>();
  readonly classNames = input<SpreadsheetViewerOptions["classNames"]>();
  readonly icons = input<SpreadsheetViewerOptions["icons"]>();
  readonly text = input<SpreadsheetViewerOptions["text"]>();
  readonly getText = input<SpreadsheetViewerOptions["getText"]>();
  readonly pageSize = input<SpreadsheetViewerOptions["pageSize"]>();

  constructor() {
    super(hostedSpreadsheet);
  }
}

/** Shows a text asset's text, escaped, in a scrolling region (preview). */
@Directive({
  selector: "cl-text",
  exportAs: "clText",
  host: { style: "display: block" },
})
export class CalmLensText extends CalmLensWidget<TextViewerOptions, object> {
  readonly src = input.required<TextViewerOptions["src"]>();
  readonly asset = input.required<TextViewerOptions["asset"]>();
  readonly onExpired = input<TextViewerOptions["onExpired"]>();
  @Output() readonly onUnavailable = new EventEmitter<void>();
  readonly viewerClaims = input<TextViewerOptions["viewerClaims"]>();
  readonly label = input<TextViewerOptions["label"]>();
  readonly messages = input<TextViewerOptions["messages"]>();
  readonly locale = input<TextViewerOptions["locale"]>();
  readonly classNames = input<TextViewerOptions["classNames"]>();
  readonly icons = input<TextViewerOptions["icons"]>();
  readonly text = input<TextViewerOptions["text"]>();
  readonly getText = input<TextViewerOptions["getText"]>();

  constructor() {
    super(hostedText);
  }
}

/**
 * A drop zone and file list that uploads through an uploader, shows each file's progress
 * and moderation decision, and reports finished uploads to `onUploaded`.
 */
@Directive({
  selector: "cl-uploader",
  exportAs: "clUploader",
  host: { style: "display: block" },
})
export class CalmLensUploader extends CalmLensWidget<UploaderOptions, UploaderHandle> {
  readonly projectId = input<UploaderOptions["projectId"]>();
  readonly uploaderId = input<UploaderOptions["uploaderId"]>();
  readonly tokenUrl = input<UploaderOptions["tokenUrl"]>();
  readonly accept = input<UploaderOptions["accept"]>();
  readonly maxFileSizeInBytes = input<UploaderOptions["maxFileSizeInBytes"]>();
  readonly maxFileSize = input<UploaderOptions["maxFileSize"]>();
  readonly byType = input<UploaderOptions["byType"]>();
  readonly crop = input<UploaderOptions["crop"]>();
  readonly autoUpload = input<UploaderOptions["autoUpload"]>();
  readonly multiple = input<UploaderOptions["multiple"]>();
  readonly maxFiles = input<UploaderOptions["maxFiles"]>();
  readonly concurrency = input<UploaderOptions["concurrency"]>();
  readonly decisionTimeoutMs = input<UploaderOptions["decisionTimeoutMs"]>();
  readonly disabled = input<UploaderOptions["disabled"]>();
  readonly capture = input<UploaderOptions["capture"]>();
  readonly camera = input<UploaderOptions["camera"]>();
  readonly baseUrl = input<UploaderOptions["baseUrl"]>();
  readonly cdnBaseUrl = input<UploaderOptions["cdnBaseUrl"]>();
  readonly token = input<UploaderOptions["token"]>();
  readonly getToken = input<UploaderOptions["getToken"]>();
  readonly upload = input<UploaderOptions["upload"]>();
  readonly checkStatus = input<UploaderOptions["checkStatus"]>();
  readonly checkUpload = input<UploaderOptions["checkUpload"]>();
  readonly humanCheck = input<UploaderOptions["humanCheck"]>();
  readonly createClient = input<UploaderOptions["createClient"]>();
  readonly fetch = input<UploaderOptions["fetch"]>();
  readonly icons = input<UploaderOptions["icons"]>();
  readonly messages = input<UploaderOptions["messages"]>();
  readonly theme = input<UploaderOptions["theme"]>();
  readonly font = input<UploaderOptions["font"]>();
  readonly controller = input<UploaderOptions["controller"]>();
  readonly resize = input<UploaderOptions["resize"]>();
  readonly resumable = input<UploaderOptions["resumable"]>();
  readonly modal = input<UploaderOptions["modal"]>();
  readonly triggerLabel = input<UploaderOptions["triggerLabel"]>();
  readonly classNames = input<UploaderOptions["classNames"]>();
  readonly locale = input<UploaderOptions["locale"]>();
  @Output() readonly onUploaded = new EventEmitter<EventOf<UploaderOptions["onUploaded"]>>();
  @Output() readonly onRejected = new EventEmitter<EventOf<UploaderOptions["onRejected"]>>();
  @Output() readonly onFailed = new EventEmitter<EventOf<UploaderOptions["onFailed"]>>();
  @Output() readonly onRemoved = new EventEmitter<EventOf<UploaderOptions["onRemoved"]>>();

  constructor() {
    super(hostedUploader);
  }
}

/**
 * Plays a video asset: its adaptive (HLS) stream where there is one, otherwise its rendered file,
 * with its preview still as the poster.
 */
@Directive({
  selector: "cl-video",
  exportAs: "clVideo",
  host: { style: "display: block" },
})
export class CalmLensVideo extends CalmLensWidget<VideoHostOptions, PlayerHandle> {
  readonly src = input.required<VideoHostOptions["src"]>();
  readonly stream = input<VideoHostOptions["stream"]>();
  readonly captions = input<VideoHostOptions["captions"]>();
  readonly captionsLanguage = input<VideoHostOptions["captionsLanguage"]>();
  readonly controls = input<VideoHostOptions["controls"]>();
  readonly autoPlay = input<VideoHostOptions["autoPlay"]>();
  readonly muted = input<VideoHostOptions["muted"]>();
  readonly loop = input<VideoHostOptions["loop"]>();
  readonly label = input<VideoHostOptions["label"]>();
  readonly viewerClaims = input<VideoHostOptions["viewerClaims"]>();
  readonly messages = input<VideoHostOptions["messages"]>();
  readonly locale = input<VideoHostOptions["locale"]>();
  readonly thumbnails = input<VideoHostOptions["thumbnails"]>();
  readonly keyboardShortcuts = input<VideoHostOptions["keyboardShortcuts"]>();
  readonly icons = input<VideoHostOptions["icons"]>();
  readonly classNames = input<VideoHostOptions["classNames"]>();
  readonly poster = input<VideoHostOptions["poster"]>();
  readonly lens = input<VideoHostOptions["lens"]>();
  readonly width = input<VideoHostOptions["width"]>();
  readonly height = input<VideoHostOptions["height"]>();
  @Output() readonly onLoad = new EventEmitter<void>();
  @Output() readonly onError = new EventEmitter<void>();
  @Output() readonly onPlay = new EventEmitter<void>();
  @Output() readonly onEnded = new EventEmitter<void>();
  @Output() readonly onTimeUpdate = new EventEmitter<EventOf<VideoHostOptions["onTimeUpdate"]>>();

  constructor() {
    super(hostedVideo);
  }
}

/**
 * Audio's waveform, which is also its controls: press play, click or drag along it to seek, or use
 * the arrow keys. It controls the `<audio>` or `<video>` in `media`, or your own player through
 * `currentTime`, `duration`, `playing`, `onSeek` and `onPlayingChange`. With `range` and
 * `onRangeChange` it has handles to trim with. `CalmLensAudio` plays an asset with one.
 */
@Directive({
  selector: "cl-waveform",
  exportAs: "clWaveform",
  host: { style: "display: block" },
})
export class CalmLensWaveform extends CalmLensWidget<WaveformOptions, WaveformHandle> {
  readonly media = input<WaveformOptions["media"]>();
  readonly currentTime = input<WaveformOptions["currentTime"]>();
  readonly duration = input<WaveformOptions["duration"]>();
  readonly playing = input<WaveformOptions["playing"]>();
  readonly range = input<WaveformOptions["range"]>();
  readonly minRange = input<WaveformOptions["minRange"]>();
  readonly trackOnly = input<WaveformOptions["trackOnly"]>();
  readonly label = input<WaveformOptions["label"]>();
  readonly disabled = input<WaveformOptions["disabled"]>();
  readonly messages = input<WaveformOptions["messages"]>();
  readonly theme = input<WaveformOptions["theme"]>();
  readonly font = input<WaveformOptions["font"]>();
  readonly icons = input<WaveformOptions["icons"]>();
  readonly classNames = input<WaveformOptions["classNames"]>();
  readonly locale = input<WaveformOptions["locale"]>();
  @Output() readonly onSeek = new EventEmitter<EventOf<WaveformOptions["onSeek"]>>();
  @Output() readonly onPlayingChange = new EventEmitter<
    EventOf<WaveformOptions["onPlayingChange"]>
  >();
  readonly onRangeChange = input<WaveformOptions["onRangeChange"]>();
  readonly peaks = input<WaveformOptions["peaks"]>();
  readonly src = input<WaveformOptions["src"]>();
  readonly viewerClaims = input<WaveformOptions["viewerClaims"]>();
  @Output() readonly onError = new EventEmitter<EventOf<WaveformOptions["onError"]>>();

  constructor() {
    super(hostedWaveform);
  }
}

/** Every widget, for a component's `imports`. */
export const CALMLENS_WIDGETS = [
  CalmLensAsset,
  CalmLensAudio,
  CalmLensChat,
  CalmLensComments,
  CalmLensComposer,
  CalmLensCropper,
  CalmLensDocument,
  CalmLensFilmstrip,
  CalmLensImage,
  CalmLensMediaPicker,
  CalmLensPageStrip,
  CalmLensPhotoEditor,
  CalmLensReportDialog,
  CalmLensReviewQueue,
  CalmLensReviews,
  CalmLensSpreadsheet,
  CalmLensText,
  CalmLensUploader,
  CalmLensVideo,
  CalmLensWaveform,
] as const;
