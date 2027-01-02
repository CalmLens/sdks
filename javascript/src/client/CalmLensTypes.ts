import type * as zod from "zod";
import type {
  AssetMetadata,
  AssetClassificationStatus as KnownAssetClassificationStatus,
  AssetContentRemovalReason as KnownAssetContentRemovalReason,
  AssetContentStatus as KnownAssetContentStatus,
  AssetModerationStatus as KnownAssetModerationStatus,
  AssetType as KnownAssetType,
  AssetVisibility as KnownAssetVisibility,
  Asset as SharedAsset,
  AssetClassification as SharedAssetClassification,
  AssetContent as SharedAssetContent,
  AssetModeration as SharedAssetModeration,
  AssetUpload as SharedAssetUpload,
  ProcessingOptions as SharedProcessingOptions,
} from "../contract/Asset.js";
import type { AssetBatchOperation } from "../contract/AssetBatchOperations.js";
import type { AssetInfo } from "../contract/AssetInfo.js";
import type { AssetModerationDecision as KnownAssetModerationDecision } from "../contract/AssetModerationDecision.js";
import type { AssetBinaryPayloadInput } from "../contract/AssetPayload.js";
import type {
  AssetSearchQuery,
  AssetSearchResult as SharedAssetSearchResult,
} from "../contract/AssetSearch.js";
import type {
  Author,
  AuthorAvatar,
  AuthorExport,
  AuthorProfile,
  AuthorSignal,
  AuthorUpdateBody,
  WidgetAuthor,
  WidgetAuthorExport,
} from "../contract/Author.js";
import type { ASSET_RESOURCE_PATHS } from "../contract/CdnUtils.js";
import type {
  CustomDomain,
  CustomDomainCreateBody,
  CustomDomainStatus,
  CustomDomainUpdateBody,
  GetCustomDomainsResponse,
} from "../contract/CustomDomain.js";
import type {
  DiscussionImportBody,
  DiscussionImportResult,
  DiscussionPost,
  DiscussionThread,
  DiscussionThreadStatus,
  DiscussionThreadVisibility,
  PatchDiscussionPostBody,
  PatchDiscussionThreadBody,
  PostDiscussionThreadInput,
  PostStatus as SharedPostStatus,
} from "../contract/Discussions.js";
import type { TypedEvent as SharedTypedEvent } from "../contract/Event.js";
import type {
  EventFact as SharedEventFact,
  EventFactValues as SharedEventFactValues,
  EventType as SharedEventType,
} from "../contract/EventCatalog.js";
import type { HashList, HashListEntry } from "../contract/HashList.js";
import type { PUBLIC_LENS_SCHEMA } from "../contract/Lens.js";
import type { MergePatch } from "../contract/MergePatch.js";
import type { ModerationContext } from "../contract/ModerationContext.js";
import type { CursorPage } from "../contract/Page.js";
import type {
  GetPoliciesQuery,
  GetPoliciesResponse,
  PatchPolicyBody,
  PostPolicyBody,
  PutPolicyAutomaticUpdatesBody,
  PutProjectPolicyBody,
  ResetPolicyBody,
  Policy as SharedPolicy,
  UpgradePolicyBody,
} from "../contract/Policy.js";
import type { ProcessingFeatures } from "../contract/ProcessingFeatures.js";
import type {
  CreateMetadataFieldBody,
  CreateUploaderBody,
  EnsureMetadataFieldsBody,
  EnsureUploaderInput,
  MetadataFieldsResource,
  PatchProjectSettingsBody,
  ProjectSettingsResource,
  PutProjectSettingsBody,
  PublicProjectSettings as SharedPublicProjectSettings,
  UpdateMetadataFieldBody,
  UpdateUploaderBody,
} from "../contract/ProjectConfiguration.js";
import type {
  AssetReviewRequest,
  AssetTimelineSegment,
  GetAssetChildrenQuery,
  GetAssetsPageQuery,
  GetAssetTimelineQuery,
  GetAuthorSignalsResponse,
  GetAuthorsQuery,
  GetAuthorsResponse,
  GetEventsQuery,
  GetEventsResponse,
  GetFoldersQuery,
  GetFoldersResponse,
  GetHashListEntriesQuery,
  GetHashListEntriesResponse,
  GetHashListsQuery,
  GetHashListsResponse,
  GetLensesQuery,
  GetPostsResponse,
  GetProjectUsageQuery,
  GetProjectUsageResponse,
  GetThreadsResponse,
  GetUploadersQuery,
  GetUploadersResponse,
  ListAssetVersionsQuery,
  PatchAssetBody,
  PatchAuthorProfileBody,
  PatchFolderBody,
  PatchHashListBody,
  PatchLensBody,
  PostAssetBatchOperationResponse,
  PostAssetDecisionBody,
  PostAssetReviewRequestBody,
  PostFolderBody,
  PostHashListBody,
  PostHashListEntryBody,
  PostPostDecisionBody,
} from "../contract/PublicApiSchemas.js";
import type {
  GetSharedPagesResponse,
  SharedPage,
  SharedPageCollection,
  SharedPageCollectionInput,
  SharedPageCreateBody,
  SharedPageSection,
  SharedPageSectionInput,
  SharedPageStatus,
  SharedPageUpdateBody,
} from "../contract/SharedPage.js";
import type {
  GetSimilarAssetsQuery,
  GetSimilarAssetsResponse,
  SimilarAsset as SharedSimilarAsset,
  SimilarAssetsMode,
} from "../contract/SimilarAssets.js";
import type { Uploader } from "../contract/Uploader.js";
import type { ServerTiming } from "./CalmLensServerTiming";

// ---- Models -------------------------------------------------------------------------------

// The enum values listed are the ones this SDK version knows; newer API versions may return
// others, so handle unknown values (for example as "not ready").

/**
 * Where the asset is in the pipeline: `queued` while it waits for its content (a multipart upload
 * still receiving parts) or its turn, `processing`, then `completed` or `failed`. The asset is
 * settled once it is `completed` or `failed`.
 */
export type AssetClassificationStatus = KnownAssetClassificationStatus | (string & {});
/**
 * Why processing failed: `file-too-large`, `duration-limit`, `resolution-limit`,
 * `unsupported-format`, `undecodable-content`, `multiple-tracks`, `type-mismatch`,
 * `free-upload-text-limit`, `media-limit`, `uploads-paused`, `too-many-items`, `website-unavailable` or `processing-error`.
 */
export type AssetClassificationFailureReason =
  NonNullable<SharedAssetClassification["failureReason"]> | (string & {});
/**
 * The moderation decision in force, which also decides delivery: `pending`, then `allowed`,
 * `limited` (delivered like `allowed`, but marked so your app can reduce its reach, such as
 * keeping it out of recommendations, trending and notifications, ranking it lower or collapsing
 * it), `age-restricted` (delivered only with viewerClaims.ageConfirmed=true), `blocked` or `purged`.
 */
export type AssetModerationStatus = KnownAssetModerationStatus | (string & {});
/** A reviewer's decision: `allowed`, `limited`, `age-restricted`, `blocked` or `purged`. */
export type AssetModerationDecision = KnownAssetModerationDecision | (string & {});
/** Whether CalmLens holds the content: `temporary`, `stored` or `removed`. */
export type AssetContentStatus = KnownAssetContentStatus | (string & {});
/** Why the content was removed. */
export type AssetContentRemovalReason = KnownAssetContentRemovalReason | (string & {});
/** The detected kind of content. Newer API versions may add values. */
export type AssetType = KnownAssetType | (string & {});
/** Who can read retained content from the CDN. Newer API versions may add values. */
export type AssetVisibility = KnownAssetVisibility | (string & {});

/** An asset's processing state. */
export type AssetClassification = Omit<
  SharedAssetClassification,
  "status" | "failureReason" | "moderation" | "linkSafety"
> & {
  status: AssetClassificationStatus;
  /** Why processing failed; `null` unless `status` is `failed`. */
  failureReason: AssetClassificationFailureReason | null;
  moderation: AssetModeration;
};
/** An asset's moderation state. */
export type AssetModeration = Omit<
  SharedAssetModeration,
  "decision" | "linkSafety" | "history" | "automated" | "review"
> & {
  decision: AssetModerationDecision | null;
  /** What happened to the asset's moderation, oldest first. */
  history: AssetHistoryEntry[];
  /** Automated moderation's decision; `null` until automated moderation decides. */
  automated: AssetAutomatedModeration | null;
  /** The latest reviewer decision that applied; `null` until one applies. */
  review: AssetReviewDecision | null;
};
type SharedAssetAutomatedModeration = NonNullable<SharedAssetModeration["automated"]>;
/** Automated moderation's decision (`classification.moderation.automated`). */
export type AssetAutomatedModeration = Omit<SharedAssetAutomatedModeration, "source"> & {
  /** What made the automated decision. */
  source: Exclude<SharedAssetAutomatedModeration["source"], "link-safety">;
};
/** A reviewer's decision that applied (`classification.moderation.review`). */
export type AssetReviewDecision = NonNullable<SharedAssetModeration["review"]>;
type SharedAssetHistoryEntry = SharedAssetModeration["history"][number];
/**
 * One entry of an asset's history (`classification.moderation.history`), oldest first: the
 * automated decision (`moderated`), each time it joined the review queue (`review-requested`),
 * each report (`reported`), each reviewer decision (`decided`) and content removals
 * (`content-removed`).
 */
