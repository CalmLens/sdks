// Web components for uploads, assets and comments, for plain HTML, Angular, Solid, Lit and any
// other UI library: `<calmlens-uploader>`, `<calmlens-asset>`, the asset viewers and
// `<calmlens-comments>`. Importing this module defines them all. They render into the page (no
// shadow DOM), so the stylesheet and your own CSS apply.

import { CalmLensAssetElement } from "./asset/Elements";
import { CalmLensChatElement } from "./chat/Elements";
import type { CdnTransform, ViewerClaims } from "./client/CalmLensTypes";
import { type CalmLensCommentsElement, defineCalmLensCommentsElement } from "./comments/Element";
import { type CalmLensComposerElement, defineCalmLensComposerElement } from "./composer/Elements";
import { CalmLensCropperElement } from "./cropper/Elements";
import { CalmLensFilmstripElement } from "./filmstrip/Elements";
import { CalmLensAudioElement, CalmLensImageElement, CalmLensVideoElement } from "./media/Elements";
import { CalmLensMusicElement } from "./music/Elements";
import { CalmLensPageStripElement } from "./pages/Elements";
import { CalmLensPhotoEditorElement } from "./photos/Elements";
import { CalmLensMediaPickerElement } from "./picker/Elements";
import { CalmLensReviewQueueElement } from "./queue/Elements";
import { CalmLensReportDialogElement } from "./report/Elements";
import { type CalmLensReviewsElement, defineCalmLensReviewsElement } from "./reviews/Element";
import type { AssetDisplay } from "./ui/Asset";
import type { UploadControllerOptions } from "./ui/BrowserUpload";
import type { ChatOptions } from "./ui/chat/Widget";
import type { DiscussionSort, DiscussionThreadSort } from "./ui/comments/Api";
import type { CropperOptions } from "./ui/cropper/Widget";
import type { CustomElementAttributes } from "./ui/ElementUtils";
import type { FilmstripOptions } from "./ui/filmstrip/Widget";
import type { ImageOptions } from "./ui/Image";
import type { PageStripOptions } from "./ui/pages/Widget";
import type { PhotoEditorOptions } from "./ui/photos/Widget";
import type { ReviewQueueOptions } from "./ui/queue/Widget";
import type { ReportDialogOptions } from "./ui/report/Widget";
import type { WaveformOptions } from "./ui/waveform/Widget";
import { CalmLensUploaderElement } from "./uploader/Elements";
import {
  type CalmLensDocumentElement,
  type CalmLensDocumentViewerElement,
  type CalmLensSpreadsheetElement,
  type CalmLensSpreadsheetViewerElement,
  type CalmLensTextElement,
  type CalmLensTextViewerElement,
  defineCalmLensViewerElements,
} from "./viewers/Elements";
import { CalmLensWaveformElement } from "./waveform/Elements";

export { CalmLensAssetElement } from "./asset/Elements";
export * from "./chat/Elements";
export * from "./comments/Element";
export * from "./composer/Elements";
export * from "./cropper/Elements";
export * from "./filmstrip/Elements";
export * from "./media/Elements";
export * from "./pages/Elements";
export * from "./photos/Elements";
export * from "./picker/Elements";
export * from "./queue/Elements";
export * from "./report/Elements";
export * from "./reviews/Element";
export * from "./ui";
export type {
  CalmLensUpload,
  UploadControllerOptions,
  UploaderProps,
  UploadItem,
  UploadSnapshot,
} from "./ui/BrowserUpload";
export { createUploadController } from "./ui/BrowserUpload";
export type { CalmLensElementEvents } from "./ui/ElementEvents";
export { CalmLensUploaderElement } from "./uploader/Elements";
export * from "./viewers/Elements";
export * from "./waveform/Elements";

/** Defines `<calmlens-uploader>` and `<calmlens-asset>`, if they aren't defined yet. */
export const defineCalmLensElements = (): void => {
  if (typeof customElements === "undefined") return;
  if (!customElements.get("calmlens-uploader")) {
    customElements.define("calmlens-uploader", CalmLensUploaderElement);
  }
  if (!customElements.get("calmlens-asset")) {
    customElements.define("calmlens-asset", CalmLensAssetElement);
  }
};

