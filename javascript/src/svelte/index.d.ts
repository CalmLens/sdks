import type { Component, Snippet } from "svelte";
import type { ViewerClaims } from "../index.js";
import type {
  AssetProps,
  AudioOptions,
  CalmLensMessages,
  CalmLensProvidedOptions,
  ChatOptions,
  CommentsInitialPage,
  CommentsMessages,
  CommentsPreviewOptions,
  CommentsWidgetOptions,
  ComposerOptions,
  CalmLensUpload as CoreCalmLensUpload,
  UploadControllerOptions as CoreUploadControllerOptions,
  UploaderProps as CoreUploaderProps,
  UploadItem as CoreUploadItem,
  UploadSnapshot as CoreUploadSnapshot,
  CropperOptions,
  DocumentViewerOptions,
  FilmstripOptions,
  ImageCrop,
  ImageOptions,
  LocaleInput,
  MediaPickerOptions,
  PageStripOptions,
  PhotoEditorOptions,
  PickedAsset,
  ReportDialogOptions,
  ReviewQueueOptions,
  ReviewsInitialPage,
  ReviewsMessages,
  ReviewsPreviewOptions,
  ReviewsWidgetOptions,
  SiteTheme,
  SpreadsheetViewerOptions,
  TextViewerOptions,
  UploadController,
  UploadFile,
  VideoOptions,
  WaveformOptions,
  WidgetClassNames,
  WidgetIcons,
} from "../ui.js";

// The browser's files are `File`s, so the upload types default to `File` here.
export type UploadItem<F extends UploadFile = File> = CoreUploadItem<F>;
export type CalmLensUpload<F extends UploadFile = File> = CoreCalmLensUpload<F>;
export type UploadSnapshot<F extends UploadFile = File> = CoreUploadSnapshot<F>;
export type UploadControllerOptions<F extends UploadFile = File> = CoreUploadControllerOptions<F>;
export type UploaderProps<F extends UploadFile = File> = CoreUploaderProps<F>;

export interface CalmLensContextOptions<F extends UploadFile = File>
  extends CalmLensProvidedOptions<F> {
  viewerClaims?: ViewerClaims;
  theme?: SiteTheme | null;
  messages?: Partial<CalmLensMessages>;
  icons?: WidgetIcons;
  /** Your own CSS classes by part name, with `root` for each component's element. */
  classNames?: WidgetClassNames;
  /** The language of every component: a registered tag, such as `"es"`, or a `CalmLensLocale`. */
  locale?: LocaleInput;
}

/**
 * Gives every CalmLens component in this component's descendants shared defaults (`uploaderId`,
 * `tokenUrl`, `baseUrl`, `cdnBaseUrl`, `viewerClaims`, `theme`, `messages`, `icons`,
 * `classNames`, `locale`). Call it while the component initialises. An option a component sets itself
 * wins, and a nested call merges with the outer one's options.
 */
export declare const setCalmLensContext: <F extends UploadFile = File>(
  options: CalmLensContextOptions<F>,
) => void;
/** The options the nearest `setCalmLensContext` gave, if any. */
export declare const getCalmLensContext: () => CalmLensContextOptions<File> | undefined;

/** Creates an upload queue for the components, such as one a form starts on submit. */
export declare const createUploadController: <F extends UploadFile = File>(
  options: UploadControllerOptions<F>,
) => UploadController<F>;

export type CalmLensHtmlProps = {
  class?: string;
  style?: string;
  id?: string;
  role?: string;
  title?: string;
  hidden?: boolean;
  tabindex?: number;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  "aria-describedby"?: string;
};

/**
 * A drop zone and file list that uploads through an uploader, shows each file's progress
 * and moderation decision, and reports finished uploads to `onUploaded`.
 */
export declare const CalmLensUploader: Component<
  UploaderProps & CalmLensHtmlProps,
  {
    openPicker(): void;
    openCamera(): void;
    start(): Promise<void>;
    clear(): void;
    focus(): void;
    getController(): UploadController<File>;
    /** Opens the dialog of an uploader with `modal`. */
    openModal(): void;
    /** Closes the dialog of an uploader with `modal`. */
    closeModal(): void;
  }
>;

/**
 * Shows any asset from its asset URL (public or signed), natively in the page: images, websites,
 * video and audio with their adaptive stream, documents, text and spreadsheets, or a preview still
 * or file icon. It reads `{src}/info` once mounted, unless `info` is given. Age-restricted content
 * stays behind its blurred placeholder and a reveal button; content the CDN refuses shows the
 * unavailable notice. `renderUnavailable` and `renderAgeGate` snippets replace the notices.
 */
