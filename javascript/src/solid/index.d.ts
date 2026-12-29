import type {
  AssetHandle,
  AssetHostOptions,
  AudioHostOptions,
  ChatHandle,
  ChatOptions,
  CommentsHandle,
  CommentsOptions,
  ComposerHandle,
  ComposerOptions,
  CropperHandle,
  CropperOptions,
  DocumentViewerOptions,
  FilmstripHandle,
  FilmstripOptions,
  HostedDefaults,
  ImageHostOptions,
  MediaPickerHandle,
  MediaPickerOptions,
  PageStripOptions,
  PhotoEditorHandle,
  PhotoEditorOptions,
  PlayerHandle,
  ReportDialogHandle,
  ReportDialogOptions,
  ReviewQueueHandle,
  ReviewQueueOptions,
  ReviewsHandle,
  ReviewsOptions,
  SpreadsheetViewerOptions,
  TextViewerOptions,
  UploaderHandle,
  UploaderOptions,
  VideoHostOptions,
  WaveformHandle,
  WaveformOptions,
} from "../hosted.js";
import type {
  CalmLensUpload as CoreCalmLensUpload,
  UploadControllerOptions as CoreUploadControllerOptions,
  UploaderProps as CoreUploaderProps,
  UploadItem as CoreUploadItem,
  UploadSnapshot as CoreUploadSnapshot,
  UploadController,
  UploadFile,
} from "../ui.js";

export * from "../ui.js";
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

// The browser's files are `File`s, so the upload types default to `File` here.
export type UploadItem<F extends UploadFile = File> = CoreUploadItem<F>;
export type CalmLensUpload<F extends UploadFile = File> = CoreCalmLensUpload<F>;
export type UploadSnapshot<F extends UploadFile = File> = CoreUploadSnapshot<F>;
export type UploadControllerOptions<F extends UploadFile = File> = CoreUploadControllerOptions<F>;
export type UploaderProps<F extends UploadFile = File> = CoreUploaderProps<F>;

/** What a widget's `ref` holds. Its methods do nothing until the widget is on the page. */
export type WidgetRef<Handle> = Handle & { readonly element: HTMLElement | null };

/** Attributes for the widget's element. */
export interface CalmLensHtmlProps {
  class?: string;
  style?: string | Record<string, string | number | undefined>;
  id?: string;
  role?: string;
  title?: string;
  lang?: string;
  dir?: "ltr" | "rtl" | "auto";
  hidden?: boolean;
  tabindex?: number | string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
  [data: `data-${string}`]: string | number | boolean | undefined;
}

/** A widget as a Solid component, for Solid 1.9 and 2. */
export type WidgetComponent<Options, Handle = unknown> = (
  props: Options &
    Omit<CalmLensHtmlProps, keyof Options> & {
      ref?: WidgetRef<Handle> | ((widget: WidgetRef<Handle>) => void);
    },
) => HTMLElement;

export interface CalmLensProviderProps extends HostedDefaults {
  children?: unknown;
}

/**
 * Gives every CalmLens widget inside it defaults (`uploaderId`, `tokenUrl`, `baseUrl`,
 * `cdnBaseUrl`, `viewerClaims`, `theme`, `messages`, `icons`, `classNames`, `locale`). An option
 * a widget sets itself wins, and one provider inside another adds to it.
 */
export declare const CalmLensProvider: (props: CalmLensProviderProps) => HTMLElement;

export interface CalmLensUploadStore<F extends UploadFile = File> {
  /** Every file, as it uploads and is checked. */
  snapshot: () => UploadSnapshot<F>;
  /** The queue itself, to give to `CalmLensUploader` or read outside a component. */
  controller: UploadController<F>;
  addFiles: UploadController<F>["addFiles"];
  retry: UploadController<F>["retry"];
  cancel: UploadController<F>["cancel"];
  remove: UploadController<F>["remove"];
  clear: UploadController<F>["clear"];
  start: UploadController<F>["start"];
}

/**
 * Uploads files through an uploader, for an upload UI of your own. Pass a function to give options
 * that change. Uploads still running when the component goes are cancelled.
 */
export declare const createCalmLensUpload: <F extends UploadFile = File>(
  options: UploadControllerOptions<F> | (() => UploadControllerOptions<F>),
) => CalmLensUploadStore<F>;

/**
 * Shows any asset from its asset URL (public or signed), natively in the page: images, websites,
 * video and audio with their adaptive stream, documents, text and spreadsheets, or a preview still
 * or file icon. It reads `{src}/info` once mounted, unless `info` is given. Age-restricted content
 * stays behind its blurred placeholder and a reveal button; content the CDN refuses shows the
 * unavailable notice. `renderUnavailable` and `renderAgeGate`
 * return notices of your own.
 */
export declare const CalmLensAsset: WidgetComponent<AssetHostOptions, AssetHandle>;

/**
 * Plays an audio asset: its adaptive (HLS) stream where there is one, otherwise its rendered file,
 * below its waveform.
 */