/**
 * Defines `<calmlens-image>`, `<calmlens-video>`, `<calmlens-audio>` and `<calmlens-media-picker>`.
 */
export const defineCalmLensMediaElements = (): void => {
  if (typeof customElements === "undefined") return;
  const elements = {
    "calmlens-image": CalmLensImageElement,
    "calmlens-video": CalmLensVideoElement,
    "calmlens-audio": CalmLensAudioElement,
    "calmlens-music": CalmLensMusicElement,
    "calmlens-waveform": CalmLensWaveformElement,
    "calmlens-filmstrip": CalmLensFilmstripElement,
    "calmlens-cropper": CalmLensCropperElement,
    "calmlens-page-strip": CalmLensPageStripElement,
    "calmlens-media-picker": CalmLensMediaPickerElement,
  };
  for (const [name, element] of Object.entries(elements)) {
    if (!customElements.get(name)) customElements.define(name, element);
  }
};

defineCalmLensElements();
defineCalmLensMediaElements();
defineCalmLensCommentsElement();
defineCalmLensReviewsElement();
defineCalmLensComposerElement();
defineCalmLensViewerElements();
for (const [name, element] of Object.entries({
  "calmlens-chat": CalmLensChatElement,
  "calmlens-report-dialog": CalmLensReportDialogElement,
  "calmlens-photo-editor": CalmLensPhotoEditorElement,
  "calmlens-review-queue": CalmLensReviewQueueElement,
})) {
  if (typeof customElements !== "undefined" && !customElements.get(name))
    customElements.define(name, element);
}

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-uploader": CalmLensUploaderElement;
    "calmlens-asset": CalmLensAssetElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-uploader": CustomElementAttributes<{
        name?: string;
        "project-id"?: string;
        projectId?: string;
        "uploader-id"?: string;
        uploaderId?: string;
        "token-url"?: string;
        tokenUrl?: string;
        token?: UploadControllerOptions["token"];
        humanCheck?: UploadControllerOptions["humanCheck"];
        accept?: string;
        "max-file-size-in-bytes"?: number | string;
        maxFileSizeInBytes?: number;
        /** @deprecated Use `max-file-size-in-bytes`. */
        "max-file-size"?: number | string;
        /** @deprecated Use `maxFileSizeInBytes`. */
        maxFileSize?: number;
        byType?: UploadControllerOptions["byType"];
        crop?: UploadControllerOptions["crop"] | string;
        "no-auto-upload"?: boolean | string;
        autoUpload?: boolean;
        multiple?: boolean | string;
        "max-files"?: number | string;
        maxFiles?: number;
        concurrency?: number | string;
        "decision-timeout-ms"?: number | string;
        decisionTimeoutMs?: number;
        disabled?: boolean | string;
        capture?: "user" | "environment";
        camera?: boolean | string;
        "base-url"?: string;
        baseUrl?: string;
        "cdn-base-url"?: string;
        cdnBaseUrl?: string;
      }>;
      "calmlens-asset": CustomElementAttributes<{
        src?: string;
        display?: AssetDisplay;
        "viewer-claims"?: string;
        viewerClaims?: ViewerClaims;
        alt?: string;
        fit?: "contain" | "cover";
        "aspect-ratio"?: number | string;
        aspectRatio?: number;
        eager?: boolean | string;
        "fetch-priority"?: "high" | "low" | "auto";
        fetchPriority?: "high" | "low" | "auto";
        lens?: string;
        transform?: string | CdnTransform;
        widths?: string | number[];
        sizes?: string;
        "no-controls"?: boolean | string;
        controls?: boolean;
        autoplay?: boolean | string;
        autoPlay?: boolean;
        muted?: boolean | string;
        loop?: boolean | string;
        "no-stream"?: boolean | string;
        stream?: boolean;
        "initial-page"?: number | string;
        initialPage?: number;
        "page-size"?: number | string;
        pageSize?: number;
      }>;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-image": CalmLensImageElement;
    "calmlens-video": CalmLensVideoElement;
    "calmlens-audio": CalmLensAudioElement;
    "calmlens-music": CalmLensMusicElement;
    "calmlens-media-picker": CalmLensMediaPickerElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-image": CustomElementAttributes<{
        src: string;
        alt: string;
        widths?: string | number[];
        sizes?: string;
        lens?: string;
        transform?: string | CdnTransform;
        width?: number | string;
        height?: number | string;
        eager?: boolean | string;
        "fetch-priority"?: ImageOptions["fetchPriority"];
        fetchPriority?: ImageOptions["fetchPriority"];
        placeholder?: string;
        "viewer-claims"?: string;
        viewerClaims?: ViewerClaims;
      }>;
      "calmlens-video": CustomElementAttributes<{
        src: string;
        poster?: string;
        lens?: string;
        "no-stream"?: boolean | string;
        stream?: boolean;
        "no-captions"?: boolean | string;
        captions?: boolean;
        "captions-language"?: string;
        captionsLanguage?: string;
        "no-controls"?: boolean | string;
        controls?: boolean;
        autoplay?: boolean | string;
        autoPlay?: boolean;
        muted?: boolean | string;
        loop?: boolean | string;
        width?: number | string;
        height?: number | string;
        label?: string;
        "viewer-claims"?: string;
        viewerClaims?: ViewerClaims;
      }>;
      "calmlens-audio": CustomElementAttributes<{
        src: string;
        "no-waveform"?: boolean | string;
        waveform?: boolean;
        "no-stream"?: boolean | string;
        stream?: boolean;
        "no-captions"?: boolean | string;
        captions?: boolean;
        "captions-language"?: string;
        captionsLanguage?: string;
        "no-controls"?: boolean | string;
        controls?: boolean;
        autoplay?: boolean | string;
        autoPlay?: boolean;
        muted?: boolean | string;
        loop?: boolean | string;
        label?: string;
        "viewer-claims"?: string;
        viewerClaims?: ViewerClaims;
      }>;
      "calmlens-music": CustomElementAttributes<{
        src: string;
        "title-text"?: string;
        loop?: boolean | string;
        "start-on-first-press"?: boolean | string;
      }>;
      "calmlens-media-picker": CustomElementAttributes<{
        name?: string;
        disabled?: boolean | string;
        "project-id"?: string;
        projectId?: string;
        token?: string;
        "token-url"?: string;
        tokenUrl?: string;
        multiple?: boolean | string;
        "max-selected"?: number | string;
        maxSelected?: number;
        accept?: string;
        "folder-id"?: string;
        folderId?: string;
        "base-url"?: string;
        baseUrl?: string;
        cancelable?: boolean | string;
      }>;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-comments": CalmLensCommentsElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-comments": CustomElementAttributes<{
        "project-id"?: string;
        projectId?: string;
        thread: string;
        namespace?: string;
        url?: string;
        "page-title"?: string;
        pageTitle?: string;
        token?: string | null;
        "token-url"?: string;
        tokenUrl?: string;
        sort?: DiscussionSort;
        "heading-level"?: 1 | 2 | 3 | 4 | 5 | 6 | number;
        headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
        "base-url"?: string;
        baseUrl?: string;
        "cdn-base-url"?: string;
        cdnBaseUrl?: string;
        "no-live"?: boolean | string;
        live?: boolean;
      }>;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-reviews": CalmLensReviewsElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-reviews": CustomElementAttributes<{
        "project-id"?: string;
        projectId?: string;
        thread: string;
        namespace?: string;
        url?: string;
        "page-title"?: string;
        pageTitle?: string;
        token?: string | null;
        "token-url"?: string;
        tokenUrl?: string;
        sort?: DiscussionThreadSort;
        "heading-level"?: 1 | 2 | 3 | 4 | 5 | 6 | number;
        headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
        "no-title"?: boolean | string;
        showTitle?: boolean;
        "no-replies"?: boolean | string;
        allowReplies?: boolean;
        "base-url"?: string;
        baseUrl?: string;
        "cdn-base-url"?: string;
        cdnBaseUrl?: string;
        "no-live"?: boolean | string;
        live?: boolean;
      }>;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-composer": CalmLensComposerElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-composer": CustomElementAttributes<{
        name?: string;
        value?: string;
        "default-value"?: string;
        defaultValue?: string;
        label?: string;
        placeholder?: string;
        rows?: number | string;
        "max-length"?: number | string;
        maxLength?: number;
        "submit-on-enter"?: boolean | string;
        submitOnEnter?: boolean;
        accept?: string;
        multiple?: boolean | string;
        "max-files"?: number | string;
        maxFiles?: number;
        "max-file-size-in-bytes"?: number | string;
        maxFileSizeInBytes?: number;
        /** @deprecated Use `max-file-size-in-bytes`. */
        "max-file-size"?: number | string;
        /** @deprecated Use `maxFileSizeInBytes`. */
        maxFileSize?: number;
        "allow-empty"?: boolean | string;
        allowEmpty?: boolean;
        "no-clear-on-submit"?: boolean | string;
        clearOnSubmit?: boolean;
        disabled?: boolean | string;
        "submit-label"?: string;
        submitLabel?: string;
        "cancel-label"?: string;
        cancelLabel?: string;
        "no-attachments"?: boolean | string;
        attachments?: boolean;
        "project-id"?: string;
        projectId?: string;
        "uploader-id"?: string;
        uploaderId?: string;
        token?: string;
        "token-url"?: string;
        tokenUrl?: string;
        "base-url"?: string;
        baseUrl?: string;
        "cdn-base-url"?: string;
        cdnBaseUrl?: string;
        cancelable?: boolean | string;
      }>;
    }
  }
}