export declare const CalmLensAsset: Component<
  AssetProps &
    CalmLensHtmlProps & {
      renderUnavailable?: Snippet;
      renderAgeGate?: Snippet<[{ placeholderUrl?: string; confirm?: () => void }]>;
    },
  {
    refresh(): Promise<string>;
    play(): Promise<void> | undefined;
    pause(): void;
  }
>;

/** The public, read-only part of a thread. No browser runtime or API access required. */
export declare const CalmLensCommentsPreview: Component<
  {
    /** Without one, it says it's loading. */
    page?: CommentsInitialPage;
    messages?: Partial<CommentsMessages>;
    /** The widget's other options, such as its icons and heading level. */
    options?: CommentsPreviewOptions;
  } & CalmLensHtmlProps
>;

/**
 * A page's comment thread: comments with their replies, the comment box, sign-in (with your
 * server's commenter `token` or `getToken`, or by email), likes, reports, live updates and the
 * commenter's own account.
 */
export declare const CalmLensComments: Component<
  CommentsWidgetOptions & CalmLensHtmlProps & { initialPage?: CommentsInitialPage },
  {
    reload(): void;
  }
>;

/** The public, read-only part of a reviews thread. No browser runtime or API access required. */
export declare const CalmLensReviewsPreview: Component<
  {
    /** Without one, it says it's loading. */
    page?: ReviewsInitialPage;
    messages?: Partial<ReviewsMessages>;
    icons?: WidgetIcons;
    /** The widget's other options, such as its heading level. */
    options?: ReviewsPreviewOptions;
  } & CalmLensHtmlProps
>;

/**
 * A product or item reviews widget with aggregate ratings, rating breakdown histogram, filters,
 * sorting, verified badges, helpful votes, replies, live updates and reader sign-in.
 */
export declare const CalmLensReviews: Component<
  ReviewsWidgetOptions & CalmLensHtmlProps & { initialPage?: ReviewsInitialPage },
  {
    reload(): void;
  }
>;

/**
 * A responsive image for an asset URL: `srcset` at several widths through the CDN's transforms,
 * lazy loading and a blurred placeholder while it loads. Other attributes go to the `<img>`.
 */
export declare const CalmLensImage: Component<
  ImageOptions &
    CalmLensHtmlProps & {
      onExpired?: () => void | string | Promise<string>;
      onload?: (event: Event) => void;
      onerror?: (event: Event) => void;
    }
>;

/**
 * Plays a video asset: its adaptive (HLS) stream where there is one, otherwise its rendered file,
 * with its preview still as the poster. Other attributes go to the `<video>`.
 */
export declare const CalmLensVideo: Component<
  VideoOptions &
    CalmLensHtmlProps & {
      /**
       * The browser's controls (`true`, the default), none (`false`) or CalmLens's (`"custom"`).
       * With CalmLens's, `class` and `style` go to the element around the video.
       */
      controls?: boolean | "custom";
      width?: number | string;
      height?: number | string;
      autoplay?: boolean;
      loop?: boolean;
      muted?: boolean;
      playsinline?: boolean;
      preload?: "none" | "metadata" | "auto" | "";
      crossorigin?: "anonymous" | "use-credentials" | "" | null;
      children?: Snippet;
    },
  {
    play(): Promise<void> | undefined;
    pause(): void;
  }
>;

/**
 * Plays an audio asset: its adaptive (HLS) stream where there is one, otherwise its rendered file,
 * below its waveform. `class` and `style` go to the element around both, and other attributes to
 * the `<audio>`.
 */
export declare const CalmLensAudio: Component<
  AudioOptions &
    CalmLensHtmlProps & {
      controls?: boolean;
      autoplay?: boolean;
      loop?: boolean;
      muted?: boolean;
      preload?: "none" | "metadata" | "auto" | "";
      crossorigin?: "anonymous" | "use-credentials" | "" | null;
      children?: Snippet;
    },
  {
    play(): Promise<void> | undefined;
    pause(): void;
  }
>;

/**
 * Lists a site's folders and assets for your users to choose one or several, with search, and
 * calls `onSelect` with each chosen asset's ID and URL. It needs a client token from your server:
 * `token`, `getToken` or `tokenUrl`.
 */