export type AssetHistoryEntry =
  | Exclude<SharedAssetHistoryEntry, { type: "moderated" }>
  | (Omit<Extract<SharedAssetHistoryEntry, { type: "moderated" }>, "source"> & {
      /** What decided it, as `classification.moderation.automated.source`. */
      source: AssetAutomatedModeration["source"];
    });
/** Whether CalmLens holds an asset's content, and what is known about it. */
export type AssetContent = Omit<SharedAssetContent, "status" | "removalReason"> & {
  status: AssetContentStatus;
  removalReason: AssetContentRemovalReason | null;
};

export type AssetUpload = SharedAssetUpload;
export type AssetUploadStatus = SharedAssetUpload["status"];

/** An asset as the API returns it. Fields the API adds later are present at runtime too. */
export type Asset = Omit<
  SharedAsset,
  "type" | "visibility" | "upload" | "classification" | "content"
> & {
  type: AssetType;
  visibility: AssetVisibility;
  upload: AssetUpload;
  classification: AssetClassification;
  content: AssetContent;
};

/** Digests of an asset's uploaded content. */
export type AssetChecksums = NonNullable<SharedAssetContent["checksums"]>;

/** A signed asset URL from `cdn.signAssetUrl`, and when it expires. */
export interface SignedAssetUrl {
  /**
   * The signed URL of the resource it was signed for (`rendered` unless one was given), with any
   * lens, transform and viewer claims. It stops working at `expiresAt`.
   */
  url: string;
  /** When the URL stops working, in milliseconds since the Unix epoch. */
  expiresAt: number;
}

/** One page of assets. */
export type AssetPage = CursorPage<Asset>;
/** What `assets.delete` returns: the asset in the trash, or `null` once it is deleted for good. */
export interface DeleteAssetResult {
  asset: Asset | null;
}
/** One page of an asset's extracted children. */
export type AssetChildrenPage = CursorPage<Asset>;
/** One page of an asset's versions, newest first. */
export type AssetVersionsPage = CursorPage<Asset>;
/** One stretch of an audio or video asset's findings: its source, times and scores. */
export type { AssetTimelineSegment };
/** One page of an audio or video asset's findings timeline, in time order. */
export type AssetTimelinePage = CursorPage<AssetTimelineSegment>;

export type AssetSearchResult = Omit<SharedAssetSearchResult, "asset"> & { asset: Asset };
export interface AssetSearchResponse {
  query: string;
  items: AssetSearchResult[];
  semanticStatus: "disabled" | "ready" | "indexing" | "unavailable" | (string & {});
  nextCursor: string | null;
  hasMore: boolean;
}
export type { AssetSearchQuery };
/** `assets.search` options: `query` is required; `limit` defaults to 10 and `mode` to `hybrid`. */
export type SearchAssetsOptions = Partial<AssetSearchQuery> & { query: string };