type CommonViewerAttrs = {
  src: string;
  label?: string;
  "viewer-claims"?: string;
  viewerClaims?: ViewerClaims;
};

type TextAttributes = CustomElementAttributes<CommonViewerAttrs & { text?: string }>;
type DocumentAttributes = CustomElementAttributes<
  CommonViewerAttrs & { "initial-page"?: number | string; initialPage?: number }
>;
type SpreadsheetAttributes = CustomElementAttributes<
  CommonViewerAttrs & { "page-size"?: number | string; pageSize?: number; text?: string }
>;

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-text": CalmLensTextElement;
    /** @deprecated Use `calmlens-text`. */
    "calmlens-text-viewer": CalmLensTextViewerElement;
    "calmlens-document": CalmLensDocumentElement;
    /** @deprecated Use `calmlens-document`. */
    "calmlens-document-viewer": CalmLensDocumentViewerElement;
    "calmlens-spreadsheet": CalmLensSpreadsheetElement;
    /** @deprecated Use `calmlens-spreadsheet`. */
    "calmlens-spreadsheet-viewer": CalmLensSpreadsheetViewerElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-text": TextAttributes;
      "calmlens-document": DocumentAttributes;
      "calmlens-spreadsheet": SpreadsheetAttributes;
      /** @deprecated Use `calmlens-text`. */
      "calmlens-text-viewer": TextAttributes;
      /** @deprecated Use `calmlens-document`. */
      "calmlens-document-viewer": DocumentAttributes;
      /** @deprecated Use `calmlens-spreadsheet`. */
      "calmlens-spreadsheet-viewer": SpreadsheetAttributes;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-chat": CalmLensChatElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-chat": CustomElementAttributes<Partial<ChatOptions>>;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-report-dialog": CalmLensReportDialogElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-report-dialog": CustomElementAttributes<Partial<ReportDialogOptions>>;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-photo-editor": CalmLensPhotoEditorElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-photo-editor": CustomElementAttributes<Partial<PhotoEditorOptions>>;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-review-queue": CalmLensReviewQueueElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-review-queue": CustomElementAttributes<Partial<ReviewQueueOptions>>;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    "calmlens-waveform": CalmLensWaveformElement;
    "calmlens-filmstrip": CalmLensFilmstripElement;
    "calmlens-cropper": CalmLensCropperElement;
    "calmlens-page-strip": CalmLensPageStripElement;
  }
  namespace JSX {
    interface IntrinsicElements {
      "calmlens-waveform": CustomElementAttributes<Partial<WaveformOptions>>;
      "calmlens-filmstrip": CustomElementAttributes<Partial<FilmstripOptions>>;
      "calmlens-cropper": CustomElementAttributes<Partial<CropperOptions>>;
      "calmlens-page-strip": CustomElementAttributes<Partial<PageStripOptions>>;
    }
  }
}

export * from "./ElementPreviews";
