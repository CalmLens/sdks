// What `CalmLensAsset` shows, in every binding: the view for an asset URL and its display info,
// and the session that fetches the info, refreshes an expired signed URL and follows the CDN's
// refusals. Independent of both the framework and the DOM.

import { appendAssetLocation, assetUrlOf, getAssetInfo } from "../client/CalmLensCdn";
import { CalmLensError } from "../client/CalmLensError";
import type {
  AssetAvailability,
  CdnResource,
  CdnTransform,
  ViewerClaims,
} from "../client/CalmLensTypes";
import type { UploadFileIconFamily } from "./FileIcons";
import type { WidgetIcons } from "./Icons";
import {
  BUILT_IN_WIDTH_LENSES,
  DEFAULT_IMAGE_WIDTHS,
  effectiveClaims,
  hasExplicitSize,
  type ImageView,
  withWidth,
} from "./Image";
import { localTransformOf } from "./LocalTransform";
import { decodePlaceholderHash, onUploadedImage, uploadedImageOf } from "./PlaceholderHash";
import { getAssetViewerKind, type PdfAssetOptions, type ViewerAsset } from "./viewers/ViewerAsset";

export { assetAlt } from "./viewers/ViewerAsset";
export { BUILT_IN_WIDTH_LENSES, DEFAULT_IMAGE_WIDTHS, decodePlaceholderHash, hasExplicitSize };

/** `full` shows the asset itself; `preview` shows its still, for grids and lists. */
export type AssetDisplay = "full" | "preview";

/** How images, preview stills and website screenshots load. */
export interface AssetImageOptions {
  /** A named lens, such as `avatar`. */
  lens?: string;
  /** A transform applied after the lens, as a selector string or structured options. */
  transform?: CdnTransform;
  /** Widths to offer in `srcset`, so browsers fetch the smallest that fits `sizes`. */
  widths?: number[];
  /** The `sizes` attribute for `widths`, such as `(min-width: 768px) 50vw, 100vw`. */
  sizes?: string;
}

/** How video and audio play. */
export interface AssetVideoOptions {
  autoPlay?: boolean;
  /** Needed for `autoPlay` in most browsers. */
  muted?: boolean;
  loop?: boolean;
  /** The player's controls. Defaults to `true`. */
  controls?: boolean;
  /**
   * Whether to play the adaptive stream when the asset has one; defaults to `true`. It plays
   * natively where the browser plays HLS (Safari and iOS), and otherwise through hls.js, which
   * loads only then; browsers with neither, and a stream that fails, play the rendered file.
   */
  stream?: boolean;
}

/** How documents (PDFs, and documents and presentations rendered as one) show. */
export interface AssetDocumentOptions {
  /** The page shown first, from 1. */
  initialPage?: number;
  /** Where pdf.js loads its worker, fonts and decoders from. */
  pdf?: PdfAssetOptions;
}

/** How spreadsheets show. */
export interface AssetSpreadsheetOptions {
  /** Rows shown at a time. Defaults to 100. */
  pageSize?: number;
  /**
   * Reads the sheets' text yourself, such as from the spreadsheet's text child asset. A
   * spreadsheet's sheets are not beneath its own asset URL, so without it the viewer shows its
   * failure notice.
   */
  getText?: () => Promise<string>;
}

/** The options every binding's `CalmLensAsset` reads to decide what it shows. */
export interface AssetOptions {
  icons?: WidgetIcons;
  /**
   * The asset URL: public (`cdn.getAssetUrl`) or signed (`cdn.signAssetUrl`). Nothing is requested
   * until it is set.
   */
  src?: string;
  /** Defaults to `full`. */
  display?: AssetDisplay;
  /** The viewer's region and age confirmation, added to every request. */
  viewerClaims?: ViewerClaims;
  /**
   * The asset's display info, prefetched with `getAssetInfo` (on your server, for server
   * rendering). Without it, the component fetches `{src}/info` once mounted.
   */
  info?: ViewerAsset;
  image?: AssetImageOptions;
  video?: AssetVideoOptions;
  document?: AssetDocumentOptions;
  spreadsheet?: AssetSpreadsheetOptions;
  /**
   * Returns a fresh asset URL once a signed one expires; your server signs it. Without it, an
   * expired URL shows the unavailable notice.
   */
  onExpired?: () => string | Promise<string>;
}