// <generated: image-transform-options>
// Generated by packages/sdk-contract/generate.ts from IMAGE_TRANSFORM_OPTIONS_SCHEMA; do not edit.
/** Image transform options, applied in one pass. */
export interface ImageTransformOptions {
  /** The output format. `auto`, or leaving it out, serves the best format the browser accepts. */
  format?: "auto" | "jpg" | "png" | "webp" | "avif" | "gif" | "pdf" | "mp4" | "mp3" | "m4a";
  /** Start time in seconds on audio or video, or a video's frame position, 0 or more. */
  time?: number;
  /** Length of a clip in seconds, 0.1 to 1800 for an MP4 of a video and 0.1 to 30 for audio, animated GIF and animated WebP. */
  duration?: number;
  /** Whether a video clip keeps its soundtrack (`false` mutes it). */
  audio?: boolean;
  /** Frames per second for a video clip or animated GIF, 1 to 60. */
  fps?: number;
  /** Playback speed multiplier for audio, a video clip or animated GIF, 0.25 to 4. */
  speed?: number;
  /** Seconds to fade in video and audio from black or silence, 0 to 10. */
  fadeIn?: number;
  /** Seconds to fade out video and audio to black or silence, 0 to 10. */
  fadeOut?: number;
  /** Volume multiplier for audio or a video's soundtrack, 0 to 5: 0.5 halves it and 1 leaves it unchanged. */
  volume?: number;
  /** Brings audio or a video's soundtrack to a consistent loudness of -16 LUFS, before `volume` applies. */
  normalizeAudio?: boolean;
  /** Bitrate of audio or a video's soundtrack in kilobits a second, 32 to 320: 128 if unset. */
  audioBitrate?: number;
  /** Plays an audio or video clip or animated GIF backwards, or forwards then backwards. Takes up to 10 seconds: 5 if `duration` is unset. */
  playback?: "reverse" | "boomerang";
  /** Draws a video's captions, made from its speech, onto the picture of an MP4 or animated WebP. */
  captions?: boolean;
  /** Generates a contact-sheet thumbnail sprite PNG of a video preview: `true` for a 5x5 grid or an object setting grid layout and tile width. */
  sprite?:
    | boolean
    | {
        /** Number of thumbnail columns in the sprite grid, 1 to 20. */
        columns?: number;
        /** Number of thumbnail rows in the sprite grid, 1 to 20. */
        rows?: number;
        /** Width of each thumbnail tile in pixels, 32 to 640. */
        width?: number;
        /** Seconds between sprite thumbnails, 0.5 to 300. */
        interval?: number;
      };
  /** Draws one page of a PDF or rendered document (1-based) as an image. */
  page?: number;
  /** Selects PDF pages to extract into a PDF, in the order given, such as `1-3,5` (1-based, up to 200 pages). `last` is the last page, `5-` runs from page 5 to the last, and `last-1` reverses the document. */
  pages?: string;
  /** Width in pixels, 1 to 10,000 after `dpr`, or `auto` to choose a width from browser hints. */
  width?: number | "auto";
  /** The height in pixels, 1 to 10,000 after `dpr`. */
  height?: number;
  /** Width to height, such as `16:9` or `1.5`. Sets the side you leave out; with neither side, keeps the largest crop of that shape, up to 16 megapixels. Without a `fit`, crops without enlarging. */
  aspectRatio?: string;
  /** The pixel density, 1 to 3: multiplies the width, height and border width. */
  dpr?: number;
  /** `false` serves the first frame of an animated GIF or WebP. */
  anim?: boolean;
  /** The background colour, such as `#ffffff`, for padding and transparency. */
  background?: string;
  /** What fills the space `fit=pad` adds, instead of `background`. */
  padFill?: "blur" | "auto";
  /** The blur radius. */
  blur?: number;
  /** Detects faces and blurs each with this radius, 1 to 250. */
  blurFaces?: number;
  /** Detects faces and pixelates each into blocks of this many pixels, 1 to 200. */
  pixelateFaces?: number;
  /** Blurs regions found when the image was processed, before any other option applies. Text needs OCR and faces need face detection. Missing results are rejected. Detection can miss regions. */
  redact?: {
    /** Blurs every text line OCR found. */
    text?: boolean;
    /** Blurs the email addresses, phone numbers, card numbers, IBANs and social security numbers OCR found. */
    personalInformation?: boolean;
    /** Preview. Blurs every face that face detection found when the image was uploaded. */
    faces?: boolean;
  };
  /** A border drawn around the image. */
  border?: {
    /** The border colour. */
    color?: string;
    /** The border width in pixels. */
    width?: number;
  };
  /** The brightness factor. */
  brightness?: number;
  /** The contrast factor. */
  contrast?: number;
  /** The quality: 1 to 100, or a level. Lossy output defaults to `auto`, which is `high`. */
  quality?: number | "auto" | "low" | "medium" | "high" | "slow-connection";
  /** How the image fits the `width` and `height`. */
  fit?:
    | "scale-down"
    | "contain"
    | "pad"
    | "squeeze"
    | "cover"
    | "crop"
    | "aspect-crop"
    | "scale-up";
  /** With face gravity, crop from loosely (0) to tightly (1) around faces. */
  zoom?: number;
  /** How to enlarge an image when the fit allows it. */
  upscale?: "interpolate" | "generate";
  /** Prefer faster encoding when negotiating the output format. */
  compression?: "fast";
  /** Flips the image horizontally (`h`), vertically (`v`) or both (`hv`). */
  flip?: "h" | "v" | "hv";
  /** The gamma. */
  gamma?: number;
  /** Hue rotation in degrees, -180 to 180. */
  hue?: number;
  /** Selective saturation adjustment on less-saturated colours, -100 to 100. */
  vibrance?: number;
  /** Darkens the edges radially, 0 to 100. */
  vignette?: number;
  /** Pixelates the image into square blocks of this many pixels, 1 to 200. */
  pixelate?: number;
  /** Automatic tone or colour correction. */
  autoTone?: "improve" | "color" | "contrast" | "brightness";
  /** Arbitrary clockwise rotation in degrees, -360 to 360, expanding the canvas to fit. */
  angle?: number;
  /** Corner radius in pixels, 1 to 10,000 after `dpr`, or `max` for a circular or pill mask. */
  radius?: number | "max";
  /** Converts the image to grayscale. */
  grayscale?: boolean;
  /** Applies a warm sepia tone. */
  sepia?: boolean;
  /** Inverts image colours. */
  invert?: boolean;
  /** Tints the image towards this hex colour. */
  tint?: string;
  /** Maps luminance from `dark` (shadows) to `light` (highlights). */
  duotone?: {
    /** Shadow colour. */
    dark: string;
    /** Highlight colour. */
    light: string;
  };
  /** Blends the image towards a colour. */
  colorize?: {
    /** Target colour. */
    color: string;
    /** Blend strength percentage, 0 to 100: 50 if unset. */
    strength?: number;
  };
  /** Draws an outline around opaque areas of the image. */
  outline?: {
    /** Outline width in pixels, 1 to 100, before `dpr`: 5 if unset. */
    width?: number;
    /** Outline colour: `#000000` if unset. */
    color?: string;
  };
  /** Replaces pixels matching one colour with another. */
  replaceColor?: {
    /** Source colour to replace. */
    from: string;
    /** Replacement colour. */
    to: string;
    /** Colour match tolerance percentage, 0 to 100: 20 if unset. */
    tolerance?: number;
  };
  /** Makes pixels matching a colour transparent. */
  makeTransparent?: {
    /** Colour to make transparent; top-left pixel colour if unset. */
    color?: string;
    /** Colour match tolerance percentage, 0 to 100: 10 if unset. */
    tolerance?: number;
  };
  /** Fades one edge of the image smoothly to transparent. */
  gradientFade?: {
    /** Fade span percentage, 0 to 100: 50 if unset. */
    strength?: number;
    /** Edge to fade: `bottom` if unset. */
    direction?: "top" | "bottom" | "left" | "right";
  };
  /** Draws a drop shadow behind the image. */
  shadow?: {
    /** Shadow blur radius in pixels, 0 to 200, before `dpr`. */
    blur?: number;
    /** Horizontal shadow offset in pixels, before `dpr`. */
    x?: number;
    /** Vertical shadow offset in pixels, before `dpr`. */
    y?: number;
    /** Shadow colour: `#00000080` if unset. */
    color?: string;
  };
  /** `foreground` removes the background. */
  segment?: "foreground";
  /** Where to keep when cropping: a side, `face`, `auto`, or a point. */
  gravity?:
    | "face"
    | "left"
    | "right"
    | "top"
    | "bottom"
    | "center"
    | "auto"
    | "entropy"
    | {
        /** How `x` and `y` place the point. */
        mode: "remainder" | "box-center";
        /** The horizontal position, 0 to 1. */
        x?: number;
        /** The vertical position, 0 to 1. */
        y?: number;
        /** How much closer to crop on the point, 1 to 10: 2 keeps half the width and height. Applies when `fit` crops to a size. */
        zoom?: number;
      };
  /** The clockwise rotation in degrees. With `pages` or `format: pdf`, turns the PDF's pages. */
  rotate?: 0 | 90 | 180 | 270;
  /** The saturation factor. */
  saturation?: number;
  /** The sharpen amount. */
  sharpen?: number;
  /** Trims the edges: `border` trims a detected border, or give edges and sizes. */
  trim?:
    | "border"
    | {
        /** Pixels to trim from the top. */
        top?: number;
        /** Pixels to trim from the bottom. */
        bottom?: number;
        /** Pixels to trim from the left. */
        left?: number;
        /** Pixels to trim from the right. */
        right?: number;
        /** The width to keep. */
        width?: number;
        /** The height to keep. */
        height?: number;
        /** Trims a uniform border: `true`, or how to detect it. */
        border?:
          | boolean
          | {
              /** The border colour to trim. */
              color?: string;
              /** How far colours may differ. */
              tolerance?: number;
              /** Pixels of border to keep. */
              keep?: number;
            };
      };
  /** Layers drawn over the image after every other option, in order, each over the last: images of the same project, such as a watermark, and text. At most 5. */
  overlays?: Array<{
    /** The ID of an image asset of the same project to draw, such as a logo, or `ext:` and its external ID. It must be public and allowed by moderation. Give `asset` or `text`. */
    asset?: string;
    /** Text to draw, up to 100 characters and 10 lines (`\n`): European Latin letters, digits, spaces and common punctuation and symbols. */
    text?: string;
    /** The text's font: `sans` if unset. */
    font?: "sans" | "serif" | "mono";
    /** Draws the text in bold. */
    bold?: boolean;
    /** Alignment for multi-line text overlays: `left` if unset. */
    align?: "left" | "center" | "right";
    /** The text's size in pixels, 4 to 400, before `dpr`: 32 if unset. */
    size?: number;
    /** The most of the image's width the text takes, 0.05 to 1. Longer lines wrap between words, and the text shrinks if one word is too wide. */
    maxWidth?: number;
    /** The text colour: white if unset. */
    color?: string;
    /** Outline colour around overlay text. */
    strokeColor?: string;
    /** Outline width in pixels around overlay text, before `dpr`. */
    strokeWidth?: number;
    /** Draws a box of this colour behind the text. */
    background?: string;
    /** Corner radius in pixels for an image layer or text background box, before `dpr`, or `max` for a circular or pill mask. */
    radius?: number | "max";
    /** Clockwise rotation angle in degrees around the layer's centre. */
    rotate?: number;
    /** Where the layer is placed: `center` if unset. */
    gravity?:
      | "center"
      | "top"
      | "bottom"
      | "left"
      | "right"
      | "top-left"
      | "top-right"
      | "bottom-left"
      | "bottom-right";
    /** Pixels to move the layer from its edge towards the middle, before `dpr`; from the centre, to the right. */
    x?: number;
    /** Pixels to move the layer from its edge towards the middle, before `dpr`; from the centre, down. */
    y?: number;
    /** An image layer's width as a fraction of the image's width, 0.01 to 1: 0.25 if unset. */
    scale?: number;
    /** An image layer's width in pixels, before `dpr`, up to the image's own width. Replaces `scale`. */
    width?: number;
    /** The layer's opacity, 0 to 1: 1 if unset. */
    opacity?: number;
    /** Blend mode for compositing the layer: `normal` if unset. */
    blend?: "normal" | "multiply" | "screen" | "overlay" | "darken" | "lighten";
    /** Seconds into a delivered video or animated GIF at which the layer appears, after `time` and `speed` apply: 0 if unset. Videos only. */
    start?: number;
    /** Seconds into a delivered video or animated GIF at which the layer disappears, more than `start`: when the video ends if unset. Videos only. */
    end?: number;
    /** Repeats the layer across the whole image, from its position. */
    tile?: boolean;
    /** Pixels of space between repeated tiles, before `dpr`: 0 if unset. Applies when `tile` is `true`. */
    gap?: number;
  }>;
}
// </generated: image-transform-options>

/**
 * A CDN transform, applied in one pass: comma-separated options such as `width=1024,fit=cover`,
 * or structured options such as `{ width: 1024, fit: "cover" }`. With a lens, its options replace
 * the lens's.
 */
export type CdnTransform = string | ImageTransformOptions;

/** A named CDN transformation; the CDN serves files made with its current definition. */
export type Lens = Omit<zod.infer<typeof PUBLIC_LENS_SCHEMA>, "transform"> & {
  transform?: ImageTransformOptions | null;
};

// ---- Client options -----------------------------------------------------------------------

/** How a client's requests are sent: its defaults for every call. */
export interface ClientRequestDefaults {
  /** Cancels every request the client makes. */
  signal?: AbortSignal;
  /**
   * Deadline in milliseconds for each API request attempt, including reading the response
   * body. For `cdn.serve` it ends when response headers arrive, so long downloads are not cut
   * off. Defaults to 120000.
   */
  timeoutMs?: number;
  /**
   * Deadline in milliseconds for each binary upload attempt (file content and multipart
   * parts). Defaults to none, so large files are never cut off; text content uses `timeoutMs`.
   */
  uploadTimeoutMs?: number;
  /**
   * How many times to retry a request that failed before a response arrived or returned 429,
   * 500, 502, 503, 504 or `idempotency/request-in-progress`. Only reads and writes carrying an
   * `Idempotency-Key` (uploads always do) are retried, with jittered backoff that honours
   * `Retry-After`. Streamed bodies are never retried. Defaults to 2; 0 disables retries.
   */
  maxRetries?: number;
}

/**
 * Options for one call, the optional last argument of every method that sends a request. They
 * override the client's for that call only, and apply to every request it sends: each page a
 * list's iteration fetches, each check `waitForDecision` makes, each part of an upload.
 */
export interface RequestOptions {
  /** Cancels this call, as well as the client's `signal`. */
  signal?: AbortSignal;
  /** Deadline in milliseconds for each attempt of this call's requests. */
  timeoutMs?: number;
  /**
   * Deadline in milliseconds for the whole call: every attempt, the waits between retries
   * (`Retry-After` included) and `assets.waitForDecision`'s polling. When it passes, the call
   * rejects with `sdk/timeout` and makes no further attempt; a retry whose wait would reach it
   * isn't made, and the last attempt's error is thrown. A list call's deadline covers each page.
   */
  deadlineMs?: number;
  /** How many times to retry this call's requests; 0 turns retries off. */
  maxRetries?: number;
  /**
   * Sent as `Idempotency-Key`, which makes any write (POST, PUT, PATCH or DELETE) safe to retry:
   * CalmLens runs it once and replays its response. Uploads generate one when you pass none.
   */
  idempotencyKey?: string;
  /** Extra headers. The SDK's own (`X-Api-Key`, `User-Agent`, `X-CalmLens-Client`, `Idempotency-Key`) win. */
  headers?: Record<string, string>;
  /**
   * Query parameters to add, sent as they are without the SDK's option check, for API fields
   * this SDK version doesn't know yet.
   */
  extraQuery?: Record<string, unknown>;
  /**
   * Fields to add to a JSON body (or an upload's options), sent without the SDK's option check,
   * for API fields this SDK version doesn't know yet.
   */
  extraBody?: Record<string, unknown>;
}

