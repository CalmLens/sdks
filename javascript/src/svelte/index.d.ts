import type { Component, Snippet } from "svelte";
import type {
  AssetProps,
  CalmLensProvidedOptions,
  CommentsInitialPage,
  CommentsWidgetOptions,
  ComposerOptions,
  CalmLensUpload as CoreCalmLensUpload,
  UploadControllerOptions as CoreUploadControllerOptions,
  UploaderProps as CoreUploaderProps,
  UploadItem as CoreUploadItem,
  UploadSnapshot as CoreUploadSnapshot,
  DocumentViewerOptions,
  ImageOptions,
  MediaPickerOptions,
  SpreadsheetViewerOptions,
  TextViewerOptions,
  UploadController,
  UploadFile,
  VideoOptions,
} from "../ui.js";

// The browser's files are `File`s, so the upload types default to `File` here.
export type UploadItem<F extends UploadFile = File> = CoreUploadItem<F>;
export type CalmLensUpload<F extends UploadFile = File> = CoreCalmLensUpload<F>;
export type UploadSnapshot<F extends UploadFile = File> = CoreUploadSnapshot<F>;
export type UploadControllerOptions<F extends UploadFile = File> = CoreUploadControllerOptions<F>;
export type UploaderProps<F extends UploadFile = File> = CoreUploaderProps<F>;
/**
 * Gives every `CalmLensUploader` in this component's descendants these upload options, such as
 * `uploaderId` and `tokenUrl`. Call it while the component initialises. An option an uploader
 * sets itself wins, and a nested call adds to the outer one's options.
 */
export declare const setCalmLensContext: <F extends UploadFile = File>(
  options: CalmLensProvidedOptions<F>,
) => void;
/** The options the nearest `setCalmLensContext` gave, if any. */
export declare const getCalmLensContext: () => CalmLensProvidedOptions<File> | undefined;

/** Creates an upload queue for the components, such as one a form starts on submit. */
export declare const createUploadController: <F extends UploadFile = File>(
  options: UploadControllerOptions<F>,
) => UploadController<F>;

/**
 * A drop zone and file list that uploads through an uploader, shows each file's progress
 * and moderation decision, and reports finished uploads to `onUploaded`.
 */
export declare const CalmLensUploader: Component<UploaderProps>;

/**
 * Shows any asset from its asset URL (public or signed), natively in the page: images, websites,
 * video and audio with their adaptive stream, documents, text and spreadsheets, or a preview still
 * or file icon. It reads `{src}/info` once mounted, unless `info` is given. Age-restricted content
 * stays behind its blurred placeholder and a reveal button; content the CDN refuses shows the
 * unavailable notice. `renderUnavailable` and `renderAgeGate` snippets replace the notices.
 */
export declare const CalmLensAsset: Component<
  AssetProps & {
    renderUnavailable?: Snippet;
    renderAgeGate?: Snippet<[{ placeholderUrl?: string; confirm?: () => void }]>;
  }
>;

/**
 * A page's comment thread: comments with their replies, the comment box, sign-in (with your
 * server's commenter `token` or `getToken`, or by email), likes, reports, live updates and the
 * commenter's own account.
 */
export declare const CalmLensComments: Component<
  CommentsWidgetOptions & { initialPage?: CommentsInitialPage }
>;

/**
 * A responsive image for an asset URL: `srcset` at several widths through the CDN's transforms,
 * lazy loading and a blurred placeholder while it loads. Other attributes go to the `<img>`.
 */
export declare const CalmLensImage: Component<
  ImageOptions & { class?: string; [attribute: string]: unknown }
>;

/**
 * Plays a video asset: its adaptive (HLS) stream where there is one, otherwise its rendered file,
 * with its preview still as the poster. Other attributes go to the `<video>`.
 */
export declare const CalmLensVideo: Component<
  VideoOptions & {
    controls?: boolean;
    class?: string;
    children?: Snippet;
    [attribute: string]: unknown;
  }
>;

/**
 * Lists a site's folders and assets for your users to choose one or several, with search, and
 * calls `onSelect` with each chosen asset's ID and URL. It needs a picker token from your server:
 * `token`, `getToken` or `tokenUrl`.
 */
export declare const CalmLensMediaPicker: Component<MediaPickerOptions>;

/**
 * A text and media composer widget. Supports custom submit handlers, direct asset uploads via
 * `uploaderId` and `token`, and bundle uploads via `startAttachments`.
 */
export declare const CalmLensComposer: Component<ComposerOptions>;

/** Shows a text asset's text, escaped, in a scrolling region (preview). */
export declare const CalmLensTextViewer: Component<TextViewerOptions>;
/** Shows a PDF, or a document rendered as one, a page at a time with pdf.js (preview). */
export declare const CalmLensDocumentViewer: Component<DocumentViewerOptions>;
/** Shows a spreadsheet's sheets as tabs and paged tables, from its extracted text (preview). */
export declare const CalmLensSpreadsheetViewer: Component<SpreadsheetViewerOptions>;

export * from "../ui.js";