/** An image at one of the widths in `image.widths`. */
export interface AssetImageSource {
  src: string;
  width: number;
}

/** What `CalmLensAsset` renders. */
export type AssetView =
  /** No `src` yet, or its info is loading: a box sized from `aspectRatio`. */
  | { kind: "pending"; placeholderUrl?: string }
  | { kind: "unavailable" }
  /** Age-restricted for this viewer: the blurred placeholder behind a notice. */
  | { kind: "age-restricted"; placeholderUrl?: string }
  | {
      kind: "image";
      src: string;
      srcSet?: string;
      /** One URL per width, smallest first, for apps that pick their own. */
      sources?: AssetImageSource[];
      width?: number;
      height?: number;
      placeholderUrl?: string;
    }
  /** A website's screenshot, with a link to the page when it is an http(s) address. */
  | {
      kind: "website";
      src: string;
      srcSet?: string;
      sources?: AssetImageSource[];
      width?: number;
      height?: number;
      placeholderUrl?: string;
      link?: string;
    }
  /** Video, whose `stream`, when there is one, plays in place of the rendered file `src`. */
  | {
      kind: "video";
      src: string;
      stream?: string;
      poster?: string;
      /**
       * WebVTT captions, shown through a `<track>`, with their language when it is known and, for
       * `CalmLensVideo`, the track's label.
       */
      captions?: { src: string; language?: string; label?: string };
      width?: number;
      height?: number;
      placeholderUrl?: string;
    }
  /** Audio, whose `stream`, when there is one, plays in place of the rendered file `src`. */
  | {
      kind: "audio";
      src: string;
      stream?: string;
      waveformUrl?: string;
      peaks?: readonly number[];
      captions?: { src: string; language?: string; label?: string };
    }
  /**
   * A PDF, or a document rendered as one, shown by the document viewer once it loads; until then,
   * its first page's still (`still`) and a link that opens it (`src`).
   */
  | { kind: "document"; src: string; still?: string }
  /** Text, shown by the text viewer. */
  | { kind: "text" }
  /** A spreadsheet, shown by the spreadsheet viewer. */
  | { kind: "spreadsheet" }
  /** An asset with nothing to show, as its file-type icon. */
  | { kind: "file"; icon: UploadFileIconFamily | "unknown" };

/** The file-type icon for an asset with nothing to show, from its type. */
const FILE_ICONS: Record<string, UploadFileIconFamily> = {
  image: "images",
  video: "video",
  audio: "audio",
  "plaintext-document": "documents",
  "multimedia-document": "documents",
  website: "documents",
};