/** The app a client is part of, which the SDK appends to its user agent as `name/version (url)`. */
export interface AppInfo {
  name: string;
  version?: string;
  url?: string;
}

/**
 * One attempt of a request, as the `onAttempt` hook receives it. It never holds the API key, an
 * upload token, the query (which can hold viewer claims) or a body.
 */
export interface RequestAttempt {
  /** The client method that sent it, such as `assets.retrieve`; `null` for `client.request`. */
  operation: string | null;
  method: string;
  /** The URL path, without the query. */
  path: string;
  /** 1 for the first attempt, 2 for the first retry, and so on. */
  attempt: number;
  /** How long the client waits before retrying, or `null` when this attempt is the last. */
  delayMs: number | null;
  /** The HTTP status, or `null` when no response arrived. */
  status: number | null;
  /** The `X-Request-Id` header, or `null`. */
  requestId: string | null;
  /** How long the attempt took, in milliseconds. */
  durationMs: number;
  /**
   * The time CalmLens spent on the request, from its `Server-Timing` header, or `null` when no
   * response arrived or it had no timing.
   */
  serverTiming: ServerTiming | null;
  /**
   * `durationMs` minus the server's `totalMs`: time spent outside CalmLens, such as the network,
   * TLS, sending the body and your own machine. `null` when `serverTiming` is.
   */
  clientOverheadMs: number | null;
  /** The error's code when the attempt failed, such as `sdk/timeout` or `asset/not-found`. */
  errorCode: string | null;
}

/** Where a client sends requests and how. */
export interface ConnectionOptions extends ClientRequestDefaults {
  /**
   * Defaults to `https://api.calmlens.com/v1`. The server client reads `CALMLENS_BASE_URL` from
   * the environment when you leave it out.
   */
  baseUrl?: string;
  /** The `fetch` used for every request. Defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /** Overrides `fetch` for content uploads and multipart parts. */
  uploadFetch?: typeof fetch;
  /** Largest JSON response body the client reads, in bytes. Defaults to 32 MiB. */
  maxResponseBytes?: number;
  /**
   * Content larger than this many bytes, whose size the client knows and can read again (bytes,
   * base64, Blobs and Files), is uploaded in parts of this size: each part is retried on its own,
   * and calling again with the same `idempotencyKey` resumes the upload. From 5 MiB to 64 MiB;
   * defaults to 8 MiB.
   */
  partSizeBytes?: number;
  /** Your app, appended to the user agent as `name/version (url)`. Server runtimes only. */
  appInfo?: AppInfo;
  /**
   * `info` logs retries and failed requests, `debug` every attempt. The server client reads
   * `CALMLENS_LOG` from the environment when you leave it out; otherwise it is `off`.
   */
  logLevel?: "off" | "info" | "debug";
  /** Where the client logs. Defaults to `console`. */
  logger?: { debug(message: string): void; info(message: string): void };
  /**
   * Called after every request attempt, with its operation, path, status, request ID, duration
   * and the delay before a retry. Errors it throws are ignored.
   */
  onAttempt?: (attempt: RequestAttempt) => void;
}

/** Options for `CalmLensServerClient`, which runs on your server with a project API key. */
export interface CalmLensServerClientOptions extends ConnectionOptions {
  /** A project API key. Keep it on your server. Defaults to `CALMLENS_API_KEY`. */
  apiKey?: string;
  /** Defaults to `CALMLENS_PROJECT_ID`. */
  projectId?: string;
  /** Defaults to `https://cdn.calmlens.com/v1`. */
  cdnBaseUrl?: string;
  /** Overrides `fetch` for `cdn.serve`. */
  cdnFetch?: typeof fetch;
  /**
   * The client refuses to run in a web page or app, where anyone could read the API key. Set
   * this only for trusted environments such as an internal tool behind authentication.
   */
  dangerouslyAllowBrowser?: boolean;
}

/**
 * Options for `CalmLensAppClient`, which runs in browsers and apps and uploads through an
 * uploader, without an API key.
 */
export interface CalmLensAppClientOptions extends ConnectionOptions {
  /** The uploader to upload through, from the portal. */
  uploaderId: string;
  /**
   * A client token from your server (`clientTokens.sign`), required for private reads or
   * token-protected uploaders. Pass a function to fetch a new token for each request/upload.
   */
  token?: string | (() => string | Promise<string>);
  /** Returns a fresh client token (alias for function `token`). */
  getToken?: () => string | Promise<string>;
  /** API keys belong on your server, in `CalmLensServerClient`. */
  apiKey?: never;
  /** The project whose theme, human check, and public asset URLs this client uses. */
  projectId?: string;
  /** Defaults to `https://cdn.calmlens.com/v1`. */
  cdnBaseUrl?: string;
  /**
   * Runs the human check when the site asks visitors for one (`human-check/required`,
   * whose details say the check's `mode`, `action`, and `projectId`) and resolves with its token.
   * `<calmlens-uploader>` passes one that shows CalmLens's check. The client exchanges the token
   * for a pass that covers its uploads for the next few minutes, and retries. Without it, those
   * uploads throw `human-check/required`.
   */
  humanCheck?: (required: {
    mode: "invisible" | "always";
    action: string;
    projectId?: string;
  }) => Promise<string>;
  /**
   * Persists multipart upload session IDs across page reloads (`localStorage` by default in
   * browsers). Defaults to `true`; pass `false` to disable or an object with a custom `storage`.
   */
  resumable?:
    | boolean
    | {
        storage?: {
          getItem(key: string): string | null;
          setItem(key: string, value: string): void;
          removeItem(key: string): void;
        };
        keyPrefix?: string;
        ttlMs?: number;
      };
}

export interface SignClientTokenReadOptions {
  /** Limit reading to this folder and its subfolders. */
  folderId?: string;
  /** Limit reading to these MIME types or patterns (e.g. `image/*,video/mp4`). */
  accept?: string;
  /**
   * Also list files that are still being checked or unavailable, with their `status` but without a
   * preview, for someone who manages the files.
   */
  includeUnavailable?: boolean;
}

export interface SignClientTokenUploadOptions {
  /** The uploader the token uploads through. */
  uploaderId: string;
  /** Make the token single-use (defaults to `true`). Set `false` for reusable client upload tokens. */
  singleUse?: boolean;
  /** Your ID for the upload, such as the draft post it belongs to. The asset gets it. */
  externalId?: string;
  /**
   * An open bundle the upload joins as one of its sub-assets. Create the bundle on your server with
   * `assets.create({ type: "bundle", name })`, sign a token for each sub-asset, and complete the
   * bundle with `assets.completeBundle` once the browser has uploaded them.
   */
  parentId?: string;
  /** The asset's name, whatever name the upload gives. */
  name?: string;
  /** The asset's visibility, instead of the uploader's. */
  visibility?: "public" | "private";
  /** Processing options that override the uploader's. */
  processingOptions?: SharedProcessingOptions;
  /** The largest file the token uploads; the uploader's own limit applies too. */
  maxSizeInBytes?: number;
  /**
   * The file types the token uploads, such as `image` or `image/jpeg`, 1 to 20 of them; the
   * uploader's own list applies too.
   */
  allowedContentTypes?: string[];
  /**
   * The asset's metadata by field ID: up to 100 fields and 8,192 bytes as JSON. Whoever holds the
   * token can read it.
   */
  metadata?: Record<string, unknown>;
  /** The asset's tags, at most 100 of 1 to 256 characters. */
  tags?: string[];
  /** The moderation policy for the upload, instead of the uploader's and the project's. */
  policyId?: string;
}

export interface SignClientTokenAuthorOptions {
  /** Your user's ID: the same ID signs in as the same author (`authorId`). */
  id: string;
  /** Display name readers see (required when signing in to CalmLens Comments or Reviews). */
  name?: string;
  /** Avatar image URL imported once per URL after sign-in. */
  avatarUrl?: string;
  /** An email address for reply notifications. */
  email?: string;
  /** Marks the author as verified on all threads (`true`) or specific thread keys (max 50). */
  verified?: boolean | string[];
  /**
   * Whether your server has confirmed that this user is an adult. In private threads, a confirmed
   * adult's age-restricted message reaches the other members covered instead of being removed, and
   * only confirmed adults can open it. It lasts as long as the session the token signs in.
   */
  ageConfirmed?: boolean;
}

export interface SignClientTokenThreadOptions {
  /** The thread's key. */
  key: string;
  /** The thread's namespace, `default` when left out. */
  namespace?: string;
  /** The page's origin: its scheme, host and optional port, such as `https://example.com`. */
  origin: string;
}