export declare const CalmLensMediaPicker: Component<
  MediaPickerOptions & CalmLensHtmlProps,
  {
    getSelected(): readonly PickedAsset[];
    clearSelection(): void;
  }
>;

/**
 * A text and media composer widget. Supports `bind:value`, custom submit handlers, direct asset
 * uploads via `uploaderId` and `token`, and bundle uploads via `startAttachments`.
 */
export declare const CalmLensComposer: Component<
  ComposerOptions & CalmLensHtmlProps,
  {
    clear(): void;
    focus(): void;
    getValue(): string;
    getFiles(): readonly File[];
  },
  "value"
>;

/**
 * A conversation: its messages, and a box to write one. It shows what moderation did to each
 * message, and sends and receives through your own chat service.
 */
export declare const CalmLensChat: Component<
  ChatOptions & CalmLensHtmlProps,
  { focus(): void; scrollToEnd(): void }
>;

/**
 * A dialog where someone says what's wrong with a post, a message or a person.
 */
export declare const CalmLensReportDialog: Component<
  ReportDialogOptions & CalmLensHtmlProps,
  { show(subject?: unknown): void; close(): void }
>;

/**
 * A profile's photos: add, remove and reorder them, with each one checked as it uploads.
 */
export declare const CalmLensPhotoEditor: Component<
  PhotoEditorOptions & CalmLensHtmlProps,
  { openPicker(): void }
>;

/**
 * Shows your reviewers one waiting item at a time, and records what they decide. It reads and
 * decides through your server, so no API key reaches the browser.
 */
export declare const CalmLensReviewQueue: Component<
  ReviewQueueOptions & CalmLensHtmlProps,
  { reload(): Promise<void> }
>;

/**
 * Audio's waveform, which is also its controls: press play, click or drag along it to seek, or use
 * the arrow keys. It controls the `<audio>` or `<video>` in `media`, or your own player through
 * `currentTime`, `duration`, `playing`, `onSeek` and `onPlayingChange`. With `range` and
 * `onRangeChange` it has handles to trim with. `CalmLensAudio` plays an asset with one.
 */
export declare const CalmLensWaveform: Component<
  WaveformOptions & CalmLensHtmlProps,
  { play(): void; pause(): void }
>;

/**
 * Chooses what part of an image to keep: drag its corners, pick a shape, zoom, turn and mirror it.
 * `onChange` has the crop, and `cropTransform` makes a CDN transform of it, so the image can be
 * delivered cropped without uploading it again.
 */
export declare const CalmLensCropper: Component<
  CropperOptions & CalmLensHtmlProps,
  { getCrop(): ImageCrop | undefined }
>;

/**
 * A PDF's pages in a row. With `onPagesChange` they can be dragged into order, left out and added
 * back, and `onSelect` says which one was picked. It draws them with pdf.js: see `enablePdf`.
 */
export declare const CalmLensPageStrip: Component<PageStripOptions & CalmLensHtmlProps>;

/**
 * A video's frames along its length, which are also its controls: press play, click or drag along
 * them to seek, or use the arrow keys. It controls the `<video>` in `media`, or your own player
 * through `currentTime`, `duration`, `playing`, `onSeek` and `onPlayingChange`. With `range` and
 * `onRangeChange` it has handles to trim with.
 */
export declare const CalmLensFilmstrip: Component<
  FilmstripOptions & CalmLensHtmlProps,
  { play(): void; pause(): void }
>;

/** Shows a text asset's text, escaped, in a scrolling region (preview). */
export declare const CalmLensText: Component<TextViewerOptions & CalmLensHtmlProps>;
/** Shows a PDF, or a document rendered as one, a page at a time with pdf.js (preview). */
export declare const CalmLensDocument: Component<DocumentViewerOptions & CalmLensHtmlProps>;
/** Shows a spreadsheet's sheets as tabs and paged tables, from its extracted text (preview). */
export declare const CalmLensSpreadsheet: Component<SpreadsheetViewerOptions & CalmLensHtmlProps>;

export * from "../ui.js";

/** @deprecated Use `CalmLensText`. */
export declare const CalmLensTextViewer: typeof CalmLensText;
/** @deprecated Use `CalmLensDocument`. */
export declare const CalmLensDocumentViewer: typeof CalmLensDocument;
/** @deprecated Use `CalmLensSpreadsheet`. */
export declare const CalmLensSpreadsheetViewer: typeof CalmLensSpreadsheet;