/** A web page's address, if the viewer may link to it. */
const pageLink = (address: string | null | undefined): string | undefined => {
  if (!address) return undefined;
  try {
    const url = new URL(address);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The asset URL without any query; claims are added per resource. A resource URL beneath it, such
 * as a URL signed for `original`, gives the asset URL its resources load beneath.
 */
const baseOf = (src: string) => assetUrlOf(src);

/**
 * What `CalmLensAsset` shows for an asset URL and its display info: the image with its
 * responsive widths, a website's screenshot and link, video with its poster and stream, audio with
 * its waveform, a document, text or spreadsheet viewer, a preview still, a file icon, the age
 * notice or the unavailable notice. `unavailable` is the session's verdict after the CDN refused
 * the asset.
 */
export const getAssetView = (
  options: Pick<AssetOptions, "display" | "viewerClaims" | "image" | "video">,
  state: { src?: string; info?: ViewerAsset; unavailable?: boolean; failed?: boolean },
): AssetView => {
  const { src, info } = state;
  if (state.unavailable || state.failed) return { kind: "unavailable" };
  if (!src) return { kind: "pending" };
  const base = baseOf(src);
  const claims = effectiveClaims(src, options.viewerClaims);
  const url = (resource: CdnResource, location: { lens?: string; transform?: CdnTransform } = {}) =>
    appendAssetLocation(base, {
      resource,
      ...location,
      // The placeholder is public whatever the asset's age rating; only its region matters.
      viewerClaims:
        resource === "placeholder"
          ? claims?.region
            ? { region: claims.region }
            : undefined
          : claims,
    });
  if (!info) return { kind: "pending" };
  const content = info.content ?? {};
  const { rendered, preview } = content;
  const placeholderUrl =
    decodePlaceholderHash(preview?.thumbhash) ??
    (preview || rendered?.kind === "image" ? url("placeholder") : undefined);
  if (info.availability === "unavailable") return { kind: "unavailable" };
  if (info.availability === "age-restricted") return { kind: "age-restricted", placeholderUrl };

  const image = options.image ?? {};
  const still = (
    resource: "rendered" | "preview",
    size?: { width?: number | null; height?: number | null } | null,
  ) => {
    const build = (width?: number) => {
      const builtInLens =
        !image.lens && width !== undefined ? BUILT_IN_WIDTH_LENSES[width] : undefined;
      return url(resource, {
        lens: builtInLens ?? image.lens,
        transform: builtInLens ? image.transform : withWidth(image.transform, width),
      });
    };
    const explicitWidths = image.widths !== undefined;
    let sources: AssetImageSource[];
    if (explicitWidths) {
      const widths = [...new Set(image.widths ?? [])]
        .filter((width) => Number.isSafeInteger(width) && width > 0)
        .sort((a, b) => a - b);
      sources = widths.map((width) => ({ src: build(width), width }));
    } else if (resource === "rendered" && !image.lens && !hasExplicitSize(image.transform)) {
      const maxWidth = size?.width ?? undefined;
      const candidates = DEFAULT_IMAGE_WIDTHS.filter((width) => !maxWidth || width < maxWidth);
      sources = candidates.map((width) => ({ src: build(width), width }));
      if (maxWidth && candidates.length > 0 && maxWidth <= DEFAULT_IMAGE_WIDTHS.at(-1)!) {
        sources.push({ src: build(), width: maxWidth });
      }
    } else {
      sources = [];
    }
    return {
      src: explicitWidths ? (sources.at(-1)?.src ?? build()) : build(),
      srcSet: sources.length
        ? sources.map(({ src: source, width }) => `${source} ${width}w`).join(", ")
        : undefined,
      sources: sources.length ? sources : undefined,
      width: size?.width ?? undefined,
      height: size?.height ?? undefined,
      placeholderUrl,
    };
  };
  const icon = (): AssetView => ({ kind: "file", icon: FILE_ICONS[info.type ?? ""] ?? "unknown" });

  if (options.display === "preview") {
    if (preview) return { kind: "image", ...still("preview", preview) };
    if (rendered?.kind === "image") return { kind: "image", ...still("rendered", rendered) };
    return icon();
  }
  switch (getAssetViewerKind(info)) {
    case "image":
      return { kind: "image", ...still("rendered", rendered) };
    case "website":
      return rendered
        ? { kind: "website", ...still("rendered", rendered), link: pageLink(info.externalUrl) }
        : icon();
    case "media": {
      const streams = options.video?.stream !== false && content.hls?.status === "ready";
      if (rendered?.kind === "audio") {
        return {
          kind: "audio",
          src: url("rendered"),
          stream: streams ? url("hls") : undefined,
          waveformUrl: preview ? url("preview") : undefined,
          peaks: rendered.peaks?.length ? rendered.peaks : undefined,
          captions: content.captions
            ? { src: url("captions"), language: content.captions.language ?? undefined }
            : undefined,
        };
      }
      return {
        kind: "video",
        src: url("rendered"),
        stream: streams ? url("hls") : undefined,
        poster: preview ? url("preview") : undefined,
        captions: content.captions
          ? { src: url("captions"), language: content.captions.language ?? undefined }
          : undefined,
        width: rendered?.width ?? undefined,
        height: rendered?.height ?? undefined,
        // The native poster already fills the player. A blurred layer behind it
        // can bleed through at fractional edges until metadata loads.
        placeholderUrl: preview ? undefined : placeholderUrl,
      };
    }
    case "document":
      return {
        kind: "document",
        src: url("rendered"),
        still: preview ? url("preview") : undefined,
      };
    case "text":
      return { kind: "text" };
    case "spreadsheet":
      return { kind: "spreadsheet" };
    default:
      return preview ? { kind: "image", ...still("preview", preview) } : icon();
  }
};

/** The image `CalmLensAsset` shows, as the `<img>` that every binding's `CalmLensImage` renders. */
export const getAssetImageView = (
  view: Extract<AssetView, { kind: "image" | "website" }>,
  options: Pick<AssetOptions, "viewerClaims" | "image"> & {
    lazy?: boolean;
    fetchPriority?: ImageView["fetchPriority"];
  },
  state: { src?: string; info?: ViewerAsset },
): ImageView => {
  const src = state.src ?? "";
  const base = baseOf(src);
  const { image, lazy } = options;
  return {
    src: view.src,
    srcSet: view.srcSet,
    sizes: view.srcSet ? (image?.sizes ?? (lazy ? "auto, 100vw" : "100vw")) : undefined,
    width: view.width,
    height: view.height,
    loading: lazy ? "lazy" : undefined,
    decoding: "async",
    fetchPriority: options.fetchPriority,
    infoUrl: appendAssetLocation(base, {
      resource: "info",
      viewerClaims: effectiveClaims(src, options.viewerClaims),
    }),
    // A signed URL doesn't name the asset
    blurOf: state.info?.id ?? base,
    localTransform: localTransformOf(image?.lens, image?.transform),
  };
};

/** Whether the viewer can see the asset, once that is known. */
export const getShownAvailability = (
  view: AssetView,
  state: Pick<AssetSessionState, "waiting">,
): AssetAvailability | undefined => {
  if (view.kind === "pending" || state.waiting) return undefined;
  if (view.kind === "unavailable" || view.kind === "age-restricted") return view.kind;
  return "available";
};

/** An image's info before CalmLens can give it, so that the image has somewhere to show. */
const toImageInfo = (info: ViewerAsset | undefined, id: string, hash?: string): ViewerAsset => {
  const content = info?.content;
  return {
    ...info,
    id: info?.id ?? id,
    type: "image",
    availability: "available",
    content: {
      ...content,
      rendered: content?.rendered ?? {
        kind: "image",
        width: content?.width,
        height: content?.height,
      },
      preview: content?.preview ?? (hash ? { thumbhash: hash } : undefined),
    },
  };
};

/** Width divided by height of what the view shows, when it is known, so the box keeps its size. */
export const getAssetAspectRatio = (
  view: AssetView,
  info: ViewerAsset | undefined,
  aspectRatio?: number,
): number | undefined => {
  if (aspectRatio) return aspectRatio;
  if ("width" in view && view.width && view.height) return view.width / view.height;
  const size = info?.content?.rendered ?? info?.content?.preview;
  return size?.width && size.height && view.kind !== "audio" ? size.width / size.height : undefined;
};

/** A key that changes whenever the view must load something new. */
export const getAssetViewKey = (view: AssetView): string => {
  switch (view.kind) {
    case "image":
    case "website":
      return `${view.kind} ${view.src} ${view.srcSet ?? ""}`;
    case "video":
      return `video ${view.src} ${view.stream ?? ""} ${view.poster ?? ""}`;
    case "audio":
      return `audio ${view.src} ${view.stream ?? ""} ${view.waveformUrl ?? ""}`;
    case "document":
      return `document ${view.src}`;
    case "file":
      return `file ${view.icon}`;
    default:
      return view.kind;
  }
};

/**
 * The image URL to load for a box `displayWidth` pixels wide: the smallest width that covers it,
 * or the largest when none does. Without widths, or before the box is measured, the view's own
 * `src`. Apps without `srcset` pass their measured size.
 */
export const pickAssetSource = (
  view: Extract<AssetView, { kind: "image" | "website" }>,
  displayWidth: number | undefined,
): string => {
  const { sources } = view;
  if (!sources?.length || !displayWidth) return view.src;
  return (
    (sources.find((source) => source.width >= displayWidth) ?? sources.at(-1))?.src ?? view.src
  );
};

/** Audio's waveform peaks as bar heights, in percent of the waveform's height. */
export const getPeakHeights = (peaks: readonly number[]): number[] =>
  peaks.map((peak) => Math.round(Math.min(1, Math.max(0.02, peak)) * 1000) / 10);

/** How much of a media element has played, in percent, to one decimal place. */
export const getPlayedPercent = (media: { currentTime: number; duration: number }): number =>
  Number.isFinite(media.duration) && media.duration > 0
    ? Math.round(Math.min(1, Math.max(0, media.currentTime / media.duration)) * 1000) / 10
    : 0;

/**
 * How soon after an image element mounts an `onload` still counts as a browser cache hit (such as
 * the HTTP disk cache, where `complete` is false on mount) and appears immediately without fading.
 */
export const INSTANT_LOAD_MS = 50;

/** True when an image element is already decoded in the browser's memory cache. */
export const isImageReady = (
  image: { complete: boolean; naturalWidth: number } | null | undefined,
): boolean => Boolean(image?.complete && image.naturalWidth > 0);

/** Where a video or audio element was when its URL failed, to resume once a fresh one loads. */
export interface MediaPlayback {
  position: number;
  playing: boolean;
}

/** What a session knows: the asset URL in use, the display info, and the CDN's verdict. */
export interface AssetSessionState {
  src?: string;
  info?: ViewerAsset;
  /** The CDN refused the asset, or its URL expired with no fresh one. */
  unavailable: boolean;
  /**
   * The asset is available, but what was shown of it failed to load, such as an image size the
   * project doesn't allow without a signature: a load error, which the component reports through
   * its error callback. It shows the unavailable notice too.
   */
  failed: boolean;
  /**
   * An image uploaded from this page, or still being moderated: its `<img>` shows what it can until
   * CalmLens serves it.
   */
  waiting: boolean;
  /** The underlying error when the asset failed or was refused, if known. */
  error?: Error;
}

const codeOf = (error: unknown) => (CalmLensError.isCalmLensError(error) ? error.code : undefined);

const toError = (error: unknown, fallback: string): Error =>
  error instanceof Error ? error : new Error(error ? String(error) : fallback);

/**
 * One `CalmLensAsset`'s connection to the CDN. Each render calls `update` with the options and
 * renders `getAssetView` of what it returns; once mounted, `load` fetches `{src}/info` when `info`
 * isn't given. Nothing is requested before `src` is set. A resource that fails to load
 * (`failed`) is retried once beneath a fresh asset URL from `onExpired`; then, or without
 * `onExpired`, the info is read again, and the CDN's answer decides: content it now refuses shows
 * the unavailable or age notice, whatever the info said before. `onChange` runs whenever the state
 * changes, so the component renders again.
 */
export class AssetSession {
  readonly #onChange: () => void;
  #options: AssetOptions = {};
  #given?: string;
  #src?: string;
  #claimsKey?: string;
  #info?: ViewerAsset;
  #infoKey?: string;
  #loading?: string;
  #override?: AssetAvailability;
  #unavailable = false;
  #failed = false;
  #error?: Error;
  #refreshing = false;
  #refreshPromise?: Promise<string>;
  #resume?: MediaPlayback;
  #generation = 0;
  #waiting = false;
  /** The info an image is shown with while it waits. */
  #waitingInfo?: ViewerAsset;
  /** Waiting ended without the image. */
  #gaveUp = false;
  #hasLoaded = false;
  #stopListening?: () => void;

  constructor(onChange: () => void) {
    this.#onChange = onChange;
  }

  /** The state for these options. It sends nothing: call `load` once mounted. */
  update(options: AssetOptions): AssetSessionState {
    this.#options = options;
    if (options.src !== this.#given) {
      this.#generation++;
      this.#given = options.src;
      this.#src = options.src;
      this.#info = undefined;
      this.#infoKey = undefined;
      this.#loading = undefined;
      this.#override = undefined;
      this.#unavailable = false;
      this.#failed = false;
      this.#error = undefined;
      this.#refreshing = false;
      this.#refreshPromise = undefined;
      this.#resume = undefined;
      this.#waiting = false;
      this.#waitingInfo = undefined;
      this.#gaveUp = false;
      this.#hasLoaded = false;
    }
    const claimsKey = JSON.stringify(effectiveClaims(this.#src, options.viewerClaims) ?? null);
    if (claimsKey !== this.#claimsKey) {
      this.#claimsKey = claimsKey;
      this.#override = undefined;
    }
    this.#wait(options.info ?? this.#info);
    return this.state;
  }

  /** Shows an image that CalmLens can't serve yet, if this is one. */
  #wait(info: ViewerAsset | undefined): void {
    if (!this.#src || this.#waitingInfo || this.#gaveUp || this.#hasLoaded) return;
    if (info?.availability === "age-restricted" || this.#override === "age-restricted") return;
    if (info?.type && info.type !== "image") return;
    const base = baseOf(this.#src);
    const uploaded = uploadedImageOf(info?.id ?? base);
    if (!uploaded && !(info?.moderationPending && info.type === "image")) return;
    this.#waiting = true;
    this.#waitingInfo = toImageInfo(info, base.slice(base.lastIndexOf("/") + 1), uploaded?.hash);
    this.#override = undefined;
    this.#unavailable = false;
    this.#failed = false;
    this.#error = undefined;
  }

  /** The info of an image that waited: its own once there is one, without loading it again. */
  #infoAfterWaiting(waited: ViewerAsset): ViewerAsset {
    const info = this.#options.info ?? this.#info;
    if (this.#waiting || !info || info.moderationPending) return waited;
    if (info.availability !== "available") return info;
    const keyOf = (shown: ViewerAsset) =>
      getAssetViewKey(getAssetView(this.#options, { src: this.#src, info: shown }));
    if (keyOf(info) === keyOf(waited)) return info;
    const { rendered, preview } = waited.content ?? {};
    return { ...info, content: { ...info.content, rendered, preview } };
  }

  /** The current state, without new options. */
  get state(): AssetSessionState {
    // Info fetched for an earlier URL of the same asset (before a refresh) or other claims stays
    // shown until the new one arrives, so the element isn't replaced meanwhile.
    const info = this.#waitingInfo
      ? this.#infoAfterWaiting(this.#waitingInfo)
      : (this.#options.info ?? this.#info);
    return {
      src: this.#src,
      info: info && this.#override ? { ...info, availability: this.#override } : info,
      unavailable: this.#unavailable,
      failed: this.#failed,
      waiting: this.#waiting,
      error: this.#error,
    };
  }

  /** Fetches the display info when it is needed and not yet fetched or loading. Call once mounted. */
  load(): void {
    // An upload can end just after its asset is shown
    this.#stopListening ??= onUploadedImage(() => {
      if (this.#waiting) return;
      this.#wait(this.#options.info ?? this.#info);
      if (this.#waiting) this.#onChange();
    });
    if (this.#waiting) return;
    if (!this.#src || this.#options.info || this.#unavailable || this.#refreshPromise) return;
    const key = this.#key();
    if (this.#infoKey === key || this.#loading === key) return;
    this.#loading = key;
    void this.#readInfo().then(
      (info) => {
        if (this.#loading !== key) return;
        this.#loading = undefined;
        this.#info = info;
        this.#infoKey = key;
        this.#onChange();
      },
      (error) => {
        if (this.#loading !== key) return;
        this.#loading = undefined;
        // The image is already there, so it only lacks its details
        if (this.#waitingInfo) this.#infoKey = key;
        else this.#refused(error);
      },
    );
  }

  /** Call once unmounted; `load` starts again. */
  stop(): void {
    this.#stopListening?.();
    this.#stopListening = undefined;
  }

  /**
   * For a resource that failed to load, such as an image's `error`: retries once beneath a fresh
   * asset URL, or asks the CDN whether the viewer may still see the asset.
   */
  failed(error?: unknown): void {
    if (this.#unavailable || this.#failed) return;
    if (this.#waiting) this.#gaveUp = true;
    this.#waiting = false;
    this.#waitingInfo = undefined;
    if (this.#options.onExpired && !this.#refreshing) {
      // A fresh URL can be the same one (locally signed URLs are stable within a second), which
      // won't load again: then check availability as if there were nothing to refresh.
      const previous = this.#src;
      void this.refresh()
        .then((src) => {
          if (src === previous) this.failed(error);
        })
        .catch(() => {});
      return;
    }
    const generation = this.#generation;
    void this.#readInfo().then(
      (info) => {
        if (generation !== this.#generation) return;
        if (info.availability === "available") {
          this.#failed = true;
          this.#error = toError(error, "Failed to load asset content");
          this.#warnCustomWidths();
        } else if (info.moderationPending && info.type === "image" && !this.#gaveUp) {
          const { info: given } = this.#options;
          this.#hasLoaded = false;
          this.#wait(
            given?.availability === "available" ? { ...given, moderationPending: true } : info,
          );
        } else {
          this.#override = info.availability;
          if (info.availability === "unavailable") {
            this.#error = toError(error, "Asset is not available");
          }
        }
        this.#onChange();
      },
      (readError) => {
        if (generation === this.#generation) this.#refused(readError);
      },
    );
  }

  #warnCustomWidths(): void {
    if (!this.#src || this.#src.includes("/sig_")) return;
    const widths = this.#options.image?.widths;
    if (!widths?.length) return;
    const customWidths = [...new Set(widths)]
      .filter(
        (width) =>
          Number.isSafeInteger(width) && width > 0 && BUILT_IN_WIDTH_LENSES[width] === undefined,
      )
      .sort((a, b) => a - b);
    if (!customWidths.length) return;
    console.warn(
      `CalmLensAsset failed to load custom image widths (${customWidths.join(", ")}) from an unsigned URL: custom widths require a signed transform URL or a named lens (built-in width lenses: ${Object.keys(BUILT_IN_WIDTH_LENSES).join(", ")}).`,
    );
  }

  /** For a resource that loaded: a later failure may refresh the asset URL again. */
  loaded(): void {
    this.#refreshing = false;
    this.#hasLoaded = true;
    if (!this.#waiting) return;
    this.#waiting = false;
    this.#infoKey = undefined;
    this.#onChange();
  }

  /** For a refusal the component read itself: `asset/not-available` shows the unavailable notice. */
  unavailable(error?: unknown): void {
    this.#override = "unavailable";
    this.#error = toError(error, "Asset is not available");
    this.#onChange();
  }

  /**
   * A fresh asset URL from `onExpired`, which every resource then loads beneath. Rejects without
   * `onExpired`, or when it fails, and the component shows the unavailable notice.
   */
  async refresh(): Promise<string> {
    const { onExpired } = this.#options;
    const generation = this.#generation;
    if (!onExpired) {
      const error = new Error("No onExpired to refresh the asset URL");
      this.#unavailable = true;
      this.#error = error;
      this.#onChange();
      throw error;
    }
    if (this.#refreshPromise) return this.#refreshPromise;
    this.#refreshing = true;
    let task: Promise<string> | undefined;
    task = (async () => {
      try {
        const src = await onExpired();
        if (typeof src !== "string" || !src) throw new Error("onExpired returned no asset URL");
        if (this.#refreshPromise === task) this.#refreshPromise = undefined;
        if (generation === this.#generation) {
          this.#loading = undefined;
          this.#src = src;
          this.#onChange();
        }
        return src;
      } catch (error) {
        if (this.#refreshPromise === task) this.#refreshPromise = undefined;
        if (generation === this.#generation) {
          this.#unavailable = true;
          this.#error = toError(error, "Failed to refresh asset URL");
          this.#onChange();
        }
        throw error;
      }
    })();
    this.#refreshPromise = task;
    return task;
  }

  /** For a video or audio element's `error`: where it was, so it resumes beneath a fresh URL. */
  mediaFailed(playback: MediaPlayback, error?: unknown): void {
    this.#resume = playback;
    this.failed(error);
  }

  /** The browser may already have dispatched error on the server-rendered image. */
  adoptFailedImage(image?: HTMLImageElement | null): void {
    if (this.#waiting) return;
    if (!image?.complete || !image.currentSrc || image.naturalWidth || this.#refreshing) return;
    const src = image.currentSrc;
    // A lazy image can still be waiting for its first request. Let the browser
    // confirm a decode failure, and ignore a replaced node or a concurrent retry.
    void image.decode().catch(() => {
      if (image.isConnected && image.currentSrc === src && !this.#refreshing) this.failed();
    });
  }

  /** Server-rendered media may have fired error before hydration, such as for an expired URL. */
  adoptFailedMedia(media?: HTMLMediaElement | null): boolean {
    if (!media?.error || this.#refreshing) return false;
    this.mediaFailed(
      { position: media.currentTime || 0, playing: !media.paused && !media.ended },
      new Error(media.error.message || "Failed to load media"),
    );
    return true;
  }

  /** Server-rendered media may have fired loadedmetadata before hydration. */
  adoptLoadedMedia(media?: HTMLMediaElement | null): boolean {
    if (!media || media.readyState < media.HAVE_METADATA) return false;
    this.mediaLoaded(media);
    return true;
  }

  /** For `loadedmetadata`: the URL works, and a recovered element resumes where it stopped. */
  mediaLoaded(media?: HTMLMediaElement): void {
    this.loaded();
    const resume = this.takeResume();
    if (!media || !resume) return;
    if (resume.position > 0) media.currentTime = resume.position;
    if (resume.playing) void media.play()?.catch(() => {});
  }

  /** Where to resume a recovered player, once. */
  takeResume(): MediaPlayback | undefined {
    const resume = this.#resume;
    this.#resume = undefined;
    return resume;
  }

  #key() {
    return `${this.#src ?? ""}\n${this.#claimsKey ?? ""}`;
  }

  #readInfo() {
    return getAssetInfo(baseOf(this.#src!), {
      viewerClaims: effectiveClaims(this.#src, this.#options.viewerClaims) ?? {},
    });
  }

  /** The info couldn't be read: an expired signed URL is refreshed, anything else is unavailable. */
  #refused(error: unknown) {
    const code = codeOf(error);
    if (code === "signed-url/expired" && this.#options.onExpired && !this.#refreshing) {
      void this.refresh().catch(() => {});
      return;
    }
    if (code === "viewer/age-confirmation-required") {
      this.#override = "age-restricted";
    } else {
      this.#unavailable = true;
      this.#error = toError(error, "Asset is not available");
    }
    this.#onChange();
  }
}