export interface SignClientTokenOptions {
  /** Grant read/browse access on `/folders`, `/assets`, and `/assets/search`. */
  read?: boolean | SignClientTokenReadOptions;
  /** Grant upload access through one configured uploader. */
  upload?: SignClientTokenUploadOptions;
  /** Allow renaming the files `read` lists and changing their alt text. The API key needs `assets:update`. */
  update?: boolean;
  /** Allow deleting the files `read` lists. The API key needs `assets:delete`. */
  delete?: boolean;
  /** Attach your signed-in user's identity for Discussions SSO and upload `authorId` attribution. */
  author?: SignClientTokenAuthorOptions;
  /**
   * Makes the token a page pass: it opens this discussion thread, and no other, to a page whose
   * origin isn't one of the project's. The API key needs `discussions:write`. Pass the token to the
   * comments widget as `pagePass`.
   */
  thread?: SignClientTokenThreadOptions;
  /** How long the token lasts, in seconds (1 to 3600). Defaults to 600 (10 minutes). */
  expiresIn?: number;
  /**
   * Lets uploads with the token, and posts by the author it signs in, skip the project's human
   * check. For automated tests only: never set it on tokens for real visitors.
   */
  skipHumanCheck?: boolean;
}

export interface SignedClientToken {
  /** Pass this `clct_…` token to `<CalmLensMediaPicker>`, `<CalmLensUploader>`, `<CalmLensComments>`, or `CalmLensAppClient`. */
  token: string;
  /** When the token stops being accepted, in milliseconds since the Unix epoch. */
  expiresAt: number;
}

/** What an upload through an uploader can set: everything else comes from the uploader or token. */
export type UploaderSubmitAssetOptions = IdempotencyOptions & {
  /** Required, except with a `File`, whose name it defaults to. */
  name?: string;
} & (
    | { content: AssetContentInput }
    | {
        part: CreateMultipartUploadPartOptions;
        /** The size of the whole file, when known. */
        totalSizeInBytes?: number;
      }
  );

/**
 * An upload made through an uploader, as the uploader sees it: the same nesting as `Asset`,
 * holding only its upload and processing state.
 */
export interface UploadedAsset {
  id: string;
  name: string;
  uploaderId: string | null;
  createdAt: number;
  upload: Pick<AssetUpload, "status" | "partsReceived"> & {
    /** When an unfinished multipart upload stops taking parts, in milliseconds since the Unix epoch. */
    expiresAt?: number | null;
  };
  classification: {
    /** `queued`, `processing`, then `completed` or `failed`. */
    status: AssetClassificationStatus;
    /** Why processing failed; `null` unless `status` is `failed`. */
    failureReason: AssetClassificationFailureReason | null;
    /** The moderation decision, present only when the uploader reveals decisions to uploaders. */
    moderation?: { decision: AssetModerationDecision | null };
    /**
     * How the photo compares with the uploader's face rule (`faceDetection.require`). Present only
     * when the uploader has one and reveals decisions. A photo that doesn't meet it isn't delivered.
     */
    faceDetection?: {
      requirement?: "met" | "not-met";
      /** Why it doesn't meet the rule. */
      unmetReason?: "too-few" | "too-many" | "not-evaluated";
    } | null;
  };
}

// ---- Operation options --------------------------------------------------------------------

export interface IdempotencyOptions {
  /**
   * Sent as the `Idempotency-Key` header, so a retried request returns the original response
   * instead of creating a second asset. The SDK generates one per call when omitted and reuses
   * it for its own retries; pass your own to retry safely across processes.
   */
  idempotencyKey?: string;
}

/**
 * What a resource URL beneath an asset URL serves: the `original` file exactly as uploaded (with a
 * signed URL, only one signed for `original`); the `rendered` file for display (an image in the
 * best format the client accepts, a PDF, or browser-safe video or audio); the `preview` still; the
 * blurred `placeholder` PNG (a public asset's whatever its decision, a private asset's with a
 * signed URL or download permission, and `asset/not-available` until the preview is made, shortly
 * after upload); the `hls` stream of audio or video (its master playlist); the `embed` page, which
 * shows the asset in an iframe; or the `info` JSON that `getAssetInfo` reads. Lenses and transforms
 * apply to `preview`, and to `rendered` when it is an image; the other resources take none.
 */
export type CdnResource = keyof typeof ASSET_RESOURCE_PATHS;

/**
 * `processingOptions.features.streaming`: whether to prepare an adaptive (HLS) stream of audio or
 * video once it is decided and made browser-safe. Left out, the project's streaming setting
 * decides.
 */
export type StreamingFeatureOptions = NonNullable<ProcessingFeatures["streaming"]>;

export interface ViewerClaims {
  /** Defaults to the country of the connection reaching CalmLens. Forward the viewer country through proxies. */
  region?: string;
  /**
   * Your platform's confirmation that the viewer passed its age check. Defaults to false,
   * including authenticated requests. Your platform confirms the viewer's age; viewer claims are
   * assertions from your app, and CalmLens doesn't verify them.
   */
  ageConfirmed?: boolean;
}

/**
 * Whether the viewer an asset URL's claims describe can see the asset now, from its `/info`:
 * `available`, `age-restricted` until the viewer's age is confirmed, or `unavailable` (held,
 * blocked in the viewer's region, not yet moderated or removed).
 */
export type AssetAvailability = AssetInfo["availability"];

/** An asset, by its ID or by the external ID it was uploaded with: exactly one of them. */
export type CdnAssetReference =
  { assetId: string; externalId?: undefined } | { externalId: string; assetId?: undefined };

/** A resource beneath an asset URL, with its selector and viewer claims. */
export interface CdnAssetLocation {
  /**
   * The resource. Defaults to `rendered`. A name this SDK doesn't list is sent as it is, as one
   * path segment.
   */
  resource?: CdnResource | (string & {});
  /** A named lens, such as `thumbnail`. Needs a resource that takes one. */
  lens?: string;
  /** Transform options, applied after the lens. Needs a resource that takes them. */
  transform?: CdnTransform;
  /**
   * The viewer's region and age confirmation, which your app asserts, sent as
   * the URL's query, and left out when they are the defaults (no region, age not confirmed).
   */
  viewerClaims?: ViewerClaims;
}

export type CdnAssetUrlOptions = CdnAssetReference &
  CdnAssetLocation & {
    /** Defaults to the client's project. */
    projectId?: string;
  };

export type CdnServeOptions = CdnAssetUrlOptions & {
  init?: RequestInit;
};

/**
 * `resource` is the resource the URL is signed for (`rendered` unless one is given), and it ends in
 * it. Only a URL signed for `original` serves the exact uploaded file; any other serves every other
 * resource beneath its grant.
 */
export type SignAssetUrlOptions = CdnAssetUrlOptions & {
  /** How long the URL works, in seconds, from 1 to 86400 (24 hours). Defaults to 900. */
  expiresIn?: number;
};

/** Options for `getAssetInfo`. */
export interface GetAssetInfoOptions {
  /** Viewer claims to read the info for, in place of any the URL carries. */
  viewerClaims?: ViewerClaims;
  /** Overrides `fetch`. */
  fetch?: typeof fetch;
  signal?: AbortSignal;
}

export type EnsureLensOptions = Pick<
  Lens,
  "identifier" | "name" | "description" | "type" | "transform"
> & {
  /** Whether the CDN serves the lens. Defaults to true. */
  active?: boolean;
  /**
   * Whether to render each image through the lens as soon as it is uploaded and allowed. At most
   * five lenses per project do this, the oldest first. Left out, it stays as it is: off for a new lens.
   */
  renderOnUpload?: boolean;
};

export interface EnsureLensesOptions {
  lenses: EnsureLensOptions[];
}

/** `lenses.list` options: a page of the project's lenses, newest first unless `sort` says otherwise. */
export type ListLensesOptions = Partial<GetLensesQuery>;
export type LensPage = CursorPage<Lens>;
/** A new lens: its identifier must be new to the project. */
export type CreateLensOptions = EnsureLensOptions;
export interface LensIdOptions {
  lensId: string;
}
export type UpdateLensOptions = PatchLensBody & LensIdOptions;

/**
 * `assets.list` options. `sort` is a comma-separated list of `createdAt` and `id`, descending when
 * prefixed with `-` (the default is `-createdAt`); `filter` is an RSQL filter, such as
 * `folderId==fldr_…`.
 */
export type ListAssetsOptions = Omit<Partial<GetAssetsPageQuery>, "folderId"> & {
  /** Only assets in this folder (or pass `null` for assets at the project root). */
  folderId?: string | null;
};

/** An event type this SDK version knows. Newer API versions may send others. */
export type EventType = Exclude<SharedEventType, "asset.link-flagged">;
/** An event, typed by its `type`. */
export type TypedEvent = Exclude<SharedTypedEvent, { type: "asset.link-flagged" }>;
/** The values of an event type's facts, by key. */
export type EventFactValues<TType extends EventType = EventType> = SharedEventFactValues<TType>;
/** One of an event type's facts. */
export type EventFact<TType extends EventType = EventType> = SharedEventFact<TType>;
/** An event type's facts. */
export type EventFacts<TType extends EventType = EventType> = EventFact<TType>[];
/** A page of the events feed; `excludedTypes` are the types the key can't receive. */
export type EventsPage = Omit<GetEventsResponse, "items" | "excludedTypes"> & {
  items: TypedEvent[];
  excludedTypes: EventType[];
};