export declare const CalmLensAudio: WidgetComponent<AudioHostOptions, PlayerHandle>;

/**
 * A conversation: its messages, and a box to write one. It shows what moderation did to each
 * message, and sends and receives through your own chat service.
 */
export declare const CalmLensChat: WidgetComponent<ChatOptions, ChatHandle>;

/**
 * A page's comment thread: comments with their replies, the comment box, sign-in (with your
 * server's commenter `token` or `getToken`, or by email), likes, reports, live updates and the
 * commenter's own account.
 */
export declare const CalmLensComments: WidgetComponent<CommentsOptions, CommentsHandle>;

/**
 * A box to write in with files: your own submit handler, uploads through an uploader with
 * `uploaderId` and `token`, and bundle uploads with `startAttachments`.
 */
export declare const CalmLensComposer: WidgetComponent<ComposerOptions, ComposerHandle>;

/**
 * Chooses what part of an image to keep: drag its corners, pick a shape, zoom, turn and mirror it.
 * `onChange` has the crop, and `cropTransform` makes a CDN transform of it, so the image can be
 * delivered cropped without uploading it again.
 */
export declare const CalmLensCropper: WidgetComponent<CropperOptions, CropperHandle>;

/** Shows a PDF, or a document rendered as one, a page at a time with pdf.js (preview). */
export declare const CalmLensDocument: WidgetComponent<DocumentViewerOptions>;

/**
 * A video's frames along its length, which are also its controls: press play, click or drag along
 * them to seek, or use the arrow keys. It controls the `<video>` in `media`, or your own player
 * through `currentTime`, `duration`, `playing`, `onSeek` and `onPlayingChange`. With `range` and
 * `onRangeChange` it has handles to trim with.
 */
export declare const CalmLensFilmstrip: WidgetComponent<FilmstripOptions, FilmstripHandle>;

/**
 * A responsive image for an asset URL: `srcset` at several widths through the CDN's transforms,
 * lazy loading and a blurred placeholder while it loads. Other attributes go to the `<img>`.
 */
export declare const CalmLensImage: WidgetComponent<ImageHostOptions>;

/**
 * Lists a site's folders and assets for your users to choose one or several, with search, and
 * calls `onSelect` with each chosen asset's ID and URL. It needs a client token from your server:
 * `token`, `getToken` or `tokenUrl`.
 */
export declare const CalmLensMediaPicker: WidgetComponent<MediaPickerOptions, MediaPickerHandle>;

/**
 * A PDF's pages in a row. With `onPagesChange` they can be dragged into order, left out and added
 * back, and `onSelect` says which one was picked. It draws them with pdf.js: see `enablePdf`.
 */
export declare const CalmLensPageStrip: WidgetComponent<PageStripOptions>;

/**
 * A profile's photos: add, remove and reorder them, with each one checked as it uploads.
 */
export declare const CalmLensPhotoEditor: WidgetComponent<PhotoEditorOptions, PhotoEditorHandle>;

/**
 * A dialog where someone says what's wrong with a post, a message or a person.
 */
export declare const CalmLensReportDialog: WidgetComponent<ReportDialogOptions, ReportDialogHandle>;

/**
 * Shows your reviewers one waiting item at a time, and records what they decide. It reads and
 * decides through your server, so no API key reaches the browser.
 */
export declare const CalmLensReviewQueue: WidgetComponent<ReviewQueueOptions, ReviewQueueHandle>;

/**
 * A product or item reviews widget with aggregate ratings, rating breakdown histogram, filters,
 * sorting, verified badges, helpful votes, replies, live updates and reader sign-in.
 */
export declare const CalmLensReviews: WidgetComponent<ReviewsOptions, ReviewsHandle>;

/** Shows a spreadsheet's sheets as tabs and paged tables, from its extracted text (preview). */
export declare const CalmLensSpreadsheet: WidgetComponent<SpreadsheetViewerOptions>;

/** Shows a text asset's text, escaped, in a scrolling region (preview). */
export declare const CalmLensText: WidgetComponent<TextViewerOptions>;

/**
 * A drop zone and file list that uploads through an uploader, shows each file's progress
 * and moderation decision, and reports finished uploads to `onUploaded`.
 */
export declare const CalmLensUploader: WidgetComponent<UploaderOptions, UploaderHandle>;

/**
 * Plays a video asset: its adaptive (HLS) stream where there is one, otherwise its rendered file,
 * with its preview still as the poster.
 */
export declare const CalmLensVideo: WidgetComponent<VideoHostOptions, PlayerHandle>;

/**
 * Audio's waveform, which is also its controls: press play, click or drag along it to seek, or use
 * the arrow keys. It controls the `<audio>` or `<video>` in `media`, or your own player through
 * `currentTime`, `duration`, `playing`, `onSeek` and `onPlayingChange`. With `range` and
 * `onRangeChange` it has handles to trim with. `CalmLensAudio` plays an asset with one.
 */
export declare const CalmLensWaveform: WidgetComponent<WaveformOptions, WaveformHandle>;