export type ListEventsOptions = Omit<GetEventsQuery, "types"> & {
  /** Only events of these types. */
  types?: EventType[];
};

/** Uploaders may only read their own upload by ID. */
export interface RetrieveUploadedAssetOptions {
  assetId: string;
}

export interface RetrieveAssetOptions {
  assetId: string;
  /**
   * `decision` holds the response until the asset's classification completes or fails, up to
   * `waitTimeoutMs`, instead of answering at once. If no decision is made in time, it returns the
   * asset as it then is, still pending. `assets.waitForDecision` repeats such requests.
   */
  waitFor?: "decision";
  /** Server hold in milliseconds. Use whole seconds from 1000 to 30000. Defaults to 30000. */
  waitTimeoutMs?: number;
  /**
   * `true` also returns the asset while it is in the project's trash, with its `trashedAt`. Needs
   * the `assets:trash` permission. Otherwise a trashed asset is `asset/not-found`, as if deleted.
   */
  includeTrashed?: boolean;
}

export interface RetrieveAssetByExternalIdOptions {
  /** The `externalId` the asset was uploaded or updated with. */
  externalId: string;
}

/** Options for `assets.requestReview`: the asset, and an optional note reviewers see. */
export type RequestAssetReviewOptions = { assetId: string } & PostAssetReviewRequestBody;

export type { AssetReviewRequest };

/** Add missing detections to a stored image without repeating moderation. */
export interface ClassifyFeaturesOptions {
  assetId: string;
  features: Pick<ProcessingFeatures, "personDetection"> & {
    /** The face rule (`require`) is set when uploading; the asset keeps it when faces are detected again. */
    faceDetection?: Omit<NonNullable<ProcessingFeatures["faceDetection"]>, "require"> | null;
  };
}

export interface RetryAssetOptions {
  assetId: string;
}

/** Options for `assets.completeBundle`: the open bundle to complete. */
export interface CompleteBundleOptions {
  assetId: string;
}

/** A reviewer's decision for `assets.decide`; purging must be confirmed. */
export type DecideAssetOptions = { assetId: string } & PostAssetDecisionBody;

export interface WaitForAssetDecisionOptions {
  assetId: string;
  /** How long to wait for a decision, in milliseconds. Defaults to 60000. */
  timeoutMs?: number;
  /** Stops waiting; the call rejects with `sdk/cancelled`. */
  signal?: AbortSignal;
}

export interface DeleteAssetOptions {
  assetId: string;
  /**
   * Deletes the asset for good, with its stored content, rather than moving it into the trash.
   * Works on an asset in the trash too, and needs the `assets:trash` permission as well.
   */
  permanent?: boolean;
}

export interface RemoveAssetContentOptions {
  assetId: string;
}

export interface RestoreAssetOptions {
  assetId: string;
}

/** `assets.rollback` options: the earlier version to make current again. */
export interface RollbackAssetOptions {
  assetId: string;
}

/**
 * What `assets.batch` does to every asset: `delete` deletes it with its child assets, into the
 * project's trash unless its `trashRetentionDays` is 0 or the asset is already there; `restore`
 * brings it back from the trash; `remove-content` removes its stored content and keeps the record;
 * `add-tags` and `remove-tags` add or remove `tags`; `move` moves it into `folderId`;
 * `set-visibility` changes `visibility`; `update-metadata` sets each key of `metadata`.
 */
export type { AssetBatchOperation };

/**
 * `assets.batch` options: the assets, the operation and the one argument it needs, which the other
 * operations refuse.
 */
export interface BatchAssetsOptions {
  /** IDs of 1 to 500 assets in the project. */
  assetIds: string[];
  operation: AssetBatchOperation;
  /** `add-tags` and `remove-tags` only: the tags to add or remove, 1 to 50. */
  tags?: string[];
  /** `move` only: the folder to move the assets into, or `null` for the project's root. */
  folderId?: string | null;
  /** `set-visibility` only: visibility to apply (`"public"` or `"private"`). */
  visibility?: AssetVisibility;
  /** `update-metadata` only: metadata entries by field ID, 1 to 100. A `null` value removes that key. */
  metadata?: AssetMetadata | { id: string; value: AssetMetadata[string] }[];
}

/** `assets.batch` resolves once the operation is queued: `{ batchId, status: "queued", assetCount }`. */
export type BatchAssetsResponse = PostAssetBatchOperationResponse;

export type AssetMetadataInput = AssetMetadata | { id: string; value: AssetMetadata[string] }[];

export type UpdateAssetOptions = Omit<PatchAssetBody, "metadata"> & {
  assetId: string;
  metadata?: AssetMetadataInput | null;
};

export type CreateFolderOptions = PostFolderBody;
export type UpdateFolderOptions = PatchFolderBody & { folderId: string };
export interface FolderIdOptions {
  folderId: string;
}
export interface MoveFolderOptions extends FolderIdOptions {
  parentId: string | null;
}
export type { Author, AuthorAvatar, AuthorExport, AuthorProfile };
/**
 * `authors.list` options: a page of the project's authors, most recently seen first unless `sort`
 * says otherwise. `status` matches the stored status, so check each author's `status`.
 */
export type ListAuthorsOptions = Partial<GetAuthorsQuery>;
export type AuthorPage = GetAuthorsResponse;
/** The `authorId` your uploads name; any text, sent as one encoded path segment. */
export interface AuthorIdOptions {
  authorId: string;
}
/** Send the author's `revision` you last read to refuse the update if it changed since. */
export type UpdateAuthorOptions = AuthorUpdateBody & AuthorIdOptions;
/** `authors.updateProfile` options: the reader's reply-email setting. */
export type UpdateAuthorProfileOptions = PatchAuthorProfileBody & AuthorIdOptions;
export type { AuthorSignal };
export type ListAuthorSignalsOptions = AuthorIdOptions & {
  /** Maximum number of signals to return, newest first, 1 to 100. Defaults to 50. */
  pageSize?: number;
};
/** The bot and spam signals recorded on an author, newest first. */
export type AuthorSignalList = GetAuthorSignalsResponse;
/** A page of options for a cursor list: `cursor` from the previous page and `pageSize` (1 to 100). */
export type CursorListOptions = {
  cursor?: string;
  pageSize?: number;
};
export type { CustomDomain, CustomDomainStatus };
/** `domains.list` options: a page of the project's custom domains, newest first. */
export type ListCustomDomainsOptions = CursorListOptions;
export type CustomDomainPage = GetCustomDomainsResponse;
export type CreateCustomDomainOptions = CustomDomainCreateBody;
export interface CustomDomainIdOptions {
  domainId: string;
}
export type UpdateCustomDomainOptions = CustomDomainUpdateBody & CustomDomainIdOptions;
export type {
  SharedPage,
  SharedPageCollection,
  SharedPageCollectionInput,
  SharedPageSection,
  SharedPageSectionInput,
  SharedPageStatus,
};
/** `sharedPages.list` options: a page of the project's shared pages, newest first. */
export type ListSharedPagesOptions = CursorListOptions & {
  /** Only pages with a section for this folder. */
  folderId?: string;
};
export type SharedPagePage = GetSharedPagesResponse;
/** What the page shows (`sections`), collects (`collect`) or both, and who can open it. */
export type CreateSharedPageOptions = SharedPageCreateBody;
export interface SharedPageIdOptions {
  sharedPageId: string;
}
export type UpdateSharedPageOptions = SharedPageUpdateBody & SharedPageIdOptions;
/** A discussion post to import; its `status` defaults to `published`. */
export type DiscussionImportLine = Omit<DiscussionImportBody["posts"][number], "status"> & {
  status?: DiscussionImportBody["posts"][number]["status"];
};
/** Up to 1,000 posts from another system, parents before their replies. */
export type ImportDiscussionsOptions = Omit<DiscussionImportBody, "posts"> & {
  posts: DiscussionImportLine[];
};
export type {
  DiscussionImportResult,
  DiscussionThread,
  DiscussionThreadStatus,
  DiscussionThreadVisibility,
};
/** `threads.list` options: a page of a project's discussion threads, newest first. */
export type ListDiscussionThreadsOptions = CursorListOptions & {
  /** Only public or private threads. */
  visibility?: DiscussionThreadVisibility;
  /** Only private threads with this author as a member. */
  memberId?: string;
  namespace?: string;
  status?: DiscussionThreadStatus;
  key?: string;
  keys?: string[];
};
export type DiscussionThreadPage = GetThreadsResponse;
export interface DiscussionThreadIdOptions {
  threadId: string;
}
/**
 * `threads.create` options. A `private` thread is only for the authors in `members`: the
 * `user.id`s of the author tokens you sign. Its visibility can't change later.
 */
export type CreateDiscussionThreadOptions = PostDiscussionThreadInput;
export type UpdateDiscussionThreadOptions = PatchDiscussionThreadBody & DiscussionThreadIdOptions;
export type DiscussionPostStatus = SharedPostStatus;
export type { DiscussionPost };
/** `posts.list` options: a page of a project's discussion posts in any status, newest first. */
export type ListDiscussionPostsOptions = CursorListOptions & {
  threadId?: string;
  authorId?: string;
  status?: DiscussionPostStatus;
};
export type DiscussionPostPage = GetPostsResponse;
export interface DiscussionPostIdOptions {
  postId: string;
}
export type UpdateDiscussionPostOptions = PatchDiscussionPostBody & DiscussionPostIdOptions;
/** A reviewer's decision for `posts.decide`. */
export type DecideDiscussionPostOptions = PostPostDecisionBody & DiscussionPostIdOptions;
/** The signed-in reader as the comments widget sees them, and what its export gives them. */
export type { HashList, HashListEntry, WidgetAuthor, WidgetAuthorExport };
/** `hashLists.list` options: a page of the project's hash lists, newest first unless `sort` says otherwise. */
export type ListHashListsOptions = Partial<GetHashListsQuery>;
export type HashListPage = GetHashListsResponse;
export type CreateHashListOptions = PostHashListBody;
export type UpdateHashListOptions = PatchHashListBody & { hashListId: string };
export interface HashListIdOptions {
  hashListId: string;
}
export type ListHashListEntriesOptions = Partial<GetHashListEntriesQuery> & HashListIdOptions;
export type HashListEntryPage = GetHashListEntriesResponse;
/** Send `hash` (and `quality` when you know it) or `assetId`, an image asset in the project. */
export type AddHashListEntryOptions = PostHashListEntryBody & HashListIdOptions;
export interface HashListEntryIdOptions {
  hashListId: string;
  entryId: string;
}
/** A policy's settings: every category's action, allowances and restrictions. */
export type PolicySettings = Omit<SharedPolicy["settings"], "linkSafety">;
/** The settings `policies.create` takes: every category, except that `ai-safety` is allowed when left out. */
export type PolicySettingsInput = Omit<PolicySettings, "categorySettings"> & {
  categorySettings: Omit<PolicySettings["categorySettings"], "ai-safety"> &
    Partial<Pick<PolicySettings["categorySettings"], "ai-safety">>;
};
/** A moderation policy of the organisation. */
export type Policy = Omit<SharedPolicy, "settings"> & { settings: PolicySettings };
/** `policies.list` options: a page of the organisation's policies, oldest first unless `sort` says otherwise. */
export type ListPoliciesOptions = Partial<GetPoliciesQuery>;
export type PolicyPage = Omit<GetPoliciesResponse, "items"> & { items: Policy[] };
/** Send `settings` and a `name`, or `presetId` to copy the latest release of a built-in preset. */
export type CreatePolicyOptions = Omit<PostPolicyBody, "settings"> & {
  /** The policy's settings, defining every category. Send this or `presetId`. */
  settings?: PolicySettingsInput;
};
export interface PolicyIdOptions {
  policyId: string;
}
/** Send the policy's current `revision`; a policy changed since is refused. */
export type UpdatePolicyOptions = Omit<PatchPolicyBody, "settings"> &
  PolicyIdOptions & {
    /**
     * The changes to the settings, as a JSON Merge Patch: only the members you send change,
     * objects merge member by member, arrays (such as a category's `allowances`) are replaced
     * whole, and `null` removes a member. The patched settings must still define every category.
     */
    settings?: MergePatch<PolicySettings>;
  };
/** Send the policy's `revision` and the pinned `preset.version` you reviewed. */
export type ResetPolicyOptions = ResetPolicyBody & PolicyIdOptions;
/** Send the policy's `revision` and the `preset.latestVersion` you reviewed. */
export type UpgradePolicyOptions = UpgradePolicyBody & PolicyIdOptions;
export type SetPolicyAutomaticUpdatesOptions = PutPolicyAutomaticUpdatesBody & PolicyIdOptions;
export type AssignPolicyOptions = PutProjectPolicyBody;

export type { Uploader };
/** `uploaders.list` options: a page of the project's uploaders, oldest first unless `sort` says otherwise. */
export type ListUploadersOptions = Partial<GetUploadersQuery>;
export type UploaderPage = GetUploadersResponse;
/**
 * One uploader's whole definition, by `key`; fields left out take
 * their defaults. Send the `revision` you read (0 for an uploader that must not exist yet) to
 * refuse a change made since.
 */
export type UploaderDefinition = EnsureUploaderInput;
export interface EnsureUploadersOptions {
  uploaders: UploaderDefinition[];
}
/** The stored uploaders, in the order they were sent. */
export interface EnsureUploadersResponse {
  uploaders: Uploader[];
}
export type CreateUploaderOptions = CreateUploaderBody;
export interface UploaderIdOptions {
  uploaderId: string;
}
export type UpdateUploaderOptions = UpdateUploaderBody & UploaderIdOptions;
export type MetadataField = MetadataFieldsResource["fields"][number];
export type { MetadataFieldsResource };
/** A project's settings, with defaults filled in. */
export type PublicProjectSettings = SharedPublicProjectSettings;
export type { ProjectSettingsResource };
/** Options for `projects.retrieveUsage`. */
export type RetrieveProjectUsageOptions = GetProjectUsageQuery;
/** A project's usage totals and daily counts for the requested period. */
export type ProjectUsage = GetProjectUsageResponse;
/** Total and daily counts for one usage meter. */
export type ProjectUsageMeter = ProjectUsage["meters"][number];
/** Usage recorded on a single UTC day (`YYYY-MM-DD`). */
export type ProjectUsageDailyPoint = ProjectUsageMeter["daily"][number];
/** Send the `revision` you read to refuse settings changed since. Settings left out return to their defaults. */
export type ReplaceProjectSettingsOptions = Omit<PutProjectSettingsBody, "settings"> & {
  /** The complete settings. Settings left out return to their defaults. */
  settings: PutProjectSettingsBody["settings"];
};
/**
 * Send the `revision` you read to refuse settings changed since. Settings left out keep their
 * values.
 */
export type UpdateProjectSettingsOptions = Omit<PatchProjectSettingsBody, "settings"> & {
  /**
   * The changes, as a JSON Merge Patch: only the settings you send change, objects (such as
   * `humanReview`) merge member by member, arrays are replaced whole, and `null` returns a setting
   * to its default.
   */
  settings: MergePatch<PutProjectSettingsBody["settings"]>;
};
export interface MetadataFieldIdOptions {
  fieldId: string;
}
export type CreateMetadataFieldOptions = CreateMetadataFieldBody;
export type UpdateMetadataFieldOptions = UpdateMetadataFieldBody & MetadataFieldIdOptions;
/** Fields to create or replace by ID; other fields are kept. */
export type EnsureMetadataFieldsOptions = EnsureMetadataFieldsBody;
export interface DeleteMetadataFieldOptions {
  fieldId: string;
  /** The `revision` you read; fields changed since are refused. */
  revision?: number;
}

/** Where an asset moves: send `folderId` or `folder`. */
export interface MoveAssetOptions {
  assetId: string;
  /** The folder's ID, or `null` for the project's root. */
  folderId?: string | null;
  /** The folder by its path, instead of `folderId`. */
  folder?: UploadFolder | null;
}

export type ListAssetChildrenOptions = Partial<GetAssetChildrenQuery> & {
  assetId: string;
};

/** `assets.listVersions` options: any version of the asset, and the page to read. */
export type ListAssetVersionsOptions = Partial<ListAssetVersionsQuery> & {
  assetId: string;
};

/**
 * `assets.findSimilar` options: the asset, `mode` (`similar` by content, or `duplicates` for
 * near-identical images), and `pageSize` (up to 20).
 */
export type FindSimilarAssetsOptions = Omit<Partial<GetSimilarAssetsQuery>, "pageSize"> & {
  assetId: string;
  pageSize?: number;
};

/** One similar asset, with its `score` (by content) or `distance` (duplicates). */
export type SimilarAsset = Omit<SharedSimilarAsset, "asset"> & { asset: Asset };
/** `assets.findSimilar` results: the `mode` searched, its items and the index `status`. */
export type SimilarAssets = Omit<GetSimilarAssetsResponse, "items"> & { items: SimilarAsset[] };
export type { SimilarAssetsMode };

/** `assets.listTimeline` options. */
export type ListAssetTimelineOptions = Partial<GetAssetTimelineQuery> & {
  assetId: string;
};

/**
 * Content and its MIME type or file extension. `type` defaults to `text/plain` for `plainText`;
 * give `text/html` to moderate the text as a web page. Other content needs its type.
 */
export type AssetContentOptions = (
  | (Extract<AssetBinaryPayloadInput, { plainText: string }> & { type?: string })
  | (Exclude<AssetBinaryPayloadInput, { plainText: string }> & { type: string })
) & {
  sizeInBytes?: number;
  /**
   * The SHA-256 checksum of these bytes, as 64 hexadecimal characters: other bytes are refused with
   * `upload/checksum-mismatch`. Plain text takes none.
   */
  sha256?: string;
};

/** Content as the client sends it, with its type resolved. */
export type PreparedAssetContentOptions = AssetBinaryPayloadInput & {
  type: string;
  sizeInBytes?: number;
  /**
   * The SHA-256 checksum of these bytes, as 64 hexadecimal characters: other bytes are refused with
   * `upload/checksum-mismatch`. Plain text takes none.
   */
  sha256?: string;
};

export type MultipartUploadPartOptions = AssetBinaryPayloadInput & {
  partNumber: number;
  isFinal?: boolean;
  sizeInBytes?: number;
  /**
   * The SHA-256 checksum of these bytes, as 64 hexadecimal characters: other bytes are refused with
   * `upload/checksum-mismatch`. Plain text takes none.
   */
  sha256?: string;
};

export interface UploadAssetPartOptions extends IdempotencyOptions {
  assetId: string;
  part: MultipartUploadPartOptions;
  /**
   * Whether this upload's final part waits for the decision (`true`) or returns with the asset
   * `queued` (`false`), overriding the choice saved when the upload started. Leave it unset to
   * use the saved choice (`classify` waits, `create` doesn't).
   */
  wait?: boolean;
}

export type CreateMultipartUploadPartOptions = PreparedAssetContentOptions & {
  partNumber?: number;
  isFinal?: boolean;
  sizeInBytes?: number;
};

export interface SubmitAssetCommonOptions extends IdempotencyOptions {
  name: string;
  processingOptions?: SharedProcessingOptions;
  visibility?: "public" | "private";
  metadata?: AssetMetadataInput | null;
  /** Tags for the asset, such as `["catalogue", "backpacks"]`. */
  tags?: SharedAsset["tags"];
  /** Short description for accessibility. */
  altText?: string | null;
  /**
   * Your identifier for who wrote the content. CalmLens only compares it with the author IDs in
   * `context`, to tell which posts share a speaker.
   */
  authorId?: string | null;
  /**
   * Earlier posts in the conversation, oldest first. CalmLens moderates only the content and uses
   * these to read who it addresses, what it refers to and whether it quotes, reports, counters
   * or mocks something. The SDK sends only the posts CalmLens uses: the most recent 5 that fit
   * in 2,000 characters.
   */
  context?: ModerationContext | null;
  /**
   * Your own ID for the asset, unique in the project: find it with `assets.retrieveByExternalId`.
   * An upload whose ID another asset has is refused with `asset/duplicate-external-id`, before a
   * `url` is downloaded. Other libraries call this `publicId`, `customId` or `key`.
   */
  externalId?: string;
  /**
   * Upload a new version of the asset that has this `externalId` instead of being refused with
   * `asset/duplicate-external-id`. The upload is a new asset; once
   * it is approved it takes over the external ID and the earlier asset becomes a previous version
   * (`replacedByAssetId`). Needs `externalId`. Other libraries call this replace or upsert.
   */
  overwrite?: boolean;
  /**
   * When an asset already has this `externalId`, return that asset instead of being refused with
   * `asset/duplicate-external-id`. Nothing is uploaded, moderated or charged for, and the asset
   * isn't changed. Uploads sent at the same moment return the same asset. Needs `externalId`, and
   * `assets:read` in the asset's folder. Other libraries call this `ifNotExists`, get or create.
   */
  returnExisting?: boolean;
  /**
   * An open bundle (an asset created with `type: "bundle"`) to add this upload to as one of its
   * sub-assets. A sub-asset takes the bundle's folder and visibility and has no `externalId` of its own;
   * it is decided with the bundle once the bundle is completed (`assets.completeBundle`).
   */
  parentId?: string;
  externalUrl?: string;
  folderId?: string | null;
  /**
   * The folder to put the asset in, by its path from the project's root, instead of `folderId`.
   * With `createIfMissing`, the folders that don't exist yet are created, which needs
   * `folders:create`; without it, a missing folder is refused with `folder/not-found`. Other
   * libraries call this `folderPath`.
   */
  folder?: UploadFolder | null;
  /**
   * An uploader whose folder, visibility, file types, size limit, moderation policy and
   * processing options apply. `processingOptions` override individual settings. Omitted or null values inherit.
   */
  uploaderId?: string;
  /**
   * One of your organisation's moderation policies to moderate this upload with, instead of the
   * uploader's and the project's. An unknown policy is refused with `policy/not-found`.
   */
  policyId?: string;
  isFinal?: never;
}

/** A folder named by its path, such as `users/123`. */
export interface UploadFolder {
  path: string;
  /** Create the folders in `path` that don't exist yet. Defaults to `false`. */
  createIfMissing?: boolean;
}

/**
 * An asset's content: a `Blob` or `File`, whose own type is the content type (and a `File`'s
 * name the asset's name when you give none), or bytes, base64 or plain text with their `type`.
 */
export type AssetContentInput = AssetContentOptions | Blob;

/**
 * Options as the client sends them, once a `Blob` or `File` is read as `{ data, type }` and plain
 * text without a type is `text/plain`.
 */
export type PreparedSubmitAssetOptions =
  | (SubmitAssetCommonOptions & {
      content: PreparedAssetContentOptions;
    })
  | (SubmitAssetCommonOptions & {
      /**
       * A public URL to import the file from: CalmLens downloads it, so your server doesn't have
       * to. Works with every other option, such as `externalId` and `folder`. Other libraries
       * call this `fromUrl`, `sourceUrl`, `remoteUrl` or `imageUrl`.
       */
      url: string;
    })
  | (SubmitAssetCommonOptions & {
      part: CreateMultipartUploadPartOptions;
      /**
       * The size of the whole file, when known. CalmLens then rejects an upload that could
       * never finish before storing it, and a part that would overshoot the declared size.
       */
      totalSizeInBytes?: number;
    } & MultipartStartOptions);

/** How a multipart upload started with `part` takes and checks its later parts. */
export interface MultipartStartOptions {
  /**
   * The SHA-256 checksum of the whole file, as 64 hexadecimal characters. It is checked once every
   * part has arrived, and a file that doesn't match is removed.
   */
  totalSha256?: string;
  /**
   * Take the later parts in any order and several at once. It needs `totalSizeInBytes`, and every
   * part but the last must be the size of the first. The upload completes with whichever part
   * arrives last.
   */
  parallelParts?: boolean;
}

/**
 * Creates an open bundle with no content of its own: upload its sub-assets with `parentId` set to its
 * ID, then complete it with `assets.completeBundle` (or do all three with `assets.createBundle`).
 * A bundle not completed within an hour expires.
 */
export type CreateBundleAssetOptions = Omit<SubmitAssetCommonOptions, "parentId" | "overwrite"> & {
  type: "bundle";
};

/**
 * What `assets.create` and `assets.classify` take: content, a URL or a multipart part, or
 * `type: "bundle"` for an open bundle.
 */
export type SubmitAssetOptions =
  | PreparedSubmitAssetOptions
  | (SubmitAssetCommonOptions & { content: AssetContentInput })
  | CreateBundleAssetOptions;

/**
 * A sub-asset of `assets.createBundle` provides content or a URL. It
 * takes its bundle's folder and visibility, and has no `externalId` of its own. Its `name`
 * defaults to a `File`'s name.
 */
export type BundleSubAssetOptions = Omit<
  SubmitAssetCommonOptions,
  | "name"
  | "externalId"
  | "overwrite"
  | "folderId"
  | "folder"
  | "visibility"
  | "parentId"
  | "uploaderId"
  | "policyId"
  | "idempotencyKey"
> & { name?: string } & ({ content: AssetContentInput } | { url: string });

/** `assets.createBundle` options: the bundle's fields and its sub-assets, in order. */
export type CreateBundleOptions = Omit<CreateBundleAssetOptions, "type"> & {
  /** The sub-assets, uploaded in order: 1 to 20 of them. */
  subAssets: BundleSubAssetOptions[];
};

export interface MultipartUploadOptions extends SubmitAssetCommonOptions, MultipartStartOptions {
  part: CreateMultipartUploadPartOptions;
  totalSizeInBytes?: number;
}

/** A webhook request body exactly as received: a string, `Uint8Array`/`Buffer` or `ArrayBuffer`. */
export type WebhookPayloadInput = string | Uint8Array | ArrayBuffer;

/** Request headers, as a `Headers` object or a Node-style record (`req.headers`). */
export type WebhookHeadersInput = Headers | Record<string, string | string[] | undefined | null>;

export interface VerifyWebhookSignatureOptions {
  /**
   * The raw request body, exactly as received: the string from `request.text()`, or the
   * `Buffer` from `express.raw()`. Parsed JSON is rejected, because re-serializing it can change
   * the signed bytes.
   */
  payload: WebhookPayloadInput;
  /** The `x-calmlens-signature` header value, e.g. `v1=<hex>` (a comma-separated list is allowed). */
  signature?: string | null;
  /** The `x-calmlens-timestamp` header value (unix seconds). */
  timestamp?: string | number | null;
  /** The request headers, read when `signature` or `timestamp` is not given. */
  headers?: WebhookHeadersInput;
  /** The connector's signing secret. */
  secret: string;
  /**
   * Maximum allowed distance between `timestamp` and now, in seconds. Defaults to
   * `WEBHOOK_SIGNATURE_TOLERANCE_SECONDS` (300).
   */
  toleranceSeconds?: number;
  /** The current time, as a `Date` or milliseconds since the epoch. Defaults to `Date.now()`. */
  now?: Date | number;
}

export interface ClassifyTextOptions extends Omit<SubmitAssetCommonOptions, "name" | "isFinal"> {
  text: string;
  /** The asset's name. Defaults to its `externalId`, else `text`. */
  name?: string;
}

/** `folders.list` options. `sort` is `name` (the default) or `createdAt`, descending when prefixed with `-`. */
export type ListFoldersOptions = GetFoldersQuery;
export type FolderPage = GetFoldersResponse;
