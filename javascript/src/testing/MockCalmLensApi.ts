import { CalmLensError, invalidArgument, SDK_ERROR_CODES } from "../client/CalmLensError";
import {
  API_ERROR_CODES,
  API_ERROR_DEFINITIONS,
  type ApiErrorCode,
} from "../client/CalmLensErrorCodes";
import { MOCK_DIRECT_ERROR } from "../client/CalmLensTransport";
import type {
  Asset,
  AssetReviewRequest,
  AssetType,
  Author,
  AuthorExport,
  AuthorPage,
  AuthorProfile,
  CustomDomain,
  CustomDomainPage,
  DiscussionImportResult,
  DiscussionPost,
  DiscussionPostPage,
  DiscussionPostStatus,
  DiscussionThread,
  DiscussionThreadPage,
  HashList,
  HashListEntry,
  HashListEntryPage,
  Lens,
  LensPage,
  MetadataFieldsResource,
  Policy,
  PolicyPage,
  ProjectSettingsResource,
  ProjectUsage,
  SharedPage,
  SharedPagePage,
  SharedPageSection,
  UploadedAsset,
  Uploader,
  UploaderDefinition,
  UploaderPage,
} from "../client/CalmLensTypes";
import {
  checkTransformOptions,
  isAcceptedUploadMimeType,
  parseTransformSelector,
  undrawableTransformKeys,
} from "../client/CalmLensUtils";
import {
  type AssetMetadata,
  BUNDLE_OPEN_MS,
  MAX_BUNDLE_SUB_ASSETS,
  type ProcessingOptions,
} from "../contract/Asset.js";
import { ASSET_BATCH_OPERATIONS } from "../contract/AssetBatchOperations.js";
import { validateAssetPayload } from "../contract/AssetPayload.js";
import { decodeAssetSearchCursor, encodeAssetSearchCursor } from "../contract/AssetSearch.js";
import {
  ASSET_GRANT_MAC_BYTES,
  ASSET_GRANT_TOKEN_PREFIX,
  apiKeyAssetGrantMac,
  apiKeySigningSecret,
  assetGrantKeyId,
  assetGrantTransformHash,
  decodeApiKeyAssetGrantPayload,
  SIGNED_ASSET_URL_MAX_TTL_SECONDS,
  signAssetGrant,
  signTransform,
  TRANSFORM_SIGNATURE_PARAM,
} from "../contract/AssetUrlSigning.js";
import type { WidgetAuthorSession } from "../contract/Author.js";
import { type ClientAsset, clientAssetKind } from "../contract/ClientAssets.js";
import {
  CLIENT_TOKEN_DEFAULT_TTL_SECONDS,
  CLIENT_TOKEN_MAX_TTL_SECONDS,
  type ClientTokenClaims,
  clientTokenAcceptsType,
  decodeClientToken,
  parseClientTokenAccept,
  signClientToken,
  verifyClientTokenSignature,
} from "../contract/ClientToken.js";
import { CUSTOM_DOMAINS_MAX_PER_PROJECT, isCalmLensHostname } from "../contract/CustomDomain.js";
import {
  DEFAULT_DISCUSSION_SETTINGS,
  DISCUSSION_IMPORT_MAX_LINES,
  DISCUSSION_SORTS,
  type DiscussionSettings,
  POST_ATTACHMENT_MAX_BYTES,
  POST_MAX_DEPTH,
  POST_REPORT_REASON_MAX_LENGTH,
  POST_STATUSES,
  ratingSummaryFromBuckets,
  type WidgetPost,
  type WidgetPostPage,
} from "../contract/Discussions.js";
import type { TypedEvent } from "../contract/Event.js";
import { largestByFileType, matchesFileType } from "../contract/FileTypes.js";
import type { Folder } from "../contract/Folder.js";
import { type IdPrefix, isId, newId } from "../contract/Ids.js";
import { stringifyJsonCanonical } from "../contract/JsonUtils.js";
import { VIEWER_CLAIMS_SCHEMA } from "../contract/Jurisdiction.js";
import { CLASSIFICATION_CATEGORIES } from "../contract/ModerationCategories.js";
import type { ModerationContext, UsedModerationContext } from "../contract/ModerationContext.js";
import {
  MODERATION_CONTEXT_DESCRIPTION_MAX_LENGTH,
  MODERATION_CONTEXT_MAX_ITEM_CHARACTERS,
  selectModerationContextItems,
} from "../contract/ModerationContextLimits.js";
import { type PermissionAction, type PermissionGrant, permits } from "../contract/Permissions.js";
import { placeholderHashToDataURL } from "../contract/PlaceholderHashDecode.js";
import {
  normalizePatchedProjectSettings,
  validateAssetMetadataAgainstFields,
} from "../contract/ProjectConfiguration.js";
import {
  PROJECT_ORIGINS_MAX,
  resolveDiscussionSettings,
} from "../contract/ProjectPlatformSettings.js";
import {
  getRejectedUploadMimeTypeError,
  MAX_IMAGE_UPLOAD_BYTES,
  normalizeUploadMimeType,
} from "../contract/SharedConstants.js";
import {
  isAllowedEmailEntry,
  isSharedPageSlug,
  SHARED_PAGE_DEFAULT_LIFETIME_MS,
  SHARED_PAGE_MAX_ALLOWED_EMAILS,
  SHARED_PAGE_MAX_DOWNLOAD_LIMIT,
  SHARED_PAGE_MAX_SECTIONS,
  SHARED_PAGE_PASSWORD_MAX_LENGTH,
  SHARED_PAGE_PASSWORD_MIN_LENGTH,
  SHARED_PAGE_SECTION_MAX_ASSETS,
  SHARED_PAGES_MAX_PER_PROJECT,
} from "../contract/SharedPage.js";
import {
  DEFAULT_SITE_THEME,
  type ProjectTheme,
  resolveSiteTheme,
  type SiteTheme,
} from "../contract/SiteTheme.js";
import { MOCK_API_KEY_ID } from "./MockApiKey";
import {
  type MockAssetOutcome,
  MockDecision,
  type MockModerate,
  type MockModerationTrigger,
  type MockRegionalDecision,
} from "./MockDecision";
import type { MockDatabaseStorage, MockImageStorage } from "./MockStorage";
import { textLinks } from "./MockTextLinks";
import { MOCK_URL_EXTENSION_TYPES } from "./MockUrlAssetTypes";
import {
  applyMergePatch,
  createPage,
  DEFAULT_PAGE_SIZE,
  filterAssets,
  MockInvalidFilter,
  parseMetadataSelector,
  parseSort,
  readMetadataValue,
  searchAssets,
} from "./MockUtils";
import { type MockValidationVariant, mockValidationMessage } from "./MockValidation";

// The in-memory CalmLens API and CDN behind the mock clients. The mocks run the real clients,
// whose `fetch` is `MockCalmLensApi.handle`: every request is answered here with the API's
// statuses, JSON bodies, error bodies and headers.

export type { MockAssetOutcome } from "./MockDecision";

/** A reviewer's decision for `decide`: the moderation status it gives the asset. */
export type MockReviewDecision = "allowed" | "limited" | "age-restricted" | "blocked" | "purged";

const REVIEW_DECISIONS: readonly MockReviewDecision[] = [
  "allowed",
  "limited",
  "age-restricted",
  "blocked",
  "purged",
];

/**
 * A client method, named like its path on the client. A request is recorded under the first
 * method that sends it; `callsTo` and `failNextRequest` also match the others (see
 * `MockCalmLensCall`).
 */
const MOCK_OPERATIONS = [
  "assets.list",
  "assets.search",
  "assets.retrieve",
  "assets.retrieveByExternalId",
  "assets.waitForDecision",
  "assets.update",
  "assets.listChildren",
  "assets.findSimilar",
  "assets.listTimeline",
  "assets.create",
  "assets.classify",
  "assets.uploadPart",
  "assets.move",
  "assets.classifyFeatures",
  "assets.retry",
  "assets.completeBundle",
  "assets.decide",
  "assets.requestReview",
  "assets.removeContent",
  "assets.delete",
  "assets.restore",
  "assets.listVersions",
  "assets.rollback",
  "assets.batch",
  "text.classify",
  "cdn.serve",
  "cdn.getAssetInfo",
  "events.list",
  "events.retrieveAsset",
  "folders.list",
  "folders.retrieve",
  "folders.create",
  "folders.update",
  "folders.delete",
  "folders.move",
  "authors.list",
  "discussions.import",
  "domains.list",
  "domains.create",
  "domains.retrieve",
  "domains.update",
  "domains.delete",
  "sharedPages.list",
  "sharedPages.create",
  "sharedPages.retrieve",
  "sharedPages.update",
  "sharedPages.delete",
  "threads.list",
  "threads.retrieve",
  "threads.create",
  "threads.update",
  "threads.delete",
  "posts.list",
  "posts.retrieve",
  "posts.update",
  "posts.decide",
  "authors.retrieve",
  "authors.update",
  "authors.listSignals",
  "authors.delete",
  "authors.export",
  "authors.deleteAvatar",
  "authors.updateProfile",
  "authors.endSessions",
  "hashLists.list",
  "hashLists.retrieve",
  "hashLists.create",
  "hashLists.update",
  "hashLists.delete",
  "hashLists.listEntries",
  "hashLists.addEntry",
  "hashLists.removeEntry",
  "policies.list",
  "policies.retrieve",
  "policies.create",
  "policies.update",
  "policies.reset",
  "policies.upgrade",
  "policies.setAutomaticUpdates",
  "policies.delete",
  "policies.retrieveAssigned",
  "policies.assign",
  "lenses.list",
  "lenses.create",
  "lenses.retrieve",
  "lenses.update",
  "lenses.ensure",
  "lenses.delete",
  "uploaders.list",
  "uploaders.retrieve",
  "uploaders.create",
  "uploaders.update",
  "uploaders.ensure",
  "uploaders.delete",
  "projects.retrieveSettings",
  "projects.retrieveUsage",
  "projects.replaceSettings",
  "projects.updateSettings",
  "metadataFields.list",
  "metadataFields.retrieve",
  "metadataFields.create",
  "metadataFields.update",
  "metadataFields.ensure",
  "metadataFields.delete",
] as const;

export type MockCalmLensOperation = (typeof MOCK_OPERATIONS)[number];

/**
 * One request a mock client sent, as the in-memory API received it. `operation` is the client
 * method that sends it; requests several methods send are recorded under the first: `assets.waitForDecision`
 * polls and `events.retrieveAsset` as `assets.retrieve`, and so on. `callsTo`
 * matches all of them. A text upload is `text.classify`'s and a file or URL upload
 * `assets.classify`'s, never both. Methods that send nothing, such as `clientTokens.sign` or a cached `lenses.ensure`, are not
 * recorded.
 */
export interface MockCalmLensCall {
  operation: MockCalmLensOperation;
  method: string;
  /** The request URL. */
  url: string;
  /** The path after the API (or CDN) base URL, with each segment decoded, such as `/assets/a1`. */
  path: string;
  /** Query parameters as sent, such as `{ "ordering[0][field]": "createdAt" }`. */
  query: Record<string, string>;
  /** Request headers, with lowercase names. */
  headers: Record<string, string>;
  /**
   * The JSON body (plain text arrives as `{ name, content: { plainText, type } }`), an upload
   * form as `{ options, file }` (the file as text for a `text/*` type, else bytes), the bytes of a
   * later part, or `undefined`.
   */
  body: unknown;
  /** The HTTP status the mock answered with, or `undefined` when the request failed without one. */
  status: number | undefined;
}

/**
 * What a simulated request failure does: `"transport-error"` and `"timeout"` fail the request
 * like a network failure (`sdk/transport-error`) or a deadline (`sdk/timeout`); an API error
 * code, such as `"usage/free-uploads-exhausted"`, answers with that API error and its HTTP status; a
 * `CalmLensError` is thrown as is and any other `Error` as the cause of `sdk/transport-error`,
 * like an exception from `fetch`.
 */
export type MockRequestFailure = "transport-error" | "timeout" | ApiErrorCode | Error;

/**
 * Options for a simulated failure: the method whose requests it fails, how many of them, and, for
 * an API error, its `details` and the `Retry-After` it answers with.
 */
export interface MockFailureOptions {
  operation?: MockCalmLensOperation;
  /** How many requests it fails, a positive whole number; 1 unless given. */
  times?: number;
  /** The error's `details`, for an API error code. */
  details?: Record<string, unknown>;
  /** Seconds for the `Retry-After` header, for an API error code. */
  retryAfter?: number;
}

/** A URL's content for `serveUrl`: bytes, or text sent as UTF-8. */
export interface MockServedUrl {
  content: Uint8Array | ArrayBuffer | string;
  /** The `Content-Type` the URL answers with, such as `image/png`. */
  type: string;
}

/**
 * An event to add to the mock feed; omitted fields get defaults. With `assetId` it is about that
 * asset, and its `resource` takes the asset's next number like the API's; without, it is about no
 * resource.
 */
export type MockEventInput = Partial<Omit<TypedEvent, "type" | "resource">> & {
  type: TypedEvent["type"];
  assetId?: string | null;
};

/**
 * The uploader settings a `MockCalmLensAppClient` applies, as the API would, with the same
 * names as an `uploaders.ensure` definition. `access` defaults to `anyone` (`token` refuses
 * uploads without a token, like **Users your server approves**), `allowedContentTypes` to any
 * type, `revealDecision` to `true`, `allowOverwrite` to `false`, `visibility` to `public` and
 * `processingOptions.retainContent` to `true`, so the CDN can serve the upload.
 * `processingOptions.features` turns on features such as face detection for its uploads.
 */
export type MockUploader = Partial<Pick<UploaderDefinition, (typeof MOCK_UPLOADER_KEYS)[number]>>;

/** Settings by type as the API stores them: types with none dropped, and none at all null. */
const uploaderByType = (byType: Uploader["byType"]): Uploader["byType"] => {
  const entries = Object.entries(byType ?? {}).filter(([, settings]) =>
    Object.values(settings).some((value) => value !== undefined),
  );
  return entries.length ? Object.fromEntries(entries) : null;
};

/** Refuses an upload over its type's own size, or the uploader's when the type has none. */
const checkUploaderSize = (
  uploader: Pick<MockUploader, "maxSizeInBytes" | "byType">,
  contentType: string | undefined,
  size: number | undefined,
) => {
  const limits = Object.entries(uploader.byType ?? {}).map(
    ([type, settings]) => [type, settings.maxSizeInBytes] as const,
  );
  const limitBytes =
    (contentType && largestByFileType(limits, contentType)) || uploader.maxSizeInBytes;
  if (limitBytes != null && size !== undefined && size > limitBytes)
    throw fail(API_ERROR_CODES.UPLOAD_TOO_LARGE, { details: { limitBytes, source: "uploader" } });
};

/** The keys a `MockUploader` takes; `checkMockUploader` refuses any other. */
const MOCK_UPLOADER_KEYS = [
  "access",
  "allowedContentTypes",
  "maxSizeInBytes",
  "byType",
  "revealDecision",
  "allowOverwrite",
  "visibility",
  "folderId",
  "processingOptions",
] as const satisfies readonly (keyof UploaderDefinition)[];

/**
 * Throws `sdk/invalid-argument` naming each key a mock uploader doesn't take, such as a
 * misspelt or renamed one, instead of silently ignoring it.
 */
export const checkMockUploader = (uploader: MockUploader): void => {
  const unknown = Object.keys(uploader).filter(
    (key) => !(MOCK_UPLOADER_KEYS as readonly string[]).includes(key),
  );
  if (unknown.length) {
    throw invalidArgument(
      `Unknown mockOptions.uploader key${unknown.length > 1 ? "s" : ""}: ${unknown.join(", ")}`,
      { options: unknown },
    );
  }
};

export interface MockCalmLensApiOptions {
  projectId: string;
  apiKey: string;
  grants: PermissionGrant[];
  databaseStorage: MockDatabaseStorage;
  imageStorage: MockImageStorage;
  /** A new ID for an object of the kind `prefix` names, such as `asset`. */
  createId: (prefix: IdPrefix) => string;
  now: () => number;
  moderate: MockModerate;
}

/**
 * The uploader an app client uploads through, and the uploads it made: like a browser
 * session, an app client can check and continue only its own uploads.
 */
export interface MockAppSession {
  uploader: MockUploader;
  uploads: Set<string>;
  /** Refuses uploaders the project doesn't have, instead of using `uploader`'s settings. */
  configuredOnly?: boolean;
}

/** A lens as `ensureLenses` sends it. */
type LensDefinition = Omit<
  Lens,
  "id" | "projectId" | "createdAt" | "updatedAt" | "renderOnUpload"
> &
  Partial<Pick<Lens, "renderOnUpload">>;

/** Where a client sends its requests: the API and CDN base URLs, without trailing slashes. */
export interface MockEndpoints {
  baseUrl: string;
  cdnBaseUrl: string;
}

/** How strict each status a regional outcome can set is, above an allowed asset's. */
const REGIONAL_STATUS_RANK = {
  allowed: 0,
  limited: 1,
  "age-restricted": 2,
  blocked: 3,
  purged: 4,
} as const;

/** The viewer claims the mock CDN reads. */
interface MockViewerClaims {
  region?: unknown;
  ageConfirmed?: boolean;
}

const MAX_PAGE_SIZE = 100;
/** Hashes with a lower PDQ quality never match (HashList.ts, HASH_MATCH_MIN_QUALITY). */
const HASH_MATCH_MIN_QUALITY = 50;
/** Hashes this many bits apart or fewer match (HashList.ts, HASH_MATCH_MAX_DISTANCE). */
const HASH_MATCH_MAX_DISTANCE = 31;
/** A block list blocks only matches this close; looser ones are flagged (HASH_BLOCK_MAX_DISTANCE). */
const HASH_BLOCK_MAX_DISTANCE = 16;
/** The most hash matches an asset records (HashList.ts). */
const MAX_RECORDED_HASH_MATCHES = 10;
const MAX_DECISION_NOTE_LENGTH = 1499;
/** How the API names a reviewer acting through an unnamed API key. */
const API_KEY_REVIEWER_NAME = "An API key";
/** The actor of events and reviews the mock's API key causes. */
const MOCK_API_KEY_ACTOR = { type: "api-key", id: MOCK_API_KEY_ID } as const;
/** The actor of a reviewer's decision through the `decide` test hook. */
const MOCK_REVIEWER_ACTOR = { type: "user", id: null } as const;
const AUTOMATED_ACTOR = { type: "automated", id: null } as const;
const SYSTEM_ACTOR = { type: "system", id: null } as const;
/** The history actor of the mock's API key: mock keys have no name. */
const MOCK_API_KEY_HISTORY_ACTOR = { type: "api-key", id: MOCK_API_KEY_ID, name: null } as const;
/** The history actor of the `decide` test hook's reviewer. */
const MOCK_REVIEWER_HISTORY_ACTOR = { type: "user", id: null, name: null } as const;
type HistoryEntry = Asset["classification"]["moderation"]["history"][number];
/** An event type's shape (`resource.action`), as the mock checks `types` without the catalog. */
const EVENT_TYPE_PATTERN = /^[a-z][a-z-]*\.[a-z][a-z-]*$/;
const MAX_SEARCH_PAGE_SIZE = 20;
const MAX_SEARCH_QUERY_LENGTH = 200;

/**
 * The ThumbHash the mock gives every processed asset's preview, standing in for one computed from
 * its pixels. The `placeholder` resource serves it as a PNG, like the CDN.
 */
const MOCK_THUMBHASH = "1QcSHQRnh493V4dIh4eXh1h4kJUI";

/** Like the API: 1 to 255 printable ASCII characters, once HTTP has trimmed the header value. */
const isValidIdempotencyKey = (key: string) =>
  key.length > 0 && key.length <= 255 && /^[\x21-\x7e](?:[\x20-\x7e]*[\x21-\x7e])?$/.test(key);

/** Like the CDN, content a browser could run as a document is served as a download. */
const isActiveContentType = (type: string | undefined) => {
  const normalized = type?.toLowerCase().split(";", 1)[0]?.trim();
  return Boolean(
    normalized &&
      ([
        "image/svg+xml",
        "application/xhtml+xml",
        "text/html",
        "application/xml",
        "text/xml",
      ].includes(normalized) ||
        normalized.endsWith("+xml")),
  );
};

/** Whether a value in a response body is an asset: its ID is an asset ID and it has its states. */
const isStoredAsset = (value: unknown): value is Asset =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { id?: unknown }).id === "string" &&
  isId((value as { id: string }).id, "asset") &&
  "upload" in value &&
  "classification" in value &&
  "content" in value;

const BUNDLE_OUTCOME_RANK: Record<string, number> = {
  purged: 6,
  blocked: 5,
  failed: 4,
  pending: 3,
  "age-restricted": 2,
  limited: 1,
  allowed: 0,
};

/** A `moderate` answer or `completeProcessing` decision as a checked `MockDecision`. */
const toDecision = (value: unknown): MockDecision => {
  if (value instanceof MockDecision) return value;
  if (typeof value === "string") return new MockDecision(value as MockAssetOutcome);
  throw invalidArgument("a decision must be a status or a mockDecision(...)");
};

/** An asset's portal link, as event facts carry it. */
const assetNameFact = (asset: Asset) => ({
  key: "asset-name",
  value: asset.name,
  url: `https://calmlens.com/go/asset/${asset.id}`,
});

/** The page the mock serves at `/embed`, standing in for the CDN's embed page. */
const MOCK_EMBED_HTML =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Embed</title></head><body></body></html>';

/** A ThumbHash as the PNG the placeholder resource serves. */
const mockPlaceholderPng = (thumbhash: string) =>
  Uint8Array.from(atob(placeholderHashToDataURL(thumbhash).split(",", 2)[1]!), (char) =>
    char.charCodeAt(0),
  );

/** Removing or withholding content removes its rendered file and preview, as the API does. */
const NO_RENDERING = { rendered: null, preview: null, hls: null, captions: null } as const;

/** The size of the waveform the API makes as an audio asset's preview. */
const WAVEFORM_SIZE = { width: 1200, height: 300 } as const;

/** Audio and video formats browsers play as uploaded, so the API serves them as stored (Asset.ts). */
const BROWSER_SAFE_MEDIA_FORMATS: readonly string[] = [
  "video/mp4",
  "audio/mpeg",
  "audio/aac",
  "audio/mp4",
  "audio/x-m4a",
  "audio/ogg",
];

/** Spreadsheets, which have no rendered file or preview (Asset.ts). */
const SPREADSHEET_MIME_TYPES: readonly string[] = [
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.ms-excel.sheet.macroenabled.12",
  "application/vnd.ms-excel",
  "application/vnd.oasis.opendocument.spreadsheet",
];

/** Whether browsers play an audio or video upload's format as it is, so it is served as stored. */
const isBrowserSafeMediaFormat = (format: string | null) =>
  BROWSER_SAFE_MEDIA_FORMATS.includes(normalizeUploadMimeType(format ?? ""));

/**
 * The rendered file and preview the API reports for an asset with its content held (Asset.ts,
 * getAssetRendered and getAssetPreview). Once uploaded, an image renders as itself with a preview
 * that has no ThumbHash yet, and a PDF and browser-safe audio and video render as uploaded. Once
 * processed, a website renders as its screenshot; a document or presentation as a PDF, with its
 * first page as the preview; video and audio as a browser-safe file (MP4 or M4A unless browsers
 * play the upload), audio with a waveform preview and video with no poster; and every preview has
 * its ThumbHash. Text, spreadsheets and other files have neither. The mock decodes nothing, so
 * sizes are unknown, audio has no peaks, and audio and video never get an HLS stream or captions.
 */
const mockRendering = (
  asset: Asset,
  processed: boolean,
): Pick<Asset["content"], "rendered" | "preview" | "hls" | "captions"> => {
  const format = asset.content.format;
  const mimeType = normalizeUploadMimeType(format ?? "");
  const browserSafe = isBrowserSafeMediaFormat(format);
  const preview = (size: { width: number | null; height: number | null }) => ({
    ...size,
    thumbhash: processed ? MOCK_THUMBHASH : null,
    averageColor: processed ? "#7f7f7f" : null,
  });
  const unsized = { width: null, height: null };
  const rendersOnUpload =
    asset.type === "image" ||
    mimeType === "application/pdf" ||
    ((asset.type === "video" || asset.type === "audio") && browserSafe);
  if (!processed && !rendersOnUpload) return NO_RENDERING;
  switch (asset.type) {
    case "image":
      return {
        rendered: { kind: "image", format: format ?? "image/png", ...unsized },
        preview: preview(unsized),
        hls: null,
        captions: null,
      };
    case "website":
      return {
        rendered: { kind: "image", format: "image/png", ...unsized },
        preview: preview(unsized),
        hls: null,
        captions: null,
      };
    case "multimedia-document":
      if (SPREADSHEET_MIME_TYPES.includes(mimeType)) return NO_RENDERING;
      return {
        rendered: { kind: "pdf", format: "application/pdf", ...unsized },
        preview: processed ? preview(unsized) : null,
        hls: null,
        captions: null,
      };
    case "video":
      return {
        rendered: {
          kind: "video",
          format: browserSafe ? format! : "video/mp4",
          ...unsized,
        },
        preview: null,
        hls: null,
        captions: null,
      };
    case "audio":
      return {
        rendered: {
          kind: "audio",
          format: browserSafe ? format! : "audio/mp4",
          ...unsized,
          ...(processed && { peaks: [] }),
        },
        preview: processed ? preview(WAVEFORM_SIZE) : null,
        hls: null,
        captions: null,
      };
    default:
      return NO_RENDERING;
  }
};

/**
 * A URL upload's type: the type of its path's file extension (`MOCK_URL_EXTENSION_TYPES`),
 * compared lower-case without the query or fragment, or `website` for any other extension or none.
 * The mock fetches nothing, so the extension stands in for the fetched content's type.
 */
const urlAssetType = (url: string): AssetType => {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    path = url.split(/[?#]/, 1)[0]!;
  }
  const segment = path.slice(path.lastIndexOf("/") + 1);
  const dot = segment.lastIndexOf(".");
  if (dot === -1) return "website";
  return MOCK_URL_EXTENSION_TYPES[segment.slice(dot + 1).toLowerCase()] ?? "website";
};

/** An asset's type from its content type. */
const inferAssetType = (contentType: string): AssetType => {
  const type = contentType.toLowerCase().split(";", 1)[0]!.trim();
  if (type === "text/html" || type === "application/xhtml+xml") return "website";
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  if (type.startsWith("text/")) return "plaintext-document";
  if (type.includes("pdf") || type.includes("document")) return "multimedia-document";
  return "file";
};

/** The API's answer to a request it refuses: thrown by handlers, sent as a JSON error body. */
class ApiFailure {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly message: string,
    readonly details?: Record<string, unknown>,
  ) {}
}

/**
 * `asset/duplicate-external-id`, naming the stored asset that holds the external ID in
 * `details.assetId`, like the API.
 */
const duplicateExternalId = (holder: Asset) =>
  fail(API_ERROR_CODES.ASSET_DUPLICATE_EXTERNAL_ID, { details: { assetId: holder.id } });

/**
 * Whether `asset` holds `externalId`, like the API: a trashed asset keeps its `externalId` but no
 * longer reserves it, and lookups by external ID skip it.
 */
/** A face counts towards an upload's rule from this confidence and share of the image's width. */
const COUNTED_FACE = { confidence: 0.9, width: 0.1 };

/** Like evaluateFaceRequirement in the API: how detected faces compare with the upload's rule. */
const faceRequirementResult = (
  rule: { min?: number; max?: number },
  faces: readonly { confidence: number; box: { width: number } }[],
) => {
  const count = faces.filter(
    ({ confidence, box }) =>
      confidence >= COUNTED_FACE.confidence && box.width >= COUNTED_FACE.width,
  ).length;
  if (count < Number(rule.min ?? 0))
    return { requirement: "not-met", unmetReason: "too-few" } as const;
  if (count > Number(rule.max ?? Number.POSITIVE_INFINITY))
    return { requirement: "not-met", unmetReason: "too-many" } as const;
  return { requirement: "met" } as const;
};

/** Like decisionEvent in the API: an image short of its upload's rule isn't reported as allowed. */
const decisionEvent = (asset: Asset, status: string) => {
  const faces = asset.classification.faceDetection;
  if (faces?.requirement === "not-met" && status !== "blocked" && status !== "purged")
    return {
      type: "asset.requirement-not-met",
      severity: "low",
      facts: [
        { key: "feature", value: "face-detection" },
        { key: "unmet-reason", value: faces.unmetReason },
        { key: "moderation-status", value: status },
      ],
    } as const;
  return {
    type: `asset.${status}`,
    // Like the event catalog: only allowing and limiting are low severity.
    severity: status === "allowed" || status === "limited" ? "low" : "high",
    facts: [],
  } as const;
};

const holdsExternalId = (asset: Asset, externalId: string | null | undefined) =>
  Boolean(externalId) && asset.externalId === externalId && !asset.trashedAt;

const fail = (
  code: ApiErrorCode,
  { message, details }: { message?: string; details?: Record<string, unknown> } = {},
) =>
  new ApiFailure(
    API_ERROR_DEFINITIONS[code].status,
    code,
    message ?? API_ERROR_DEFINITIONS[code].message,
    details,
  );

/**
 * The viewer claims a CDN request carries, in its query or else its header, as the CDN reads them
 * (ViewerClaims.ts): `undefined` when they aren't JSON or the API's VIEWER_CLAIMS_SCHEMA refuses
 * them, such as a region that isn't a viewer country.
 */
const readViewerClaims = (request: MockRequest): MockViewerClaims | undefined => {
  const raw = request.query.get("viewerClaims") ?? request.headers.get("X-CalmLens-Viewer-Claims");
  if (raw === null) return {};
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return undefined;
  }
  const parsed = VIEWER_CLAIMS_SCHEMA.safeParse(value);
  return parsed.success ? parsed.data : undefined;
};

/** Clocks differ a little between the server that signs and the CDN. */
const GRANT_CLOCK_SKEW_MS = 60_000;

const fromBase64UrlBytes = (value: string): Uint8Array | undefined => {
  if (!/^[0-9A-Za-z_-]*$/.test(value)) return undefined;
  try {
    const binary = atob(value.replaceAll("-", "+").replaceAll("_", "/"));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return undefined;
  }
};

/** The built-in lenses' identifiers (shared/BuiltInLenses.ts), served in every project. */
const BUILT_IN_LENSES = new Set(["avatar", "thumbnail", "sm", "md", "lg", "xl", "2xl"]);

/**
 * Reads a grant `cdn.signAssetUrl` signed with `apiKey` for `projectId`, as the CDN reads one
 * (CdnSignatureUtils.ts): `lifetime` when it would outlive the longest a URL may last (checked
 * before its MAC, as the URL carries the expiry), else `undefined` unless it names this key and
 * its MAC matches.
 */
const readApiKeyGrant = async (
  segment: string,
  apiKey: string,
  projectId: string,
  now: number,
): Promise<
  | { asset: { assetId: string } | { externalId: string }; scope: GrantScope; expiresAt: number }
  | "lifetime"
  | undefined
> => {
  const bytes = fromBase64UrlBytes(segment.slice(ASSET_GRANT_TOKEN_PREFIX.length));
  if (!bytes || bytes.length <= ASSET_GRANT_MAC_BYTES) return undefined;
  let payload: string;
  try {
    payload = new TextDecoder("utf-8", { fatal: true }).decode(
      bytes.subarray(0, bytes.length - ASSET_GRANT_MAC_BYTES),
    );
  } catch {
    return undefined;
  }
  const decoded = decodeApiKeyAssetGrantPayload(payload);
  if (!decoded) return undefined;
  if (decoded.expiresAt > now + SIGNED_ASSET_URL_MAX_TTL_SECONDS * 1000 + GRANT_CLOCK_SKEW_MS)
    return "lifetime";
  const secret = await apiKeySigningSecret(apiKey);
  if ((await assetGrantKeyId(secret)) !== decoded.keyId) return undefined;
  const expected = await apiKeyAssetGrantMac(secret, projectId, payload);
  const actual = bytes.subarray(bytes.length - ASSET_GRANT_MAC_BYTES);
  if (expected.length !== actual.length || expected.some((byte, index) => byte !== actual[index]))
    return undefined;
  return { asset: decoded.asset, scope: decoded.scope, expiresAt: decoded.expiresAt };
};

/** `asset/version-not-restorable`, with why. */
const notRestorable = (reason: string) =>
  fail(API_ERROR_CODES.ASSET_VERSION_NOT_RESTORABLE, { details: { reason } });

/** What a key-signed grant serves: `all`, `original` or one lens's images. */
type GrantScope = NonNullable<ReturnType<typeof decodeApiKeyAssetGrantPayload>>["scope"];

/**
 * Whether a grant serves the resource and selector asked for, as the CDN decides: `original`
 * serves everything, `all` everything but the original, a transform grant only that resource with
 * matching normalized transform options, and a lens's scope only that lens's `rendered` and
 * `preview` images, with no overlays of the URL's own; info stays readable.
 */
const grantCovers = async (
  scope: GrantScope,
  resource: string,
  selectorString: string,
  selector: { lens?: string; options?: Record<string, unknown> },
) => {
  if (scope === "original") return true;
  if (scope === "all") return resource !== "original";
  if (resource === "info") return true;
  if ("transform" in scope) {
    return (
      resource !== "original" &&
      (await assetGrantTransformHash(resource, selectorString)) === scope.transform
    );
  }
  return (
    (resource === "rendered" || resource === "preview") &&
    selector.lens === scope.lens &&
    selector.options?.overlays === undefined
  );
};

/**
 * A request the API's schema refuses: `validation/invalid-request` (HTTP 400) with one issue in
 * `details.issues`. Its message depends on the operation whose request is refused, which
 * `answer` knows: `resolve` gives the failure the API sends, with the API's message for the
 * field (MockValidationMessages.ts). `value` is what was sent at `path` (`undefined` when left
 * out); an unknown field's issue is on its parent object, with `key` naming it.
 */
class ValidationFailure extends ApiFailure {
  constructor(
    readonly issue: {
      code: string;
      path: string;
      value: unknown;
      key?: string;
      variant?: MockValidationVariant;
    },
    operation = "",
  ) {
    const message = mockValidationMessage(
      operation,
      issue.path,
      issue.code,
      issue.value,
      issue.key,
      issue.variant,
    );
    super(
      400,
      API_ERROR_CODES.VALIDATION_INVALID_REQUEST,
      issue.path ? `${issue.path}: ${message}` : message,
      { issues: [{ path: issue.path, message, code: issue.code }] },
    );
  }

  resolve(operation: string): ValidationFailure {
    return new ValidationFailure(this.issue, operation);
  }
}

/**
 * Refuses a lens transform the CDN couldn't draw, as the API's IMAGE_TRANSFORM_SCHEMA does: a
 * colour that isn't hex or `transparent`, or overlay text the overlay fonts lack.
 */
const checkLensTransform = (transform: unknown, path: string) => {
  if (transform === null || typeof transform !== "object") return;
  const [key] = undrawableTransformKeys(transform as Record<string, unknown>);
  if (key === undefined) return;
  const value = key
    .split(".")
    .reduce<unknown>((parent, part) => (parent as Record<string, unknown>)[part], transform);
  throw invalidField("validation/invalid-value", `${path}.${key}`, value);
};

const invalidField = (
  code: string,
  path: string,
  value: unknown,
  key?: string,
  variant?: MockValidationVariant,
) =>
  new ValidationFailure({
    code,
    path,
    value,
    ...(key !== undefined && { key }),
    ...(variant !== undefined && { variant }),
  });

/** The longest a name the API reads as a medium `saneStringField` may be, exclusive. */
const SANE_NAME_LIMIT = 200;

/**
 * A number field the API reads with `z.coerce.number().int()`, as JavaScript's `Number` reads it
 * ("" is 0, "1.5" is 1.5, other text NaN); with `positive`, at least 1. `undefined` when left out.
 */
const coercedInteger = (
  value: unknown,
  path: string,
  { positive = false } = {},
): number | undefined => {
  if (value === undefined) return undefined;
  const number =
    typeof value === "string" || typeof value === "number" || typeof value === "boolean"
      ? Number(value)
      : value === null
        ? 0
        : Number.NaN;
  if (!Number.isInteger(number)) throw invalidField("validation/invalid-type", path, value);
  if (positive && number < 1) throw invalidField("validation/too-small", path, value);
  return number;
};

/** The asset fields an upload carries in its body; the API refuses them in the query string. */
const UPLOAD_OPTION_KEYS = [
  "name",
  "processingOptions",
  "visibility",
  "metadata",
  "tags",
  "altText",
  "authorId",
  "context",
  "externalId",
  "overwrite",
  "returnExisting",
  "parentId",
  "externalUrl",
  "folderId",
  "folder",
  "uploaderId",
  "policyId",
] as const;

const indexOfBytes = (haystack: Uint8Array, needle: Uint8Array, from = 0) => {
  for (let index = haystack.indexOf(needle[0]!, from); index !== -1; ) {
    if (index + needle.length > haystack.length) return -1;
    let offset = 1;
    while (offset < needle.length && haystack[index + offset] === needle[offset]) offset++;
    if (offset === needle.length) return index;
    index = haystack.indexOf(needle[0]!, index + 1);
  }
  return -1;
};

/** An upload form as the API reads it: the `options` part's JSON text, then the `file` part. */
interface UploadForm {
  options: string;
  bytes: Uint8Array<ArrayBuffer>;
}

/**
 * Reads a raw upload's `multipart/form-data` body like the API: an `options` part, then a `file`
 * part, then the closing boundary. Anything else is refused.
 */
const readUploadForm = (request: MockRequest): UploadForm => {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.split(";")[0]!.trim().toLowerCase() !== "multipart/form-data") {
    throw new ApiFailure(
      415,
      API_ERROR_CODES.REQUEST_UNSUPPORTED_CONTENT_TYPE,
      "Send a raw upload as multipart/form-data: an options part, then a file part.",
      { contentType: contentType.split(";")[0]!.trim() || null },
    );
  }
  const boundary = /;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  const invalid = (message: string) => fail(API_ERROR_CODES.UPLOAD_PAYLOAD_INVALID, { message });
  if (!boundary) throw invalid("The multipart/form-data Content-Type needs a boundary");
  const encoder = new TextEncoder();
  const delimiter = encoder.encode(`\r\n--${boundary[1] ?? boundary[2]}`);
  const body = new Uint8Array(2 + request.bytes.length);
  body.set(encoder.encode("\r\n"));
  body.set(request.bytes, 2);
  const parts: Array<{ name: string | undefined; content: Uint8Array<ArrayBuffer> }> = [];
  let at = indexOfBytes(body, delimiter);
  while (at !== -1) {
    const start = at + delimiter.length;
    if (body[start] === 0x2d && body[start + 1] === 0x2d) break;
    const headerEnd = indexOfBytes(body, encoder.encode("\r\n\r\n"), start);
    const next = headerEnd === -1 ? -1 : indexOfBytes(body, delimiter, headerEnd + 4);
    if (next === -1) throw invalid("The upload body ended before its closing boundary");
    const headers = new TextDecoder().decode(body.slice(start, headerEnd));
    const name = /content-disposition:\s*form-data\s*;[^\r\n]*?\bname="([^"]*)"/i.exec(
      headers,
    )?.[1];
    parts.push({ name, content: body.slice(headerEnd + 4, next) });
    at = next;
  }
  if (at === -1) throw invalid("The upload body ended before its closing boundary");
  if (parts.length !== 2 || parts[0]!.name !== "options" || parts[1]!.name !== "file") {
    throw invalid("The upload form must hold an options part, then a file part");
  }
  return { options: new TextDecoder().decode(parts[0]!.content), bytes: parts[1]!.content };
};

/** A request that names asset fields in its query, which the API refuses. */
const assertNoUploadOptionsInQuery = (query: URLSearchParams) => {
  const fields = UPLOAD_OPTION_KEYS.filter((key) => query.has(key));
  if (fields.length) throw fail(API_ERROR_CODES.UPLOAD_OPTIONS_IN_QUERY, { details: { fields } });
};

/** Normalizes an input metadata object or legacy `{ id, value }[]` array into a plain record. */
const metadataEntriesRecord = (metadata: unknown): Record<string, unknown> => {
  if (isPlainObject(metadata)) return metadata as Record<string, unknown>;
  if (!Array.isArray(metadata)) return {};
  const result: Record<string, unknown> = {};
  for (const item of metadata) {
    if (isPlainObject(item) && typeof item.id === "string") {
      result[item.id] = item.value;
    }
  }
  return result;
};

/**
 * Refuses `metadata` the API's schema refuses (ASSET_METADATA_MAP_SCHEMA): `null`, a plain
 * `{ [fieldId]: value }` object, or a legacy `[{ id, value }]` array of at most 100 entries.
 */
const checkMetadata = (metadata: unknown) => {
  if (metadata === undefined || metadata === null) return;
  if (Array.isArray(metadata)) {
    for (let index = 0; index < metadata.length; index++) {
      const item = metadata[index];
      if (!isPlainObject(item)) {
        throw invalidField("validation/invalid-type", `metadata.${index}`, item);
      }
      if (typeof item.id !== "string") {
        throw invalidField("validation/invalid-type", `metadata.${index}.id`, item.id);
      }
      if (!item.id.length || item.id.length >= SANE_NAME_LIMIT) {
        throw invalidField("validation/invalid-value", `metadata.${index}.id`, item.id);
      }
      if (item.value === undefined) {
        throw invalidField("validation/invalid-value", `metadata.${index}.value`, item.value);
      }
    }
    if (metadata.length > 100) throw invalidField("validation/too-big", "metadata", metadata);
    return;
  }
  if (!isPlainObject(metadata))
    throw invalidField("validation/invalid-value", "metadata", metadata);
  const keys = Object.keys(metadata);
  if (keys.length > 100) throw invalidField("validation/too-big", "metadata", metadata);
};

/** Normalizes input metadata map or legacy item list into stored public metadata (`null`/`undefined` entries omitted). */
const cleanMetadata = (metadata: unknown): AssetMetadata => {
  if (!isPlainObject(metadata) && !Array.isArray(metadata)) return {};
  return Object.fromEntries(
    Object.entries(metadataEntriesRecord(metadata)).filter(
      ([, value]) => value !== undefined && value !== null,
    ),
  ) as AssetMetadata;
};

/** The argument each batch operation needs (POST_ASSET_BATCH_OPERATION_BODY_SCHEMA). */
const BATCH_ARGUMENTS: Record<string, "tags" | "folderId" | "visibility" | "metadata" | undefined> =
  {
    "add-tags": "tags",
    "remove-tags": "tags",
    move: "folderId",
    "set-visibility": "visibility",
    "update-metadata": "metadata",
  };

/** Checks a batch's `tags`, `folderId`, `visibility` and `metadata` as the API's schema does, when sent. */
const checkBatchArguments = ({
  tags,
  folderId,
  visibility,
  metadata,
}: {
  tags: unknown;
  folderId: unknown;
  visibility: unknown;
  metadata: unknown;
}) => {
  if (tags !== undefined) {
    if (!Array.isArray(tags)) throw invalidField("validation/invalid-type", "tags", tags);
    tags.forEach((tag: unknown, index) => {
      if (typeof tag !== "string")
        throw invalidField("validation/invalid-type", `tags.${index}`, tag);
      if (tag.trim().length >= SANE_NAME_LIMIT)
        throw invalidField("validation/invalid-value", `tags.${index}`, tag);
    });
    if (tags.length === 0) throw invalidField("validation/too-small", "tags", tags);
    if (tags.length > 50) throw invalidField("validation/too-big", "tags", tags);
  }
  if (folderId !== undefined && folderId !== null) {
    if (typeof folderId !== "string")
      throw invalidField("validation/invalid-type", "folderId", folderId);
    if (!isId(folderId, "fldr"))
      throw invalidField("validation/invalid-format", "folderId", folderId);
  }
  if (visibility !== undefined && visibility !== "public" && visibility !== "private") {
    throw invalidField("validation/invalid-value", "visibility", visibility);
  }
  if (metadata !== undefined) {
    if (metadata === null) throw invalidField("validation/invalid-value", "metadata", metadata);
    checkMetadata(metadata);
    const keys = Object.keys(metadataEntriesRecord(metadata));
    if (keys.length === 0) throw invalidField("validation/too-small", "metadata", metadata);
  }
};

/**
 * What a batch edit changes on an asset, as the API applies it (editedValues), or `undefined`
 * when it changes nothing: tags added or removed keep the asset's others, and metadata keys are
 * set in the map, a `null` value removing one.
 */
const batchEditedValues = (
  asset: Asset,
  operation: string,
  data: {
    tags?: string[];
    folderId?: string | null;
    visibility?: Asset["visibility"];
    metadata?: Record<string, unknown>;
  },
): Partial<Asset> | undefined => {
  const tags = asset.tags ?? [];
  switch (operation) {
    case "add-tags": {
      const added = [...new Set([...tags, ...(data.tags ?? []).map((tag) => tag.trim())])];
      return added.length === tags.length ? undefined : { tags: added };
    }
    case "remove-tags": {
      const removing = new Set((data.tags ?? []).map((tag) => tag.trim()));
      const kept = tags.filter((tag) => !removing.has(tag));
      return kept.length === tags.length ? undefined : { tags: kept };
    }
    case "move":
      return (asset.folderId ?? null) === (data.folderId ?? null)
        ? undefined
        : { folderId: data.folderId ?? null };
    case "set-visibility":
      return asset.visibility === data.visibility ? undefined : { visibility: data.visibility };
    case "update-metadata": {
      const next: AssetMetadata = { ...(asset.metadata ?? {}) };
      for (const [key, value] of Object.entries(metadataEntriesRecord(data.metadata))) {
        if (value === null || value === undefined) delete next[key];
        else next[key] = value as AssetMetadata[string];
      }
      return { metadata: next };
    }
    default:
      return undefined;
  }
};

/** A request as the in-memory API reads it. */
interface MockRequest {
  method: string;
  url: string;
  /** Decoded path segments after the base URL. */
  segments: string[];
  /** The same path segments as sent, still percent-encoded. */
  rawSegments: string[];
  query: URLSearchParams;
  headers: Headers;
  bytes: Uint8Array<ArrayBuffer>;
  cdn: boolean;
}

/** What a handler answers: the success status and the JSON body. */
type Answer = [status: number, body: unknown];

/** The built-in presets the mock knows, by display name. */
const MOCK_PRESET_NAMES = {
  "general-community": "General",
  "children-platform": "Kids",
  "education-support": "Learning and support",
  "wholesome-community": "Teen-safe",
  "dating-app": "Dating",
} as const;
type MockPresetId = keyof typeof MOCK_PRESET_NAMES;

/** A stored policy: the API's shape without its derived fields, plus its reset baseline. */
interface MockPolicy extends Omit<Policy, "preset" | "projectIds"> {
  preset: { id: MockPresetId; version: number; own: boolean } | null;
  /** Whether the organisation's own preset policy follows its preset (mode `live`). */
  followsPreset: boolean;
  baseline: Policy["settings"];
}

/**
 * The settings of the mock's presets: every category with its default action (`allow` for
 * personal information and profanity, `block` otherwise) and no rules. The mock holds no built-in
 * preset settings, and uploads are never decided by a policy.
 */
const mockPresetSettings = (): Policy["settings"] =>
  ({
    categorySettings: Object.fromEntries(
      CLASSIFICATION_CATEGORIES.map((category) => [
        category,
        {
          action:
            category === "personal-information" || category === "profanity" ? "allow" : "block",
          allowances: [],
          restrictions: [],
        },
      ]),
    ),
  }) as unknown as Policy["settings"];

/**
 * Refuses settings the API refuses (MODERATION_POLICY_SETTINGS_SCHEMA): every category, each with
 * an `action` and its `allowances` and `restrictions` lists. Like the API, settings without
 * `ai-safety` allow it.
 */
const checkPolicySettings = (settings: unknown) => {
  const categories = (settings as { categorySettings?: Record<string, unknown> })?.categorySettings;
  if (!categories || typeof categories !== "object" || Array.isArray(categories))
    throw invalidField("validation/invalid-type", "settings.categorySettings", categories);
  categories["ai-safety"] ??= { action: "allow", allowances: [], restrictions: [] };
  for (const category of CLASSIFICATION_CATEGORIES) {
    const path = `settings.categorySettings.${category}`;
    const value = categories[category] as Record<string, unknown> | undefined;
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw invalidField("validation/invalid-type", path, value);
    for (const key of ["allowances", "restrictions"])
      if (!Array.isArray(value[key]))
        throw invalidField("validation/invalid-type", `${path}.${key}`, value[key]);
    if (typeof value.action !== "string")
      throw invalidField("validation/invalid-value", `${path}.action`, value.action);
    // Like the API's strict schema, an unknown field is an issue on the object holding it.
    const unknown = Object.keys(value).find((key) => !CATEGORY_SETTING_KEYS.includes(key));
    if (unknown !== undefined) throw invalidField("validation/unknown-field", path, value, unknown);
  }
  const unknown = Object.keys(categories).find(
    (key) => !(CLASSIFICATION_CATEGORIES as readonly string[]).includes(key),
  );
  if (unknown !== undefined)
    throw invalidField(
      "validation/unknown-field",
      "settings.categorySettings",
      categories,
      unknown,
    );
};

/** An author as the mock keeps it: its `id` is the author ID, the tie-breaker of its pages. */
type MockAuthor = Omit<Author, "firstSeenAt"> & {
  id: string;
  createdAt: number;
  subject: string | null;
  name: string | null;
  email: string | null;
  replyEmails: boolean;
};

/** The statuses an author can have (Author.ts, AUTHOR_STATUSES). */
const AUTHOR_STATUSES = ["active", "watched", "suspended", "banned"] as const;
/** The fields an author update takes (AUTHOR_UPDATE_BODY_SCHEMA, a strict schema). */
const AUTHOR_UPDATE_KEYS: readonly string[] = ["status", "statusUntil", "reason", "revision"];
/** The fields `PATCH /assets/:assetId` takes (PATCH_ASSET_BODY_SCHEMA, which is strict). */
const ASSET_UPDATE_KEYS: readonly string[] = [
  "name",
  "externalId",
  "externalUrl",
  "metadata",
  "tags",
  "autoTags",
  "altText",
  "visibility",
];
/** The longest reason an author update takes (AUTHOR_STATUS_REASON_MAX_LENGTH). */
const AUTHOR_REASON_MAX_LENGTH = 500;

/** The fields a category's policy settings hold (MODERATION_POLICY_SETTINGS_SCHEMA). */
const CATEGORY_SETTING_KEYS: readonly string[] = ["action", "allowances", "restrictions", "review"];

/**
 * The operation whose request schema the API validates a request with, for its messages:
 * `assets.classify` and `text.classify` send `assets.create`'s request.
 */
const validatedOperation = (operation: MockCalmLensOperation | undefined): string =>
  operation === "assets.classify" || operation === "text.classify"
    ? "assets.create"
    : (operation ?? "");

/**
 * A folder name as the API's schema (FOLDER_NAME_SCHEMA) reads it: a string, trimmed, of 1 to
 * 100 characters, neither `.` nor `..`, without a slash.
 */
const checkFolderName = (name: unknown): string => {
  if (typeof name !== "string") throw invalidField("validation/invalid-type", "name", name);
  const trimmed = name.trim();
  if (!trimmed) throw invalidField("validation/too-small", "name", trimmed);
  if (trimmed.length > 100) throw invalidField("validation/too-big", "name", trimmed);
  if (trimmed === "." || trimmed === "..")
    throw invalidField("validation/invalid-value", "name", trimmed, undefined, "reserved");
  if (trimmed.includes("/"))
    throw invalidField("validation/invalid-value", "name", trimmed, undefined, "slash");
  return trimmed;
};

/**
 * An upload's `folder` as the API reads it: up to 10 folder names separated by slashes, sent
 * instead of `folderId`.
 */
const checkUploadFolder = ({
  folder,
  folderId,
}: Pick<UploadFields, "folder" | "folderId">): void => {
  if (folder === undefined || folder === null) return;
  if (typeof folder !== "object" || Array.isArray(folder))
    throw invalidField("validation/invalid-type", "folder", folder);
  const { path, createIfMissing } = folder as { path?: unknown; createIfMissing?: unknown };
  if (typeof path !== "string") throw invalidField("validation/invalid-type", "folder.path", path);
  if (createIfMissing !== undefined && typeof createIfMissing !== "boolean")
    throw invalidField("validation/invalid-type", "folder.createIfMissing", createIfMissing);
  const names = path.split("/").map((name) => name.trim());
  if (
    names.length > 10 ||
    names.some((name) => !name || name.length > 100 || name === "." || name === "..")
  )
    throw invalidField("validation/invalid-value", "folder.path", path);
  if (folderId)
    throw fail(API_ERROR_CODES.VALIDATION_INVALID_REQUEST, {
      message: "Send either folderId or folder",
    });
};

/**
 * A hash list's fields as the API's schema reads them: a name with text other than whitespace
 * and an action of `flag` or `block`, both required to create a list.
 */
const checkHashListFields = (body: Record<string, unknown>, create: boolean) => {
  const { name, action } = body;
  if (create || name !== undefined) {
    if (typeof name !== "string") throw invalidField("validation/invalid-type", "name", name);
    if (!name.trim()) throw invalidField("validation/invalid-value", "name", name);
    if (name.trim().length >= SANE_NAME_LIMIT)
      throw invalidField("validation/invalid-value", "name", name, undefined, "too-long");
  }
  if ((create || action !== undefined) && action !== "flag" && action !== "block")
    throw invalidField("validation/invalid-value", "action", action);
};

/** Why a reviewer restricts an asset that breaks no category (AssetHistory.ts). */
const DECISION_REASONS = [
  "fake",
  "off-topic",
  "duplicate",
  "misleading",
  "legal",
  "other",
] as const;
type DecisionReason = (typeof DECISION_REASONS)[number];

/** The body of a decision on an asset or a post, checked as the API's schema does. */
const readDecision = (body: Record<string, unknown>, decisions: readonly MockReviewDecision[]) => {
  const { decision, note: rawNote, categories: rawCategories, reason: rawReason } = body;
  // In the API schema's order: the decision picks the schema, then its note, categories and
  // purge confirmation.
  if (!decisions.includes(decision as MockReviewDecision))
    throw invalidField("validation/invalid-value", "decision", decision);
  if (typeof rawNote !== "string") throw invalidField("validation/invalid-type", "note", rawNote);
  const note = rawNote.trim();
  if (!note) throw invalidField("validation/too-small", "note", note);
  if (note.length > MAX_DECISION_NOTE_LENGTH)
    throw invalidField("validation/too-big", "note", note);
  if (rawCategories !== undefined) {
    if (!Array.isArray(rawCategories))
      throw invalidField("validation/invalid-type", "categories", rawCategories);
    rawCategories.forEach((category, index) => {
      if (!(CLASSIFICATION_CATEGORIES as readonly unknown[]).includes(category))
        throw invalidField("validation/invalid-value", `categories.${index}`, category);
    });
    if (rawCategories.length > CLASSIFICATION_CATEGORIES.length)
      throw invalidField("validation/too-big", "categories", rawCategories);
    if (new Set(rawCategories).size !== rawCategories.length)
      throw invalidField("validation/invalid-value", "categories", rawCategories);
  }
  if (rawReason !== undefined) checkEnum(rawReason, "reason", DECISION_REASONS);
  if (decision === "purged" && body.confirmPurge !== true)
    throw invalidField("validation/invalid-value", "confirmPurge", body.confirmPurge);
  // Like the API, allowing records no categories or reason.
  const allowed = decision === "allowed";
  return {
    decision: decision as MockReviewDecision,
    note,
    categories: allowed ? [] : ((rawCategories ?? []) as string[]),
    reason: allowed ? undefined : (rawReason as DecisionReason | undefined),
  };
};

type MockPostAttachment = { assetId: string; type: "image" | "video" | "audio" };

/** Messages in a page of a private thread. */
const PRIVATE_THREAD_PAGE_SIZE = 50;
const PRIVATE_THREAD_CONTEXT_POSTS = 10;
const PRIVATE_ATTACHMENT_URL_TTL_MS = 60 * 60 * 1000;
const AUTHOR_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const readBearer = (request: MockRequest): string | undefined =>
  request.headers.get("authorization")?.replace(/^Bearer\s+/i, "");

/** The thread a widget's request names by key; `more` are the other fields it may send. */
const readThreadReference = (
  value: unknown,
  more: readonly string[],
): { key: string; namespace?: string } => {
  const thread = checkObject(value, "thread");
  rejectUnknownKeys(thread, "thread", ["key", "namespace", ...more]);
  if (thread.visibility !== undefined)
    checkEnum(thread.visibility, "thread.visibility", ["private"]);
  return {
    key: checkString(thread.key, "thread.key", 1, THREAD_KEY_MAX_LENGTH),
    ...(thread.namespace !== undefined && {
      namespace: checkString(thread.namespace, "thread.namespace", 1, 64),
    }),
  };
};

/** A discussion post as the mock keeps it (`StoredDiscussionPost` without fields the mock has no use for). */
type MockPost = {
  id: string;
  projectId: string;
  threadId: string;
  parentId: string | null;
  depth: number;
  authorId: string;
  /** The upload a member's post was moderated as; null for an imported post. */
  assetId: string | null;
  attachments: MockPostAttachment[];
  /** Whether the author's session said they are a confirmed adult when they posted. */
  authorAgeConfirmed: boolean;
  /** Whether only confirmed adults may open the covered post. */
  ageRestricted: boolean;
  body: string;
  title: string | null;
  rating: number | null;
  verified: boolean;
  status: DiscussionPostStatus;
  removedBy: "moderation" | "moderator" | null;
  removal: DiscussionPost["removal"];
  featured: boolean;
  likes: number;
  source: "posted" | "imported";
  importId: string | null;
  createdAt: number;
  editedAt: number | null;
  updatedAt: number;
  revision: number;
};

/** An import line as DISCUSSION_IMPORT_LINE_SCHEMA reads it. */
type MockImportLine = {
  id: string;
  parentId: string | null;
  thread: {
    namespace: string;
    key: string;
    url: string | null;
    title: string | null;
    status?: "open" | "closed";
  };
  author: { id: string | null; name: string; email: string | null };
  body: string;
  title: string | null;
  rating: number | null;
  verified: boolean;
  createdAt: number;
  status: "published" | "removed" | "deleted";
};

const DOMAIN_CREATE_KEYS: readonly string[] = ["hostname", "cloudinaryPaths", "sharedPages"];
const DOMAIN_UPDATE_KEYS: readonly string[] = ["cloudinaryPaths", "sharedPages"];
/** What creating and changing a shared page take. */
const SHARED_PAGE_KEYS: readonly string[] = [
  "sections",
  "collect",
  "title",
  "message",
  "slug",
  "coverAssetId",
  "allowDownload",
  "maxDownloads",
  "notifyCreator",
  "excludeAiSafetyFlagged",
  "allowedEmails",
  "allowAccessRequests",
  "password",
  "expiresAt",
];
const SHARED_PAGE_SECTION_KEYS: readonly string[] = [
  "title",
  "folderId",
  "includeSubfolders",
  "assetIds",
];
/** A custom domain's hostname: a subdomain, ending in an alphabetic top-level domain (CustomDomain.ts). */
const DOMAIN_HOSTNAME_PATTERN = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}[a-z]{2,63}$/;
const DOMAIN_HOSTNAME_MAX_LENGTH = 253;
/** What every domain's CNAME record points to (CustomDomains.ts, customDomainCnameTarget). */
const DOMAIN_CNAME_TARGET = "domains.calmlens.com";
const DISCUSSION_PREMODERATIONS = ["off", "new-authors", "all"] as const;
/** How a project checks visitors are people (HumanCheck.ts); `invisible` when a new project leaves it out. */
const HUMAN_CHECK_MODES = ["off", "invisible", "always"] as const;
/** A project body's `nativeApps`: a boolean, or undefined when the body leaves it out. */
const checkNativeApps = (value: unknown, path = "settings.nativeApps"): boolean | undefined => {
  if (value !== undefined && typeof value !== "boolean")
    throw invalidField("validation/invalid-type", path, value);
  return value as boolean | undefined;
};
const DISCUSSION_SETTING_BOOLEANS = [
  "enabled",
  "reactions",
  "replyEmails",
  "avatarUploads",
  "attachments",
  "branding",
] as const;
const SITE_THEME_COLORS = ["primary", "surface"] as const;
/** The longest project origin, page URL and thread title the API takes (ProjectPlatformSettings.ts, Discussions.ts). */
const SITE_ORIGIN_MAX_LENGTH = 253;
const HTTP_URL_MAX_LENGTH = 2048;
const THREAD_TITLE_MAX_LENGTH = 300;
const THREAD_KEY_MAX_LENGTH = 256;
const PRIVATE_THREAD_MAX_MEMBERS = 100;
const AUTHOR_ID_MAX_LENGTH = 256;
const IMPORT_ID_MAX_LENGTH = 256;
const AUTHOR_NAME_MAX_LENGTH = 64;
const POST_BODY_MAX_LENGTH = 5_000;
const POST_ATTACHMENTS_MAX = 4;

/** Whether readers can see a post with this status, so it counts. */
const isVisibleStatus = (status: DiscussionPostStatus) =>
  status === "published" || status === "limited";

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A strict schema's check: the first key it doesn't take is `validation/unknown-field`. */
const rejectUnknownKeys = (
  body: Record<string, unknown>,
  path: string,
  keys: readonly string[],
) => {
  const unknown = Object.keys(body).find((key) => !keys.includes(key));
  if (unknown !== undefined) throw invalidField("validation/unknown-field", path, body, unknown);
};

const checkProcessingOptions = (value: unknown, path: string) => {
  if (value == null) return;
  if (!isPlainObject(value)) throw invalidField("validation/invalid-type", path, value);
  rejectUnknownKeys(value, path, [
    "retainContent",
    "storeSensitiveMetadata",
    "detectRepeats",
    "features",
  ]);
};

const checkObject = (value: unknown, path: string): Record<string, unknown> => {
  if (!isPlainObject(value)) throw invalidField("validation/invalid-type", path, value);
  return value;
};

const checkEnum = (value: unknown, path: string, values: readonly string[]) => {
  if (typeof value !== "string" || !values.includes(value))
    throw invalidField("validation/invalid-value", path, value);
};

/** A string the schema trims, of `min` to `max` characters. */
const checkString = (value: unknown, path: string, min: number, max: number): string => {
  if (typeof value !== "string") throw invalidField("validation/invalid-type", path, value);
  const trimmed = value.trim();
  if (trimmed.length < min) throw invalidField("validation/too-small", path, trimmed);
  if (trimmed.length > max) throw invalidField("validation/too-big", path, trimmed);
  return trimmed;
};

/** The values a `select` metadata field takes: 1 to 100, each once. */
const checkAllowedValues = (value: unknown, path: string): string[] => {
  if (!Array.isArray(value)) throw invalidField("validation/invalid-type", path, value);
  const values = value.map((item, index) => checkString(item, `${path}.${index}`, 1, 100));
  if (values.length < 1) throw invalidField("validation/too-small", path, values);
  if (values.length > 100) throw invalidField("validation/too-big", path, values);
  if (new Set(values).size !== values.length)
    throw invalidField("validation/invalid-value", path, values);
  return values;
};

/** An ID with the `prefix` of what it names. */
const checkId = (value: unknown, prefix: IdPrefix, path: string) => {
  if (typeof value !== "string") throw invalidField("validation/invalid-type", path, value);
  if (!isId(value, prefix)) throw invalidField("validation/invalid-format", path, value);
};

/** A boolean field a body may leave out. */
const checkOptionalBoolean = (body: Record<string, unknown>, path: string): boolean | undefined => {
  const value = body[path];
  if (value !== undefined && typeof value !== "boolean")
    throw invalidField("validation/invalid-type", path, value);
  return value;
};

/** An integer field of `min` to `max`. */
const checkInteger = (value: unknown, path: string, min: number, max: number): number => {
  if (!Number.isInteger(value)) throw invalidField("validation/invalid-type", path, value);
  const number = value as number;
  if (number < min) throw invalidField("validation/too-small", path, number);
  if (number > max) throw invalidField("validation/too-big", path, number);
  return number;
};

/** A project's origins: up to 20, each trimmed and lowercased, a scheme and host with no path. */
const checkProjectOrigins = (origins: unknown, basePath = "settings.origins"): string[] => {
  if (!Array.isArray(origins)) throw invalidField("validation/invalid-type", basePath, origins);
  const checked = origins.map((origin, index) => {
    const path = `${basePath}.${index}`;
    if (typeof origin !== "string") throw invalidField("validation/invalid-type", path, origin);
    const normalized = origin.trim().toLowerCase();
    if (normalized.length > SITE_ORIGIN_MAX_LENGTH)
      throw invalidField("validation/too-big", path, normalized);
    // ProjectPlatformSettings.ts: a loopback host takes any port with `:*`; web-view apps send their own scheme.
    if (
      !/^(?:https?:\/\/(?:[a-z0-9.-]+(?::\d{1,5})?|(?:localhost|127\.0\.0\.1):\*)|(?:capacitor|ionic|tauri):\/\/[a-z0-9.-]+)$/.test(
        normalized,
      )
    )
      throw invalidField("validation/invalid-format", path, normalized);
    return normalized;
  });
  if (checked.length > PROJECT_ORIGINS_MAX)
    throw invalidField("validation/too-big", basePath, origins);
  return checked;
};

/**
 * A custom domain's hostname, trimmed and lowercased: a subdomain of up to 253 characters that
 * isn't one of CalmLens's own.
 */
const checkDomainHostname = (hostname: unknown): string => {
  if (typeof hostname !== "string")
    throw invalidField("validation/invalid-type", "hostname", hostname);
  const normalized = hostname.trim().toLowerCase();
  if (normalized.length > DOMAIN_HOSTNAME_MAX_LENGTH)
    throw invalidField("validation/too-big", "hostname", normalized);
  if (!DOMAIN_HOSTNAME_PATTERN.test(normalized))
    throw invalidField("validation/invalid-format", "hostname", normalized);
  if (isCalmLensHostname(normalized))
    throw invalidField("validation/invalid-value", "hostname", normalized);
  return normalized;
};

/** An http or https URL of up to 2,048 characters, or `null`. */
const checkHttpUrl = (url: unknown, path: string): string | null => {
  if (url === null) return null;
  if (typeof url !== "string") throw invalidField("validation/invalid-type", path, url);
  const trimmed = url.trim();
  if (trimmed.length > HTTP_URL_MAX_LENGTH) throw invalidField("validation/too-big", path, trimmed);
  if (!/^https?:\/\//.test(trimmed)) throw invalidField("validation/invalid-format", path, trimmed);
  return trimmed;
};

/** A thread title of up to 300 characters, or `null`. */
const checkThreadTitle = (title: unknown, path: string): string | null =>
  title === null ? null : checkString(title, path, 0, THREAD_TITLE_MAX_LENGTH);

/** An author ID, kept as given. */
const checkAuthorId = (value: unknown, path: string): string => {
  if (typeof value !== "string") throw invalidField("validation/invalid-type", path, value);
  if (value.length < 1) throw invalidField("validation/too-small", path, value);
  if (value.length > AUTHOR_ID_MAX_LENGTH) throw invalidField("validation/too-big", path, value);
  return value;
};

/** A private thread's members: up to 100 author IDs, each listed once, and at least `min`. */
const checkThreadMembers = (members: unknown, min: 0 | 1): string[] => {
  if (!Array.isArray(members)) throw invalidField("validation/invalid-type", "members", members);
  const ids = members.map((member, index) => checkAuthorId(member, `members.${index}`));
  if (ids.length < min) throw invalidField("validation/too-small", "members", members);
  if (ids.length > PRIVATE_THREAD_MAX_MEMBERS)
    throw invalidField("validation/too-big", "members", members);
  if (new Set(ids).size !== ids.length)
    throw invalidField("validation/invalid-value", "members", members);
  return ids;
};

/**
 * Discussion settings to change, as DISCUSSION_SETTINGS_UPDATE_SCHEMA reads them: every key optional,
 * `signIn` a whole object of its own. `undefined` when left out.
 */
const checkDiscussionSettings = (
  value: unknown,
  path: string,
): Partial<DiscussionSettings> | undefined => {
  if (value === undefined) return undefined;
  const settings = checkObject(value, path);
  rejectUnknownKeys(settings, path, Object.keys(DEFAULT_DISCUSSION_SETTINGS));
  for (const key of DISCUSSION_SETTING_BOOLEANS) {
    if (settings[key] !== undefined && typeof settings[key] !== "boolean")
      throw invalidField("validation/invalid-type", `${path}.${key}`, settings[key]);
  }
  if (settings.signIn !== undefined) {
    const signIn = checkObject(settings.signIn, `${path}.signIn`);
    rejectUnknownKeys(signIn, `${path}.signIn`, ["sso", "email"]);
    for (const key of ["sso", "email"]) {
      if (typeof signIn[key] !== "boolean")
        throw invalidField("validation/invalid-type", `${path}.signIn.${key}`, signIn[key]);
    }
  }
  if (settings.premoderation !== undefined)
    checkEnum(settings.premoderation, `${path}.premoderation`, DISCUSSION_PREMODERATIONS);
  if (settings.newAuthorPosts !== undefined)
    checkInteger(settings.newAuthorPosts, `${path}.newAuthorPosts`, 1, 50);
  if (settings.sort !== undefined) checkEnum(settings.sort, `${path}.sort`, DISCUSSION_SORTS);
  if (settings.closeAfterDays !== undefined && settings.closeAfterDays !== null)
    checkInteger(settings.closeAfterDays, `${path}.closeAfterDays`, 1, 3650);
  return settings as Partial<DiscussionSettings>;
};

/** Theme values to change, as SITE_THEME_UPDATE_SCHEMA reads them; `undefined` when left out. */
const checkSiteTheme = (value: unknown, path: string): Partial<SiteTheme> | undefined => {
  if (value === undefined) return undefined;
  const theme = checkObject(value, path);
  rejectUnknownKeys(theme, path, Object.keys(DEFAULT_SITE_THEME));
  if (theme.colorScheme !== undefined)
    checkEnum(theme.colorScheme, `${path}.colorScheme`, ["auto", "light", "dark"]);
  // A palette given is a whole palette: both colours, each a hex colour or `null`.
  for (const scheme of ["light", "dark"] as const) {
    if (theme[scheme] === undefined) continue;
    const palette = checkObject(theme[scheme], `${path}.${scheme}`);
    rejectUnknownKeys(palette, `${path}.${scheme}`, SITE_THEME_COLORS);
    for (const key of SITE_THEME_COLORS) {
      const color = palette[key];
      if (color === null) continue;
      if (typeof color !== "string")
        throw invalidField("validation/invalid-type", `${path}.${scheme}.${key}`, color);
      if (!/^#[0-9a-fA-F]{6}$/.test(color.trim()))
        throw invalidField("validation/invalid-format", `${path}.${scheme}.${key}`, color.trim());
      palette[key] = color.trim();
    }
  }
  if (theme.radius !== undefined && theme.radius !== null)
    checkInteger(theme.radius, `${path}.radius`, 0, 24);
  if (theme.fontFamily !== undefined && theme.fontFamily !== null) {
    // The API also refuses a family missing from Google Fonts; the mock takes any name.
    theme.fontFamily = checkString(theme.fontFamily, `${path}.fontFamily`, 1, 100);
  }
  return theme as Partial<SiteTheme>;
};

/** An optional source ID: a string of 1 to 256 characters, or `null` or left out. */
const checkOptionalSourceId = (value: unknown, path: string): string | null =>
  value === undefined || value === null ? null : checkSourceId(value, path);

const checkSourceId = (value: unknown, path: string): string => {
  if (typeof value !== "string") throw invalidField("validation/invalid-type", path, value);
  if (value.length < 1) throw invalidField("validation/too-small", path, value);
  if (value.length > IMPORT_ID_MAX_LENGTH) throw invalidField("validation/too-big", path, value);
  return value;
};

/** An import's lines, as DISCUSSION_IMPORT_BODY_SCHEMA reads them: 1 to 1,000. */
/** The earliest time an imported post may have (DISCUSSION_IMPORT_EARLIEST_CREATED_AT): 1990. */
const DISCUSSION_IMPORT_EARLIEST_CREATED_AT = Date.UTC(1990, 0, 1);
/** How far ahead of the clock an imported post's time may be (DISCUSSION_IMPORT_CLOCK_SKEW_MS). */
const DISCUSSION_IMPORT_CLOCK_SKEW_MS = 24 * 60 * 60 * 1000;

const checkImportLines = (lines: unknown, now: number): MockImportLine[] => {
  if (!Array.isArray(lines)) throw invalidField("validation/invalid-type", "posts", lines);
  if (lines.length < 1) throw invalidField("validation/too-small", "posts", lines);
  if (lines.length > DISCUSSION_IMPORT_MAX_LINES)
    throw invalidField("validation/too-big", "posts", lines);
  return lines.map((value, index): MockImportLine => {
    const path = `posts.${index}`;
    const line = checkObject(value, path);
    rejectUnknownKeys(line, path, [
      "id",
      "parentId",
      "thread",
      "author",
      "body",
      "title",
      "rating",
      "verified",
      "attachments",
      "createdAt",
      "status",
    ]);
    const id = checkSourceId(line.id, `${path}.id`);
    // The mock fetches and moderates no attachments, so it only checks them.
    if (line.attachments !== undefined) {
      if (!Array.isArray(line.attachments))
        throw invalidField("validation/invalid-type", `${path}.attachments`, line.attachments);
      if (line.attachments.length > POST_ATTACHMENTS_MAX)
        throw invalidField("validation/too-big", `${path}.attachments`, line.attachments);
      line.attachments.forEach((attachment: unknown, at: number) => {
        const entry = checkObject(attachment, `${path}.attachments.${at}`);
        rejectUnknownKeys(entry, `${path}.attachments.${at}`, ["url"]);
        if (entry.url === undefined || entry.url === null)
          throw invalidField("validation/invalid-type", `${path}.attachments.${at}.url`, entry.url);
        checkHttpUrl(entry.url, `${path}.attachments.${at}.url`);
      });
    }
    const parentId = checkOptionalSourceId(line.parentId, `${path}.parentId`);
    const thread = checkObject(line.thread, `${path}.thread`);
    rejectUnknownKeys(thread, `${path}.thread`, ["namespace", "key", "url", "title", "status"]);
    const key = checkString(thread.key, `${path}.thread.key`, 1, THREAD_KEY_MAX_LENGTH);
    const url = thread.url === undefined ? null : checkHttpUrl(thread.url, `${path}.thread.url`);
    const title =
      thread.title === undefined ? null : checkThreadTitle(thread.title, `${path}.thread.title`);
    if (thread.status !== undefined) {
      checkEnum(thread.status, `${path}.thread.status`, ["open", "closed"]);
    }
    const author = checkObject(line.author, `${path}.author`);
    rejectUnknownKeys(author, `${path}.author`, ["id", "name", "email"]);
    const authorId = checkOptionalSourceId(author.id, `${path}.author.id`);
    const name = checkString(author.name, `${path}.author.name`, 0, AUTHOR_NAME_MAX_LENGTH);
    let email: string | null = null;
    if (author.email !== undefined && author.email !== null) {
      email = checkString(author.email, `${path}.author.email`, 0, 320).trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
        throw invalidField("validation/invalid-format", `${path}.author.email`, email);
    }
    // A guest known only by their email address belongs to whoever signs in with it.
    if (!authorId && !email)
      throw invalidField("validation/invalid-value", `${path}.author.id`, author.id);
    if (typeof line.body !== "string")
      throw invalidField("validation/invalid-type", `${path}.body`, line.body);
    if (line.body.length > POST_BODY_MAX_LENGTH)
      throw invalidField("validation/too-big", `${path}.body`, line.body);
    let postTitle: string | null = null;
    if (line.title !== undefined && line.title !== null) {
      postTitle = checkString(line.title, `${path}.title`, 1, 140).trim();
    }
    let postRating: number | null = null;
    if (line.rating !== undefined) {
      if (
        !Number.isInteger(line.rating) ||
        (line.rating as number) < 1 ||
        (line.rating as number) > 5
      ) {
        throw invalidField("validation/invalid-value", `${path}.rating`, line.rating);
      }
      postRating = line.rating as number;
    }
    let verified = false;
    if (line.verified !== undefined) {
      if (typeof line.verified !== "boolean")
        throw invalidField("validation/invalid-type", `${path}.verified`, line.verified);
      verified = line.verified;
    }
    if (!Number.isInteger(line.createdAt))
      throw invalidField("validation/invalid-type", `${path}.createdAt`, line.createdAt);
    if ((line.createdAt as number) < DISCUSSION_IMPORT_EARLIEST_CREATED_AT)
      throw invalidField("validation/too-small", `${path}.createdAt`, line.createdAt);
    if ((line.createdAt as number) > now + DISCUSSION_IMPORT_CLOCK_SKEW_MS)
      throw invalidField("validation/invalid-value", `${path}.createdAt`, line.createdAt);
    const status = line.status ?? "published";
    checkEnum(status, `${path}.status`, ["published", "removed", "deleted"]);
    return {
      id,
      parentId,
      thread: {
        namespace:
          thread.namespace === undefined
            ? "default"
            : checkString(thread.namespace, `${path}.thread.namespace`, 1, 64),
        key,
        url,
        title,
        ...(thread.status !== undefined && { status: thread.status as "open" | "closed" }),
      },
      author: { id: authorId, name, email },
      body: line.body,
      title: postTitle,
      rating: postRating,
      verified,
      createdAt: line.createdAt as number,
      status: status as MockImportLine["status"],
    };
  });
};

/** The client methods that send a request, the one it is recorded under first. */
const operationsOf = (request: MockRequest): MockCalmLensOperation[] => {
  const { method, segments, query, cdn } = request;
  if (cdn) return segments[3] === "info" ? ["cdn.getAssetInfo"] : ["cdn.serve"];
  const [root] = segments;
  if (root === "projects") {
    const route = segments.slice(2).join("/");
    switch (route) {
      case "events":
        return ["events.list"];
      case "lenses":
        return method === "GET"
          ? ["lenses.list"]
          : method === "POST"
            ? ["lenses.create"]
            : ["lenses.ensure"];
      case "folders":
        return method === "GET" ? ["folders.list"] : ["folders.create"];
      case "authors":
        return ["authors.list"];
      case "theme":
      case "human-check":
        return [];
      case "discussion-imports":
        return ["discussions.import"];
      case "threads":
        return method === "GET" ? ["threads.list"] : ["threads.create"];
      case "posts":
        return ["posts.list"];
      case "domains":
        return method === "GET" ? ["domains.list"] : ["domains.create"];
      case "shared-pages":
        return method === "GET" ? ["sharedPages.list"] : ["sharedPages.create"];
      case "hash-lists":
        return method === "GET" ? ["hashLists.list"] : ["hashLists.create"];
      case "policy":
        return method === "GET" ? ["policies.retrieveAssigned"] : ["policies.assign"];
      case "uploaders":
        return method === "GET"
          ? ["uploaders.list"]
          : method === "POST"
            ? ["uploaders.create"]
            : ["uploaders.ensure"];
      case "settings":
        return method === "GET"
          ? ["projects.retrieveSettings"]
          : method === "PATCH"
            ? ["projects.updateSettings"]
            : ["projects.replaceSettings"];
      case "usage":
        return method === "GET" ? ["projects.retrieveUsage"] : [];
      case "metadata-fields":
        return method === "GET"
          ? ["metadataFields.list"]
          : method === "POST"
            ? ["metadataFields.create"]
            : ["metadataFields.ensure"];
      case "assets/search":
        return ["assets.search"];
      case "assets/batch":
        return ["assets.batch"];
      case "assets":
        if (method === "GET") return ["assets.list"];
        if (query.get("wait") === "false") return ["assets.create"];
        // A text upload is text.classify's request alone, and a file or URL upload
        // assets.classify's, so a failure queued for one never fails the other.
        return isTextUpload(request) ? ["text.classify"] : ["assets.classify"];
    }
    if (segments[2] === "assets" && segments[3] === "by-external-id" && segments.length === 5) {
      return ["assets.retrieveByExternalId"];
    }
    if (segments[2] === "metadata-fields" && segments.length === 4) {
      return method === "GET"
        ? ["metadataFields.retrieve"]
        : method === "PATCH"
          ? ["metadataFields.update"]
          : ["metadataFields.delete"];
    }
    if (segments[2] === "authors" && segments[4] === "signals" && segments.length === 5) {
      return ["authors.listSignals"];
    }
    if (segments[2] === "authors" && segments[4] === "export" && segments.length === 5)
      return ["authors.export"];
    if (segments[2] === "authors" && segments[4] === "avatar" && segments.length === 5)
      return ["authors.deleteAvatar"];
    if (segments[2] === "authors" && segments[4] === "profile" && segments.length === 5)
      return ["authors.updateProfile"];
    if (segments[2] === "authors" && segments[4] === "sessions" && segments.length === 5)
      return ["authors.endSessions"];
    if (segments[2] === "authors" && segments.length === 4) {
      return method === "GET"
        ? ["authors.retrieve"]
        : method === "PATCH"
          ? ["authors.update"]
          : ["authors.delete"];
    }
    return [];
  }
  if (root === "policies") {
    const [, policyId, policyAction] = segments;
    if (policyId === undefined) return method === "GET" ? ["policies.list"] : ["policies.create"];
    if (policyAction === "reset") return ["policies.reset"];
    if (policyAction === "upgrade") return ["policies.upgrade"];
    if (policyAction === "automatic-updates") return ["policies.setAutomaticUpdates"];
    return method === "GET"
      ? ["policies.retrieve"]
      : method === "PATCH"
        ? ["policies.update"]
        : ["policies.delete"];
  }
  if (root === "domains" && segments.length === 2) {
    return method === "GET"
      ? ["domains.retrieve"]
      : method === "PATCH"
        ? ["domains.update"]
        : ["domains.delete"];
  }
  if (root === "shared-pages" && segments.length === 2) {
    return method === "GET"
      ? ["sharedPages.retrieve"]
      : method === "PATCH"
        ? ["sharedPages.update"]
        : ["sharedPages.delete"];
  }
  if (root === "lenses" && segments[1] !== undefined) {
    return method === "GET"
      ? ["lenses.retrieve"]
      : method === "PATCH"
        ? ["lenses.update"]
        : ["lenses.delete"];
  }
  if (root === "uploaders" && segments.length === 2) {
    return method === "GET"
      ? ["uploaders.retrieve"]
      : method === "PATCH"
        ? ["uploaders.update"]
        : ["uploaders.delete"];
  }
  if (root === "uploaders") {
    // App clients: `/uploaders/:id/assets[/:assetId[/parts]]`.
    if (segments[3] === undefined) {
      return [query.get("wait") === "false" ? "assets.create" : "assets.classify"];
    }
    return segments[4] === "parts" ? ["assets.uploadPart"] : ["assets.retrieve"];
  }
  const id = segments[1];
  const action = segments[2];
  if (root === "folders" && id !== undefined) {
    if (action === "move") return ["folders.move"];
    return method === "GET"
      ? ["folders.retrieve"]
      : method === "PATCH"
        ? ["folders.update"]
        : ["folders.delete"];
  }
  if (root === "hash-lists" && id !== undefined) {
    if (action === "entries") {
      if (segments[3] !== undefined && method === "DELETE") return ["hashLists.removeEntry"];
      return method === "GET" ? ["hashLists.listEntries"] : ["hashLists.addEntry"];
    }
    return method === "GET"
      ? ["hashLists.retrieve"]
      : method === "PATCH"
        ? ["hashLists.update"]
        : ["hashLists.delete"];
  }
  if (root === "threads" && id !== undefined)
    return method === "GET"
      ? ["threads.retrieve"]
      : method === "PATCH"
        ? ["threads.update"]
        : ["threads.delete"];
  if (root === "posts" && action === "decisions") return ["posts.decide"];
  if (root === "posts" && id !== undefined)
    return method === "GET" ? ["posts.retrieve"] : ["posts.update"];
  if (root !== "assets" || id === undefined) return [];
  switch (action) {
    case undefined:
      return method === "GET"
        ? ["assets.retrieve", "assets.waitForDecision", "events.retrieveAsset"]
        : method === "PATCH"
          ? ["assets.update"]
          : ["assets.delete"];
    case "content":
      return ["assets.removeContent"];
    case "restore":
      return ["assets.restore"];
    case "rollback":
      return ["assets.rollback"];
    case "versions":
      return ["assets.listVersions"];
    case "timeline":
      return ["assets.listTimeline"];
    case "children":
      return ["assets.listChildren"];
    case "similar":
      return ["assets.findSimilar"];
    case "parts":
      return ["assets.uploadPart"];
    case "move":
      return ["assets.move"];
    case "classify-features":
      return ["assets.classifyFeatures"];
    case "retry":
      return ["assets.retry"];
    case "complete":
      return ["assets.completeBundle"];
    case "decisions":
      return ["assets.decide"];
    case "review-requests":
      return ["assets.requestReview"];
  }
  return [];
};

/**
 * Like the API, every write (POST, PUT, PATCH and DELETE) runs under its `Idempotency-Key`: a retry
 * with the same key replays the first response. Reads ignore the header.
 */
const IDEMPOTENT_METHODS: readonly string[] = ["POST", "PUT", "PATCH", "DELETE"];

/** A plain-text upload: the SDKs send text as a JSON body with `content.plainText`. */
const isTextUpload = (request: MockRequest) => {
  if (request.headers.get("x-calmlens-upload")) return false;
  try {
    const body = JSON.parse(new TextDecoder().decode(request.bytes));
    return typeof body?.content?.plainText === "string";
  } catch {
    return false;
  }
};

/**
 * Like the API (`classifiesInBackground`): audio, video, documents, websites and plain text over
 * 4 MiB are always moderated in the background, even when the caller waits.
 */
const classifiesInBackground = (asset: Asset): boolean =>
  asset.type === "audio" ||
  asset.type === "video" ||
  asset.type === "multimedia-document" ||
  asset.type === "website" ||
  (asset.type === "plaintext-document" && (asset.content.sizeInBytes ?? 0) > 4 * 1024 * 1024);

/** Like the API: a new folder is 201 Created, a queued batch 202 Accepted, everything else 200. */
const SUCCESS_STATUS: Partial<Record<MockCalmLensOperation, number>> = {
  "folders.create": 201,
  "hashLists.create": 201,
  "domains.create": 201,
  "sharedPages.create": 201,
  "policies.create": 201,
  "uploaders.create": 201,
  "metadataFields.create": 201,
  "assets.batch": 202,
};

const decodeSegment = (segment: string) => {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
};

/** The upload fields of a create request, from its JSON body or its upload form's options. */
interface UploadFields {
  name: string;
  processingOptions?: ProcessingOptions;
  visibility?: Asset["visibility"];
  metadata?: Asset["metadata"];
  tags?: Asset["tags"];
  altText?: Asset["altText"];
  authorId?: string;
  context?: ModerationContext;
  externalId?: string;
  /** Upload a new version of the asset holding `externalId` (`resolveOverwriteExternalId`). */
  overwrite?: unknown;
  /** Return the asset holding `externalId`, instead of a refusal. */
  returnExisting?: unknown;
  /** `bundle` creates an open bundle, which has no content of its own. */
  type?: unknown;
  /** The open bundle this upload joins as a sub-asset. */
  parentId?: string | null;
  externalUrl?: string;
  folderId?: string;
  /** The folder by its path, made with `createIfMissing`, instead of `folderId`. */
  folder?: { path: string; createIfMissing?: boolean } | null;
  uploaderId?: string;
  /** The policy chosen for this upload, instead of the uploader's and the project's. */
  policyId?: string;
  /** Whether a reviewer must decide the upload before what it holds shows. */
  reviewHold?: boolean;
  /** The website to fetch, for URL submissions. */
  url?: string;
  contentType?: string;
  bytes?: Uint8Array<ArrayBuffer>;
  /** A first part's number and whether it is the last, the declared total and its own size. */
  part?: { partNumber: number; isFinal: boolean; totalSizeInBytes?: number; sizeInBytes?: number };
  /** The checksums a file or first part is sent with, and whether later parts come in any order. */
  sha256?: string;
  totalSha256?: string;
  parallelParts?: boolean;
}

/** An unfinished multipart upload: what its start declared, and the parts it has. */
interface OpenUpload {
  queue: boolean;
  totalSizeInBytes?: number;
  totalSha256?: string;
  /** The size of every part but the last, for an upload started with `parallelParts`. */
  parallelPartSize?: number;
  parts: Map<number, { sizeInBytes: number; sha256: string | null }>;
}

/** How long an unfinished upload takes parts. The mock reports it, but keeps its uploads open. */
const UPLOAD_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;

/** A checksum the query sends as `name`, in lower case. */
const sentSha256 = (query: URLSearchParams, name: string): string | undefined => {
  const value = query.get(name);
  if (value === null) return undefined;
  if (!/^[0-9a-f]{64}$/i.test(value)) throw invalidField("validation/invalid-format", name, value);
  return value.toLowerCase();
};

/** Refuses bytes that don't have the checksum sent with them, when one was. */
const checkSha256 = async (
  bytes: Uint8Array,
  expected: string | undefined,
  scope: "part" | "file",
): Promise<void> => {
  if (expected === undefined) return;
  const received = await sha256Hex(bytes);
  if (received !== expected) {
    throw fail(API_ERROR_CODES.UPLOAD_CHECKSUM_MISMATCH, {
      details: { scope, expected, received },
    });
  }
};

const createMonotonicClock = () => {
  let last = 0;
  return () => {
    last = Math.max(Date.now(), last + 1);
    return last;
  };
};

export { createMonotonicClock };

/** The author rule's defaults (`DEFAULT_AUTHOR_RULES`). */
const DEFAULT_AUTHOR_RULES = {
  enabled: false,
  strikes: 3,
  windowDays: 30,
  status: "watched",
  durationDays: 7,
};

/** The bot and spam signals' defaults (`DEFAULT_AUTHOR_SIGNAL_RULES`). */
const DEFAULT_AUTHOR_SIGNALS = {
  velocity: { enabled: false, uploads: 30, windowMinutes: 10, effect: "watch", durationDays: 1 },
  repetition: {
    enabled: true,
    copies: 5,
    windowHours: 24,
    acrossAuthors: false,
    effect: "watch",
    durationDays: 7,
  },
};

/**
 * The in-memory CalmLens API and CDN one or more mock clients share: storage, events, lenses,
 * idempotency keys, uploaders, the API key's grants, queued failures and recorded requests.
 */
export class MockCalmLensApi {
  readonly projectId: string;
  readonly apiKey: string;
  readonly databaseStorage: MockDatabaseStorage;
  readonly imageStorage: MockImageStorage;
  readonly createId: (prefix: IdPrefix) => string;
  readonly now: () => number;
  grants: PermissionGrant[];
  readonly calls: Array<{ call: MockCalmLensCall; operations: MockCalmLensOperation[] }> = [];
  private readonly options: MockCalmLensApiOptions;
  /** The CDN base URL of the client that sent the latest request, for attachments' URLs. */
  private cdnBaseUrl = "";
  private readonly lenses = new Map<string, Lens>();
  /** The upload under way for each external ID. */
  private readonly externalIdUploads = new Map<string, Promise<Asset>>();
  private readonly eventFeed: TypedEvent[] = [];
  /** The nonces of the signed upload tokens that created an asset: each token uploads one. */
  private readonly usedUploadTokens = new Set<string>();
  /** Each asset's latest `resource.sequence`, which the API keeps on the asset row. */
  private readonly assetEventSequences = new Map<string, number>();
  /** The processing options each asset was uploaded with, which the API keeps but doesn't return. */
  private readonly processingOptions = new Map<string, ProcessingOptions>();
  /** Each asset's automated decision, the first entry of its history. */
  private readonly automatedDecisions = new Map<string, HistoryEntry>();
  /** What each open multipart upload was started with, as the API saves it. */
  private readonly openUploads = new Map<string, OpenUpload>();
  /** The latest part of each open upload, which the next one waits for. */
  private readonly partTurns = new Map<string, Promise<unknown>>();
  private readonly idempotentResults = new Map<
    string,
    { fingerprint: string; status: number; body: string }
  >();
  /** Queued failures, oldest first; `remaining` is how many more requests each fails. */
  private readonly pendingFailures: Array<
    { failure: MockRequestFailure; remaining: number } & Omit<MockFailureOptions, "times">
  > = [];
  /** Each served URL's content, by its normalized URL (see `serveUrl`). */
  private readonly servedUrls = new Map<string, { bytes: Uint8Array<ArrayBuffer>; type: string }>();
  /** Perceptual hashes declared with `setPerceptualHash`, with the image bytes they stand for. */
  private readonly perceptualHashes: { bytes: Uint8Array; hash: string; quality: number }[] = [];
  /** The review the queue holds for each asset waiting for one, by asset ID. */
  private readonly pendingReviews = new Map<string, AssetReviewRequest>();
  /**
   * Reviews of assets reported before their decision, by asset ID: no queue item and no
   * `pendingReview` yet; the review joins the queue once the decision lands.
   */
  private readonly reportsBeforeDecision = new Map<string, AssetReviewRequest>();
  /** Reports that just joined the queue, whose `asset.review-requested` follows the decision's events. */
  private readonly reportsJoiningQueue = new Map<string, AssetReviewRequest>();
  private requestCount = 0;
  /** Time the clients have spent waiting: mock waits advance it instead of sleeping. */
  useTimers = false;
  /** Decides queued work before answering each request (`mockOptions.completeProcessing`). */
  completesProcessing = false;
  waitedMs = 0;

  constructor(options: MockCalmLensApiOptions) {
    this.options = options;
    this.projectId = options.projectId;
    this.apiKey = options.apiKey;
    this.grants = options.grants;
    this.databaseStorage = options.databaseStorage;
    this.imageStorage = options.imageStorage;
    this.createId = options.createId;
    this.now = options.now;
  }

  /**
   * Queues a failure for the next request, or the next one `operation` sends, or for that many
   * with `times`; `failRequests` passes `Infinity`, which fails every one until `clearFailures`.
   */
  failNextRequest(failure: MockRequestFailure, options: MockFailureOptions = {}): void {
    const { times = 1, ...rest } = options;
    if (times !== Number.POSITIVE_INFINITY && !(Number.isSafeInteger(times) && times >= 1)) {
      throw invalidArgument("times must be a positive whole number");
    }
    if (
      options.operation !== undefined &&
      !(MOCK_OPERATIONS as readonly string[]).includes(options.operation)
    ) {
      throw invalidArgument(`${options.operation} is not a client method that sends requests`);
    }
    const isApiError = typeof failure === "string" && failure in API_ERROR_DEFINITIONS;
    if (!isApiError && (options.details !== undefined || options.retryAfter !== undefined)) {
      throw invalidArgument("details and retryAfter apply only to an API error code");
    }
    if (
      options.retryAfter !== undefined &&
      !(Number.isInteger(options.retryAfter) && options.retryAfter >= 0)
    ) {
      throw invalidArgument("retryAfter must be a whole number of seconds");
    }
    this.pendingFailures.push({ failure, remaining: times, ...rest });
  }

  /** Drops every queued failure, so requests reach the API again. */
  clearFailures(): void {
    this.pendingFailures.length = 0;
  }

  /**
   * Makes a URL answer with `content` and its `type` when a URL upload fetches it, as a project
   * would. Registering a URL again replaces its content.
   */
  serveUrl(url: string, { content, type }: MockServedUrl): void {
    let key: string;
    try {
      key = new URL(url).href;
    } catch {
      throw invalidArgument("url must be an absolute URL");
    }
    if (typeof type !== "string" || !type.trim()) {
      throw invalidArgument("type must be a content type, such as image/png");
    }
    const bytes =
      typeof content === "string"
        ? new TextEncoder().encode(content)
        : content instanceof ArrayBuffer
          ? new Uint8Array(content.slice(0))
          : content instanceof Uint8Array
            ? new Uint8Array(content)
            : undefined;
    if (!bytes) throw invalidArgument("content must be bytes or a string");
    this.servedUrls.set(key, { bytes: bytes as Uint8Array<ArrayBuffer>, type: type.trim() });
  }

  /**
   * Makes an image upload of exactly `content` hash as `hash` (64 hexadecimal characters, a PDQ
   * hash) with `quality`, instead of the SHA-256 of its bytes.
   */
  setPerceptualHash(content: unknown, hash: unknown, quality: unknown = 100): void {
    const bytes =
      typeof content === "string"
        ? new TextEncoder().encode(content)
        : content instanceof ArrayBuffer
          ? new Uint8Array(content.slice(0))
          : content instanceof Uint8Array
            ? new Uint8Array(content)
            : undefined;
    if (!bytes) throw invalidArgument("content must be bytes or a string");
    if (typeof hash !== "string" || !/^[0-9a-f]{64}$/i.test(hash.trim())) {
      throw invalidArgument("hash must be a PDQ hash of 64 hexadecimal characters");
    }
    if (typeof quality !== "number" || !Number.isInteger(quality) || quality < 0 || quality > 100) {
      throw invalidArgument("quality must be a whole number from 0 to 100");
    }
    const declared = { bytes, hash: hash.trim().toLowerCase(), quality };
    const index = this.perceptualHashes.findIndex((known) => sameBytes(known.bytes, bytes));
    if (index === -1) this.perceptualHashes.push(declared);
    else this.perceptualHashes[index] = declared;
  }

  /** A `fetch` that answers a client's requests from memory; app clients pass their session. */
  createFetch(endpoints: () => MockEndpoints, session?: MockAppSession): typeof fetch {
    return ((input: RequestInfo | URL, init?: RequestInit) =>
      this.handle(input, init, endpoints(), session)) as typeof fetch;
  }

  // ---- Mock helpers ------------------------------------------------------------------------

  /**
   * Adds an event to the feed `events.list` reads, as if CalmLens had recorded it, and returns
   * the stored event.
   */
  async enqueueEvent(input: MockEventInput): Promise<TypedEvent> {
    const asset = input.assetId ? await this.databaseStorage.getAsset(input.assetId) : undefined;
    return this.pushEvent(input, asset?.externalId ?? null);
  }

  /** Adds an event to the feed, filling the fields the API always sets. */
  private pushEvent(
    { assetId, ...input }: MockEventInput,
    externalId: string | null = null,
    resource?: TypedEvent["resource"],
  ): TypedEvent {
    const now = this.now();
    // Like the API: each event about an asset takes the asset's next number; others have none.
    const sequence = assetId ? (this.assetEventSequences.get(assetId) ?? 0) + 1 : null;
    if (assetId && sequence !== null) this.assetEventSequences.set(assetId, sequence);
    if (assetId && this.postsByAsset.has(assetId)) this.changedPostAssets.add(assetId);
    const event = {
      id: this.createId("evt"),
      projectId: this.projectId,
      severity: "low",
      title: input.type,
      description: null,
      // The mock's API key, unless the event names someone else.
      actor: MOCK_API_KEY_ACTOR,
      facts: [],
      createdAt: now,
      ...input,
      resource:
        resource ??
        (assetId && sequence !== null
          ? { kind: "asset", id: assetId, externalId, sequence }
          : null),
    } as TypedEvent;
    this.eventFeed.push(event);
    return event;
  }

  /** The `resource.sequence` of the latest event about an asset, or 0 before its first. */
  private eventSequenceOf(assetId: string): number {
    return this.assetEventSequences.get(assetId) ?? 0;
  }

  /**
   * A copy of a stored asset as the API returns it, with its `sequence` as it is now. The
   * mock keeps each asset's sequence itself rather than in `databaseStorage`, whose
   * implementations needn't know about it, so every asset leaving the mock passes through here
   * or `publishAssets`.
   */
  private toPublished(asset: Asset): Asset {
    return this.withHistory({
      ...structuredClone(asset),
      sequence: this.eventSequenceOf(asset.id),
    });
  }

  /**
   * The asset with its history as the API returns it (shared/Asset.ts `getAssetHistory`): the
   * automated decision first, built from the moderation that made it, then the stored entries, in
   * time order.
   */
  private withHistory(asset: Asset): Asset {
    const moderated = this.automatedDecisions.get(asset.id);
    const stored = asset.classification.moderation.history ?? [];
    if (!moderated) return asset;
    const history = [moderated, ...stored].sort((left, right) => left.at - right.at);
    return {
      ...asset,
      classification: {
        ...asset.classification,
        moderation: { ...asset.classification.moderation, history },
      },
    };
  }

  /** Appends `entries` to a stored asset's history. */
  private appendHistory(asset: Asset, entries: HistoryEntry[]): Asset {
    return {
      ...asset,
      classification: {
        ...asset.classification,
        moderation: {
          ...asset.classification.moderation,
          history: [...(asset.classification.moderation.history ?? []), ...entries],
        },
      },
    };
  }

  /**
   * A `JSON.stringify` replacer that gives every asset in a response body, at any depth (such as
   * a page's items or a search result's `asset`), its current `sequence`.
   */
  private readonly publishAssets = (_key: string, value: unknown): unknown =>
    isStoredAsset(value)
      ? this.withHistory({ ...value, sequence: this.eventSequenceOf(value.id) })
      : value;

  /** Applies a reviewer's decision to a stored asset (see `MockCalmLensServerClient.decide`). */
  async decide(assetId: string, decision: MockReviewDecision): Promise<Asset> {
    if (!REVIEW_DECISIONS.includes(decision)) {
      throw invalidArgument(`decision must be one of ${REVIEW_DECISIONS.join(", ")}`);
    }
    let asset: Asset;
    try {
      // A test's own control, like the review queue, still reaches an asset in the trash.
      asset = await this.findOwnAsset(assetId, { includeTrashed: true });
    } catch (failure) {
      throw this.toError(failure);
    }
    const waiting = this.pendingReviewOf(asset);
    if (!waiting) {
      const decided = await this.recordDecision(asset, decision);
      await this.syncPosts();
      return this.toPublished(decided);
    }
    // Like the review queue (HumanReviewApi.ts): agreeing with the asset's decision, or deciding
    // one still undecided, only records the review; a purge or a changed decision applies. Either
    // way the review is complete.
    const status = asset.classification.moderation.decision;
    const applied = decision === "purged" || (status !== null && decision !== status);
    const stored = applied
      ? await this.recordDecision(asset, decision)
      : await this.databaseStorage.updateAsset(
          this.appendHistory(
            {
              ...asset,
              classification: {
                ...asset.classification,
                moderation: { ...asset.classification.moderation, pendingReview: null },
              },
            },
            [
              {
                type: "decided",
                at: this.now(),
                actor: MOCK_REVIEWER_HISTORY_ACTOR,
                decision,
                previousDecision: status,
                applied: false,
                note: null,
                categories: [],
                reviewId: waiting.id,
                appealId: null,
              } as HistoryEntry,
            ],
          ),
        );
    this.pendingReviews.delete(asset.id);
    this.recordReviewCompleted(
      stored,
      waiting.id,
      { decision, applied, note: null, categories: [] },
      "reviewer",
    );
    await this.syncPosts();
    return this.toPublished(stored);
  }

  /**
   * Finishes processing a pending asset as the pipeline would (see
   * `MockCalmLensServerClient.completeProcessing`): with `decision`, or else what `moderate`
   * returns for the `complete` trigger.
   */
  async completeProcessing(
    assetId: string,
    decision?: MockAssetOutcome | MockDecision,
  ): Promise<Asset> {
    let asset: Asset;
    try {
      // A test's own control, like the review queue, still reaches an asset in the trash.
      asset = await this.findOwnAsset(assetId, { includeTrashed: true });
    } catch (failure) {
      throw this.toError(failure);
    }
    if (asset.classification.status !== "processing") {
      throw invalidArgument(`asset ${assetId} isn't processing`);
    }
    const settled = decision === undefined ? undefined : toDecision(decision);
    if (settled === undefined && asset.type === "bundle") {
      await this.completeBundleChildren(asset);
    }
    const completed = await this.moderateStored(asset, "complete", settled);
    await this.syncPosts();
    return this.toPublished(completed);
  }

  /**
   * Finishes processing every uploaded asset still processing, as `completeProcessing` would, for
   * `mockOptions.completeProcessing`. Decides child assets before parent bundles so bundles
   * aggregate their children's settled decisions.
   */
  private async completeQueued(): Promise<void> {
    const queued = (await this.databaseStorage.listAssets(this.projectId))
      .filter(
        (asset) =>
          asset.classification.status === "processing" && asset.upload.status === "completed",
      )
      .sort(
        (a, b) =>
          Number(a.type === "bundle") - Number(b.type === "bundle") ||
          a.createdAt - b.createdAt ||
          (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
      );
    for (const asset of queued) {
      await this.moderateStored(asset, "complete");
    }
  }

  /**
   * `POST /assets/:assetId/decision`, like the API: an asset still uploading or processing can't
   * be decided, one pending moderation can only be blocked or purged, a decision must change the
   * status and purged content can only be blocked. The review is the API key's (`MOCK_API_KEY_ID`),
   * and mock API keys have no name, so the event names the reviewer "An API key".
   */
  private async decideAsset(assetId: string, body: Record<string, unknown>): Promise<Asset> {
    const { decision, note, categories, reason } = readDecision(body, REVIEW_DECISIONS);
    const asset = await this.findOwnAsset(assetId);
    if (asset.upload.status === "uploading" || asset.classification.status === "processing") {
      throw fail(API_ERROR_CODES.ASSET_PROCESSING);
    }
    const status = asset.classification.moderation.decision;
    if (decision !== "purged" && decision !== "blocked" && status === null) {
      throw fail(API_ERROR_CODES.ASSET_DECISION_NOT_ALLOWED);
    }
    const waiting = this.pendingReviewOf(asset);
    if (status === decision) {
      // Like the API: agreeing with the decision a queued review waits on settles the review,
      // leaving the decision as it is, recorded in the history and sent as
      // `asset.review-completed`.
      if (!waiting) throw fail(API_ERROR_CODES.ASSET_DECISION_UNCHANGED);
      const settled = this.appendHistory(
        {
          ...asset,
          classification: {
            ...asset.classification,
            moderation: { ...asset.classification.moderation, pendingReview: null },
          },
        },
        [
          {
            type: "decided",
            at: this.now(),
            actor: MOCK_API_KEY_HISTORY_ACTOR,
            decision,
            previousDecision: decision,
            applied: false,
            note,
            categories,
            ...(reason && { reason }),
            reviewId: waiting.id,
            appealId: null,
          } as HistoryEntry,
        ],
      );
      const stored = await this.databaseStorage.updateAsset(settled);
      this.pendingReviews.delete(asset.id);
      this.recordReviewCompleted(stored, waiting.id, {
        decision: decision as MockReviewDecision,
        applied: false,
        note,
        categories,
        reason,
      });
      return this.settleVersion(stored);
    }
    if (decision !== "purged" && decision !== "blocked" && status === "purged") {
      throw fail(API_ERROR_CODES.ASSET_CONTENT_PURGED);
    }
    const stored = await this.recordDecision(asset, decision as MockReviewDecision, {
      note,
      categories,
      reason,
      reviewId: waiting?.id ?? null,
    });
    if (waiting) {
      this.recordReviewCompleted(stored, waiting.id, {
        decision: decision as string,
        applied: true,
        note,
        categories,
        reason,
      });
    }
    return stored;
  }

  /**
   * `asset.review-completed`, like the API (ReviewCompletedEvent.ts): a reviewer in the queue or the app's own decision
   * through the API settled a queued review, confirming or changing the asset's decision.
   */
  private recordReviewCompleted(
    asset: Asset,
    reviewId: string,
    review: {
      decision: string;
      applied: boolean;
      note: string | null;
      categories: string[];
      reason?: DecisionReason;
    },
    by: "api-key" | "reviewer" = "api-key",
  ): void {
    this.pushEvent(
      {
        type: "asset.review-completed",
        severity: "low",
        assetId: asset.id,
        actor: by === "reviewer" ? MOCK_REVIEWER_ACTOR : MOCK_API_KEY_ACTOR,
        facts: [
          assetNameFact(asset),
          { key: "asset-type", value: asset.type },
          { key: "review-id", value: reviewId },
          { key: "decision", value: review.decision },
          { key: "applied-to-asset", value: review.applied },
          // The queue's reviewer has no name in the mock.
          { key: "reviewer-name", value: by === "reviewer" ? null : API_KEY_REVIEWER_NAME },
          ...(review.categories.length
            ? [{ key: "reviewer-categories", value: review.categories }]
            : []),
          ...(review.reason ? [{ key: "reason", value: review.reason }] : []),
          { key: "note", value: review.note },
        ],
      } as MockEventInput,
      asset.externalId ?? null,
    );
  }

  /**
   * Sets the reviewer's decision: the moderation status, a `decided` history entry (and
   * `content-removed` when purging) and the `asset.<status>` event (after `asset.content-removed`
   * when purging). The API's handler decides as the mock API key, with its note and categories;
   * the test hook decides as a reviewer in the queue, settling the review waiting, with neither.
   */
  private async recordDecision(
    asset: Asset,
    decision: MockReviewDecision,
    review?: {
      note: string;
      categories: string[];
      reason?: DecisionReason;
      reviewId: string | null;
    },
  ): Promise<Asset> {
    const previousDecision = asset.classification.moderation.decision;
    let decided = await this.applyOutcome(asset, decision, "requested");
    const now = this.now();
    const actor = review ? MOCK_API_KEY_HISTORY_ACTOR : MOCK_REVIEWER_HISTORY_ACTOR;
    const reviewId = review ? review.reviewId : (this.pendingReviewOf(asset)?.id ?? null);
    // Like the API: the human review queue's decision settles its review, and so does the app's own
    // decision through the API. A purge's content removal follows the decision.
    decided.classification.moderation.pendingReview = null;
    this.pendingReviews.delete(asset.id);
    this.reportsBeforeDecision.delete(asset.id);
    // Like the API, the reviewer's applied decision is the one in force: it names the categories
    // the asset is flagged for, and the automated decision stays as it was.
    const reviewed = {
      decision,
      categories: review?.categories ?? [],
      ...(review?.reason && { reason: review.reason }),
      note: review?.note ?? null,
      at: now,
      actor,
      reviewId,
      appealId: null,
    };
    decided.classification.moderation = {
      ...decided.classification.moderation,
      decidedBy: "reviewer",
      flaggedCategories: [...reviewed.categories],
      review: structuredClone(reviewed),
    } as Asset["classification"]["moderation"];
    decided = this.appendHistory(decided, [
      {
        type: "decided",
        at: now,
        actor,
        decision,
        previousDecision,
        applied: true,
        note: reviewed.note,
        categories: [...reviewed.categories],
        ...(reviewed.reason && { reason: reviewed.reason }),
        reviewId,
        appealId: null,
      } as HistoryEntry,
      ...(decision === "purged"
        ? [{ type: "content-removed", at: now, actor, reason: "policy" } as HistoryEntry]
        : []),
    ]);
    const stored = await this.databaseStorage.updateAsset(decided);
    if (decision === "purged")
      this.recordLifecycleEvent("asset.content-removed", stored, {
        actor: review ? MOCK_API_KEY_ACTOR : MOCK_REVIEWER_ACTOR,
      });
    const outcome = decisionEvent(stored, decision);
    this.pushEvent(
      {
        type: outcome.type,
        severity: outcome.severity,
        title: outcome.type,
        assetId: stored.id,
        // A decision through the API is the API key's; the test hook's is a reviewer's.
        actor: review ? MOCK_API_KEY_ACTOR : MOCK_REVIEWER_ACTOR,
        facts: [
          ...outcome.facts,
          { key: "asset-type", value: stored.type },
          {
            key: "asset-name",
            value: stored.name,
            url: `https://calmlens.com/go/asset/${stored.id}`,
          },
          ...(review ? [{ key: "reviewer-name", value: API_KEY_REVIEWER_NAME }] : []),
          ...(review?.categories.length
            ? [{ key: "reviewer-categories", value: review.categories }]
            : []),
          ...(review?.reason ? [{ key: "reason", value: review.reason }] : []),
          { key: "note", value: review?.note ?? null },
        ],
      } as MockEventInput,
      stored.externalId ?? null,
    );
    return this.settleVersion(stored);
  }

  /** The `CalmLensError` the real client throws for an API failure, for helpers that send none. */
  private toError(failure: unknown): unknown {
    if (!(failure instanceof ApiFailure)) return failure;
    const requestId = `mock-request-${++this.requestCount}`;
    return new CalmLensError(failure.code, {
      message: failure.message,
      status: failure.status,
      details: failure.details ?? {},
      requestId,
      traceId: `mock-trace-${failure.code}`,
      headers: new Headers({ "content-type": "application/json", "x-request-id": requestId }),
    });
  }

  // ---- Transport ---------------------------------------------------------------------------

  private async handle(
    input: RequestInfo | URL,
    init: RequestInit | undefined,
    endpoints: MockEndpoints,
    session: MockAppSession | undefined,
  ): Promise<Response> {
    if (init?.signal?.aborted) throw init.signal.reason;
    if (this.completesProcessing) {
      try {
        await this.completeQueued();
        await this.syncPosts();
      } catch (error) {
        throw { [MOCK_DIRECT_ERROR]: error };
      }
    }
    const started = this.elapsedMs();
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    this.cdnBaseUrl = endpoints.cdnBaseUrl;
    const cdn = url.startsWith(`${endpoints.cdnBaseUrl}/`);
    const base = cdn ? endpoints.cdnBaseUrl : endpoints.baseUrl;
    if (!url.startsWith(`${base}/`)) {
      throw new TypeError(`MockCalmLensServerClient does not serve ${url}`);
    }
    const relative = url.slice(base.length);
    const queryIndex = relative.indexOf("?");
    const path = queryIndex === -1 ? relative : relative.slice(0, queryIndex);
    const headers = new Headers(init?.headers);
    const bytes =
      init?.body === undefined || init.body === null
        ? new Uint8Array(0)
        : new Uint8Array(await new Response(init.body).arrayBuffer());
    const request: MockRequest = {
      method: (init?.method ?? "GET").toUpperCase(),
      url,
      segments: path.split("/").filter(Boolean).map(decodeSegment),
      rawSegments: path.split("/").filter(Boolean),
      query: new URLSearchParams(queryIndex === -1 ? "" : relative.slice(queryIndex + 1)),
      headers,
      bytes,
      cdn,
    };
    const operations = operationsOf(request);
    const call: MockCalmLensCall = {
      operation: operations[0] ?? ("unknown" as MockCalmLensOperation),
      method: request.method,
      url,
      path: `/${request.segments.join("/")}`,
      query: Object.fromEntries(request.query),
      headers: Object.fromEntries(headers),
      body: this.describeBody(request),
      status: undefined,
    };
    this.calls.push({ call, operations });

    const index = this.pendingFailures.findIndex(
      (pending) => pending.operation === undefined || operations.includes(pending.operation),
    );
    if (index !== -1) {
      const pending = this.pendingFailures[index]!;
      const { failure, details, retryAfter } = pending;
      if (--pending.remaining <= 0) this.pendingFailures.splice(index, 1);
      if (typeof failure === "string" && failure in API_ERROR_DEFINITIONS) {
        return this.answered(
          call,
          this.failureResponse(fail(failure as ApiErrorCode, { details }), url, retryAfter),
          started,
        );
      }
      throw this.toFailureError(failure as Exclude<MockRequestFailure, ApiErrorCode>);
    }
    let response: Response;
    try {
      response = cdn
        ? await this.serveCdn(request)
        : await this.answer(request, operations[0], session);
      await this.syncPosts();
    } catch (error) {
      throw { [MOCK_DIRECT_ERROR]: error };
    }
    return this.answered(call, response, cdn ? undefined : started);
  }

  /**
   * Records the response's status. An API response (not a CDN one) carries `Server-Timing`, as
   * the API's do, with the time the in-memory API took as its `total` on the client's clock (no
   * time passes without `useTimers`), so attempts report `serverTiming` and `clientOverheadMs` as
   * they do for live requests.
   */
  /** The clock the client times attempts with: real time with `useTimers`, else its waits. */
  private elapsedMs(): number {
    return this.useTimers ? Date.now() : this.waitedMs;
  }

  private answered(call: MockCalmLensCall, response: Response, started?: number): Response {
    call.status = response.status;
    if (started !== undefined) {
      const total = this.elapsedMs() - started;
      response.headers.set("Server-Timing", `total;dur=${total}`);
    }
    return response;
  }

  /** What `fetch` throws for a simulated network failure, as the real client reports it. */
  private toFailureError(failure: Exclude<MockRequestFailure, ApiErrorCode>): Error {
    if (failure === "transport-error") return new TypeError("Simulated network failure");
    if (failure === "timeout") {
      // A deadline the transport didn't set itself: report it as the real client would.
      const cause = new Error("The operation timed out.");
      cause.name = "TimeoutError";
      return new CalmLensError(SDK_ERROR_CODES.TIMEOUT, { message: "Request timed out", cause });
    }
    return failure;
  }

  private describeBody(request: MockRequest): unknown {
    const { bytes, headers } = request;
    if (bytes.byteLength === 0) return undefined;
    const type = headers.get("content-type") ?? "";
    if (type.startsWith("multipart/form-data")) {
      try {
        const form = readUploadForm(request);
        const file = request.query.get("contentType") ?? "";
        return {
          options: JSON.parse(form.options),
          file: file.startsWith("text/")
            ? new TextDecoder().decode(form.bytes)
            : form.bytes.slice(),
        };
      } catch {
        return bytes.slice();
      }
    }
    const text = () => new TextDecoder().decode(bytes);
    if (type === "application/json") {
      try {
        return JSON.parse(text());
      } catch {
        return text();
      }
    }
    return type.startsWith("text/") ? text() : bytes.slice();
  }

  private response(
    status: number,
    body: string | Uint8Array<ArrayBuffer> | null,
    url: string,
    headers: Record<string, string>,
    requestId = `mock-request-${++this.requestCount}`,
  ): Response {
    const response = new Response(body, {
      status,
      headers: { ...headers, "X-Request-Id": requestId },
    });
    Object.defineProperty(response, "url", { value: url });
    return response;
  }

  private jsonResponse(
    status: number,
    body: unknown,
    url: string,
    headers: Record<string, string> = {},
    requestId?: string,
  ): Response {
    return this.response(
      status,
      JSON.stringify(body),
      url,
      { "Content-Type": "application/json", ...headers },
      requestId,
    );
  }

  /** The API's error body: `{ code, message, requestId, traceId, details }`, `requestId` as in the header. */
  private failureResponse(failure: ApiFailure, url: string, retryAfter?: number): Response {
    const requestId = `mock-request-${++this.requestCount}`;
    return this.jsonResponse(
      failure.status,
      {
        code: failure.code,
        message: failure.message,
        requestId,
        traceId: `mock-trace-${failure.code}`,
        details: failure.details ?? {},
      },
      url,
      retryAfter === undefined ? {} : { "Retry-After": String(retryAfter) },
      requestId,
    );
  }

  /** Answers an API request: the API key, idempotency, then the route. */
  private async answer(
    request: MockRequest,
    operation: MockCalmLensOperation | undefined,
    session: MockAppSession | undefined,
  ): Promise<Response> {
    const { url, headers } = request;
    const isClientProjectRoute =
      request.segments[0] === "projects" &&
      (request.segments[2] === "theme" ||
        request.segments[2] === "human-check" ||
        (!headers.has("x-api-key") &&
          Boolean(headers.get("authorization")) &&
          ["assets", "folders", "assets/search"].includes(request.segments.slice(2).join("/"))));
    // These carry a client token or an author's session instead.
    const isUploaderUpload =
      request.segments[0] === "uploaders" || request.segments[0] === "discussions";
    if (!isUploaderUpload && !isClientProjectRoute && headers.get("x-api-key") !== this.apiKey) {
      return this.failureResponse(fail(API_ERROR_CODES.API_KEY_INVALID), url);
    }
    // HTTP stacks trim header values, so the API sees the key without surrounding whitespace.
    // Only writes read it.
    const key = IDEMPOTENT_METHODS.includes(request.method)
      ? headers.get("idempotency-key")?.replace(/^[\t\n\r ]+|[\t\n\r ]+$/g, "")
      : undefined;
    // Like the API, raw uploads are told apart by their query, type and length, not their bytes,
    // and an upload form by its options and query (which declares its size), not its body.
    const upload = headers.get("x-calmlens-upload");
    const contentType = headers.get("content-type");
    const isForm = !!upload && /^multipart\/form-data\b/i.test(contentType ?? "");
    let formOptions: string | undefined;
    if (isForm && request.segments.at(-1) !== "part") {
      try {
        formOptions = readUploadForm(request).options;
      } catch {
        // The route refuses it below.
      }
    }
    const fingerprint = JSON.stringify([
      request.method,
      request.segments,
      [...request.query].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
      isForm ? "multipart/form-data" : contentType,
      upload,
      isForm ? null : upload ? request.bytes.byteLength : new TextDecoder().decode(request.bytes),
      formOptions ?? null,
    ]);
    // A first part's replay-only check sends the original options with an empty file: it reads
    // the asset that key started, as it is now, and never starts an upload.
    const replayOnly = headers.get("idempotency-replay-only") === "true";
    if (
      replayOnly &&
      (key === undefined ||
        upload !== "part" ||
        !isForm ||
        request.segments.at(-1) === "part" ||
        request.query.get("partNumber") !== "1")
    ) {
      return this.failureResponse(fail(API_ERROR_CODES.VALIDATION_INVALID_REQUEST), url);
    }
    if (key !== undefined) {
      if (!isValidIdempotencyKey(key)) {
        return this.failureResponse(fail(API_ERROR_CODES.IDEMPOTENCY_INVALID_KEY), url);
      }
      const saved = this.idempotentResults.get(key);
      if (saved) {
        if (saved.fingerprint !== fingerprint) {
          return this.failureResponse(fail(API_ERROR_CODES.IDEMPOTENCY_KEY_REUSED), url);
        }
        if (replayOnly) {
          const { id } = JSON.parse(saved.body) as { id: string };
          const asset = await this.databaseStorage.getAsset(id);
          if (!asset) return this.response(204, null, url, {});
          return this.response(200, JSON.stringify(asset, this.publishAssets), url, {
            "Content-Type": "application/json",
            "Idempotent-Replayed": "true",
          });
        }
        return this.response(saved.status, saved.status === 204 ? null : saved.body, url, {
          "Content-Type": "application/json",
          "Idempotent-Replayed": "true",
        });
      }
    }
    if (replayOnly) return this.response(204, null, url, {});
    let answer: Answer;
    try {
      answer = await this.route(request, session);
    } catch (failure) {
      // A failed request frees its idempotency key, like the API.
      if (failure instanceof ValidationFailure)
        return this.failureResponse(failure.resolve(validatedOperation(operation)), url);
      if (failure instanceof ApiFailure) return this.failureResponse(failure, url);
      throw failure;
    }
    const [status, body] = answer;
    const json = JSON.stringify(body ?? {}, this.publishAssets);
    const finalStatus = operation ? (SUCCESS_STATUS[operation] ?? status) : status;
    if (key !== undefined) {
      this.idempotentResults.set(key, { fingerprint, status: finalStatus, body: json });
    }
    if (finalStatus === 204) return this.response(204, null, url, {});
    return this.response(finalStatus, json, url, { "Content-Type": "application/json" });
  }

  private async route(request: MockRequest, session?: MockAppSession): Promise<Answer> {
    const { method, segments } = request;
    const [root, id, action, ...rest] = segments;
    if (root === "discussions") return this.discussionRoute(request);
    if (root === "projects") {
      if (id !== this.projectId) throw fail(API_ERROR_CODES.API_KEY_PROJECT_MISMATCH);
      const route = segments.slice(2).join("/");
      const clientReadClaims = this.readClientReadClaims(request);
      switch (`${method} ${route}`) {
        case "POST assets":
          return [200, await this.createAsset(request)];
        case "GET assets":
          return [200, await this.listAssets(request.query, clientReadClaims)];
        case "GET assets/search":
          return [200, await this.searchAssets(request.query, clientReadClaims)];
        case "POST assets/batch":
          return [202, await this.batch(this.json(request))];
        case "GET events":
          return [200, this.listEvents(request.query)];
        case "GET folders":
          return [200, await this.listFolders(request.query, clientReadClaims)];
        case "POST folders":
          return [201, await this.createFolder(this.json(request))];
        case "GET authors":
          return [200, await this.listAuthors(request.query)];
        case "GET theme":
          return [200, this.projectTheme()];
        case "POST human-check":
          return [200, { pass: "clhp_mock", expiresAt: this.now() + 600_000 }];
        case "POST discussion-imports":
          return [200, this.importDiscussions(this.projectId, this.json(request))];
        case "GET threads":
          return [200, this.listThreads(this.projectId, request.query)];
        case "POST threads":
          return [201, this.createThread(this.projectId, this.json(request))];
        case "GET posts":
          return [200, this.listPosts(this.projectId, request.query)];
        case "GET domains":
          return [200, this.listDomains(request.query)];
        case "POST domains":
          return [201, this.createDomain(this.json(request))];
        case "GET shared-pages":
          return [200, await this.listSharedPages(request.query)];
        case "POST shared-pages":
          return [201, await this.createSharedPage(this.json(request))];
        case "GET hash-lists":
          return [200, this.listHashLists(request.query)];
        case "POST hash-lists":
          return [201, this.createHashList(this.json(request))];
        case "PUT lenses":
          return [200, this.ensureLenses(this.json(request))];
        case "GET lenses":
          return [200, this.listLenses(request.query)];
        case "POST lenses":
          return [201, this.createLens(this.json(request))];
        case "GET policy":
          return [200, this.toPolicy(this.findPolicy(this.ensurePolicies()))];
        case "PUT policy":
          return [200, this.assignPolicy(this.json(request))];
        case "GET uploaders":
          return [200, this.listUploaders(request.query)];
        case "POST uploaders":
          return [201, this.createUploader(this.json(request))];
        case "PUT uploaders":
          return [200, this.ensureUploaders(this.json(request))];
        case "GET settings":
          return [200, this.toProjectSettings()];
        case "PUT settings":
          return [200, await this.replaceProjectSettings(this.json(request))];
        case "PATCH settings":
          return [200, await this.updateProjectSettings(this.json(request))];
        case "GET usage":
          return [200, await this.toProjectUsage(request.query)];
        case "GET metadata-fields":
          return [200, this.toMetadataFields()];
        case "POST metadata-fields":
          return [201, this.createMetadataField(this.json(request))];
        case "PUT metadata-fields":
          return [200, this.ensureMetadataFields(this.json(request))];
      }
      const [, , collection, itemId, itemAction, ...more] = segments;
      if (
        collection === "assets" &&
        itemId === "by-external-id" &&
        itemAction !== undefined &&
        more.length === 0 &&
        method === "GET"
      ) {
        return [200, await this.findByExternalId(itemAction)];
      }
      if (collection === "metadata-fields" && itemId !== undefined && itemAction === undefined) {
        switch (method) {
          case "GET":
            return [200, this.getMetadataField(itemId)];
          case "PATCH":
            return [200, this.updateMetadataField(itemId, this.json(request))];
          case "DELETE":
            return [200, this.deleteMetadataField(itemId, request.query)];
        }
      }
      if (
        collection === "authors" &&
        itemId !== undefined &&
        itemAction === "signals" &&
        more.length === 0 &&
        method === "GET"
      ) {
        // The mock gives no bot or spam signals: an author it knows has none.
        const pageSize = this.integer(request.query, "pageSize", 50);
        if (pageSize < 1) throw invalidField("validation/too-small", "pageSize", pageSize);
        if (pageSize > 100) throw invalidField("validation/too-big", "pageSize", pageSize);
        this.findAuthor(itemId);
        return [200, { items: [] }];
      }
      if (collection === "authors" && itemId !== undefined && itemAction === undefined) {
        switch (method) {
          case "GET":
            return [200, await this.toAuthor(this.findAuthor(itemId))];
          case "PATCH":
            return [200, await this.updateAuthor(itemId, this.json(request))];
          case "DELETE":
            return [200, await this.deleteAuthor(itemId)];
        }
      }
      if (collection === "authors" && itemId !== undefined && more.length === 0) {
        if (itemAction === "export" && method === "GET")
          return [200, await this.exportAuthor(itemId)];
        // The mock keeps no pictures, so there is none to remove.
        if (itemAction === "avatar" && method === "DELETE")
          return [200, await this.toAuthor(this.findAuthor(itemId))];
        if (itemAction === "profile" && method === "PATCH")
          return [200, await this.updateAuthorProfile(itemId, this.json(request))];
        if (itemAction === "sessions" && method === "DELETE") {
          this.findAuthor(itemId);
          this.endAuthorSessions(itemId);
          return [200, {}];
        }
      }
    }
    if (root === "policies" && rest.length === 0) {
      if (id === undefined) {
        if (method === "GET") return [200, this.listPolicies(request.query)];
        if (method === "POST") return [201, this.createPolicy(this.json(request))];
      } else {
        switch (`${method} ${action ?? ""}`) {
          case "GET ":
            return [200, this.toPolicy(this.findPolicy(id))];
          case "PATCH ":
            return [200, this.updatePolicy(id, this.json(request))];
          case "DELETE ":
            return [200, this.deletePolicy(id)];
          case "POST reset":
            return [200, this.restorePolicy(id, "reset", this.json(request))];
          case "POST upgrade":
            return [200, this.restorePolicy(id, "upgrade", this.json(request))];
          case "PUT automatic-updates":
            return [200, this.setPolicyAutomaticUpdates(id, this.json(request))];
        }
      }
    }
    if (root === "domains" && id !== undefined && action === undefined) {
      switch (method) {
        case "GET":
          return [200, this.findDomain(id)];
        case "PATCH":
          return [200, this.updateDomain(id, this.json(request))];
        case "DELETE":
          return [200, this.deleteDomain(id)];
      }
    }
    if (root === "shared-pages" && id !== undefined && action === undefined) {
      switch (method) {
        case "GET":
          return [200, this.toSharedPage(this.findSharedPage(id))];
        case "PATCH":
          return [200, await this.updateSharedPage(id, this.json(request))];
        case "DELETE":
          return [200, this.deleteSharedPage(id)];
      }
    }
    if (root === "lenses" && id !== undefined && action === undefined) {
      switch (method) {
        case "GET":
          return [200, this.findLens(id)];
        case "PATCH":
          return [200, this.updateLens(id, this.json(request))];
        case "DELETE":
          return [200, this.deleteLens(id)];
      }
    }
    if (root === "uploaders" && id !== undefined && action === undefined) {
      switch (method) {
        case "GET":
          return [200, this.findUploaderById(id)];
        case "PATCH":
          return [200, this.updateUploader(id, this.json(request))];
        case "DELETE":
          return [200, this.deleteUploader(id)];
      }
    }
    if (root === "uploaders" && id !== undefined && action === "assets") {
      return [200, await this.uploaderRoute(request, id, rest, session)];
    }
    if (root === "assets" && id !== undefined && rest.length === 0) {
      switch (`${method} ${action ?? ""}`) {
        case "GET ":
          this.checkDecisionWait(request.query);
          // The mock decides at once or when a test says so, so a wait has nothing to wait for.
          return [200, await this.retrieveAsset(id, request.query)];
        case "PATCH ":
          return [200, await this.updateAsset(id, this.json(request))];
        case "DELETE ":
          return [200, await this.deleteAsset(id, request.query)];
        case "GET children":
          return [200, await this.listChildren(id, request.query)];
        case "GET similar":
          return [200, await this.findSimilar(id, request.query)];
        case "POST parts":
          return [200, await this.uploadPart(id, request)];
        case "GET parts":
          return [200, await this.listParts(id)];
        case "POST move":
          return [200, await this.moveAsset(id, this.json(request))];
        case "POST classify-features": {
          const asset = await this.findOwnAsset(id);
          const { features } = this.json(request) as {
            features: Record<string, { enabled: boolean }>;
          };
          if (
            asset.type !== "image" ||
            asset.classification.status !== "completed" ||
            !features ||
            !Object.keys(features).length ||
            Object.entries(features).some(
              ([key, value]) =>
                !["personDetection", "faceDetection"].includes(key) || value?.enabled !== true,
            )
          )
            throw fail(API_ERROR_CODES.VALIDATION_INVALID_REQUEST);
          if (asset.content.status !== "stored")
            throw fail(API_ERROR_CODES.ASSET_CONTENT_UNAVAILABLE);
          const classification = { ...asset.classification };
          if (features.personDetection && classification.personDetection?.status !== "evaluated")
            classification.personDetection = { status: "evaluated", people: [] };
          if (features.faceDetection && classification.faceDetection?.status !== "evaluated")
            classification.faceDetection = { status: "evaluated", faces: [] };
          return [200, await this.databaseStorage.updateAsset({ ...asset, classification })];
        }
        case "POST retry":
          return [200, await this.retryAsset(id)];
        case "POST complete":
          return [200, await this.completeBundle(id)];
        case "POST decisions":
          return [200, await this.decideAsset(id, this.json(request))];
        case "POST review-requests":
          return this.requestReview(id, this.json(request));
        case "DELETE content":
          return [200, await this.removeContent(await this.findOwnAsset(id))];
        case "POST restore":
          return [200, await this.restoreAsset(id)];
        case "POST rollback":
          return [200, await this.rollbackVersion(id)];
        case "GET versions":
          return [200, await this.listVersions(id, request.query)];
        case "GET timeline":
          return [200, await this.listTimeline(id, request.query)];
      }
    }
    if (root === "folders" && id !== undefined && rest.length === 0) {
      switch (`${method} ${action ?? ""}`) {
        case "GET ":
          return [200, await this.findOwnFolder(id)];
        case "PATCH ":
          return [200, await this.updateFolder(id, this.json(request))];
        case "DELETE ":
          return [200, await this.deleteFolder(id)];
        case "POST move":
          return [200, await this.moveFolder(id, this.json(request))];
      }
    }
    if (root === "hash-lists" && id !== undefined && rest.length === 0) {
      switch (`${method} ${action ?? ""}`) {
        case "GET ":
          return [200, this.findHashList(id)];
        case "PATCH ":
          return [200, this.updateHashList(id, this.json(request))];
        case "DELETE ":
          return [200, this.deleteHashList(id)];
        case "GET entries":
          return [200, this.listHashListEntries(id, request.query)];
        case "POST entries":
          return this.addHashListEntry(id, this.json(request));
      }
    }
    if (
      root === "hash-lists" &&
      id !== undefined &&
      action === "entries" &&
      rest.length === 1 &&
      method === "DELETE"
    ) {
      this.findHashList(id);
      const entry = this.hashListEntries.get(rest[0]!);
      if (!entry || entry.hashListId !== id) {
        throw fail(API_ERROR_CODES.HASH_LIST_ENTRY_NOT_FOUND);
      }
      this.hashListEntries.delete(rest[0]!);
      return [200, {}];
    }
    if (root === "threads" && id !== undefined && !action) {
      if (method === "GET") return [200, this.toThread(this.findThread(id))];
      if (method === "PATCH") return [200, this.updateThread(id, this.json(request))];
      if (method === "DELETE") {
        await this.deleteThread(id);
        return [200, {}];
      }
    }
    if (root === "posts" && id !== undefined && action === "decisions" && method === "POST")
      return [200, await this.decidePost(id, this.json(request))];
    if (root === "posts" && id !== undefined && !action) {
      if (method === "GET") return [200, this.toPost(this.findPost(id))];
      if (method === "PATCH") return [200, this.updatePost(id, this.json(request))];
    }
    throw fail(API_ERROR_CODES.REQUEST_ROUTE_NOT_FOUND, {
      message: `No route for ${method} /${segments.join("/")}`,
    });
  }

  // ---- Policies ----------------------------------------------------------------------------
  // The project starts on the organisation's own General preset policy, following automatic
  // updates. The mock's presets have one release, version 1, with `mockPresetSettings`.

  private readonly policies = new Map<string, MockPolicy>();
  private projectPolicyId: string | undefined;

  /** The project's policy, after creating the organisation's own General policy on first use. */
  private ensurePolicies(): string {
    if (this.projectPolicyId) return this.projectPolicyId;
    const now = this.now();
    const general = this.newPolicy({
      name: MOCK_PRESET_NAMES["general-community"],
      settings: mockPresetSettings(),
      followsPreset: true,
      preset: { id: "general-community", version: 1, own: true },
      createdAt: now,
    });
    this.projectPolicyId = general.id;
    return general.id;
  }

  private newPolicy(values: {
    name: string;
    description?: string;
    settings: Policy["settings"];
    followsPreset?: boolean;
    preset?: { id: MockPresetId; version: number; own: boolean };
    createdAt: number;
  }): MockPolicy {
    const policy: MockPolicy = {
      id: this.createId("pol"),
      name: values.name,
      description: values.description ?? "",
      settings: values.settings,
      revision: 1,
      followsPreset: values.followsPreset ?? false,
      preset: values.preset ?? null,
      baseline: structuredClone(values.settings),
      createdAt: values.createdAt,
      updatedAt: values.createdAt,
    };
    this.policies.set(policy.id, policy);
    return policy;
  }

  private toPolicy(policy: MockPolicy): Policy {
    const { baseline: _baseline, preset, followsPreset, ...rest } = policy;
    return {
      ...structuredClone(rest),
      preset: preset && {
        id: preset.id,
        version: preset.version,
        latestVersion: 1,
        mode: preset.own ? (followsPreset ? "live" : "pinned") : "copy",
      },
      projectIds: policy.id === this.projectPolicyId ? [this.projectId] : [],
    };
  }

  private findPolicy(policyId: string): MockPolicy {
    this.ensurePolicies();
    const policy = this.policies.get(policyId);
    if (!policy) throw fail(API_ERROR_CODES.POLICY_NOT_FOUND);
    return policy;
  }

  /** A page of the organisation's policies, oldest first unless `sort` says otherwise. */
  private listPolicies(query: URLSearchParams): PolicyPage {
    this.ensurePolicies();
    return createPage(
      [...this.policies.values()].map((policy) => this.toPolicy(policy)),
      this.pageQuery(query),
      {
        scope: `policies:${this.projectId}`,
        fail: this.pageFailure,
        defaultSort: [{ field: "createdAt", direction: "asc" }],
      },
    );
  }

  private createPolicy(body: Record<string, unknown>): Policy {
    this.ensurePolicies();
    const { name, description, settings, presetId } = body;
    const preset = typeof presetId === "string" ? (presetId as MockPresetId) : undefined;
    if (
      (settings === undefined) === (preset === undefined) ||
      (preset !== undefined && !(preset in MOCK_PRESET_NAMES)) ||
      (preset === undefined && (typeof name !== "string" || !name.trim()))
    ) {
      throw fail(API_ERROR_CODES.VALIDATION_INVALID_VALUE, {
        message: "Send settings with a name, or presetId",
      });
    }
    if (!preset) checkPolicySettings(settings);
    const policy = this.newPolicy({
      name: typeof name === "string" && name.trim() ? name.trim() : MOCK_PRESET_NAMES[preset!],
      ...(typeof description === "string" ? { description } : {}),
      settings: preset ? mockPresetSettings() : (settings as Policy["settings"]),
      ...(preset ? { preset: { id: preset, version: 1, own: false } } : {}),
      createdAt: this.now(),
    });
    return this.toPolicy(policy);
  }

  /** Saves new values under the next revision, once `revision` is the current one. */
  private savePolicy(policy: MockPolicy, revision: unknown, values: Partial<MockPolicy>) {
    if (revision !== policy.revision) throw fail(API_ERROR_CODES.POLICY_REVISION_CONFLICT);
    const saved: MockPolicy = {
      ...policy,
      ...values,
      revision: policy.revision + 1,
      updatedAt: this.now(),
    };
    this.policies.set(policy.id, saved);
    return this.toPolicy(saved);
  }

  private updatePolicy(policyId: string, body: Record<string, unknown>): Policy {
    const policy = this.findPolicy(policyId);
    // Like the API, `settings` is a JSON Merge Patch, and the patched settings are checked whole.
    if (
      body.settings !== undefined &&
      (typeof body.settings !== "object" || Array.isArray(body.settings) || body.settings === null)
    )
      throw invalidField("validation/invalid-type", "settings", body.settings);
    const settings =
      body.settings === undefined
        ? undefined
        : (applyMergePatch(policy.settings, body.settings) as Policy["settings"]);
    if (settings !== undefined) checkPolicySettings(settings);
    return this.savePolicy(policy, body.revision, {
      ...(typeof body.name === "string" ? { name: body.name.trim() } : {}),
      ...(typeof body.description === "string" ? { description: body.description } : {}),
      ...(settings !== undefined ? { settings } : {}),
      // Saving a `live` policy pins it.
      followsPreset: false,
    });
  }

  /** Resets a `pinned` or `copy` policy to its preset release, or upgrades it to the latest. */
  private restorePolicy(
    policyId: string,
    operation: "reset" | "upgrade",
    body: Record<string, unknown>,
  ): Policy {
    const policy = this.findPolicy(policyId);
    if (!policy.preset || policy.followsPreset) throw fail(API_ERROR_CODES.POLICY_NO_PRESET);
    if (body.presetVersion !== policy.preset.version) {
      throw fail(API_ERROR_CODES.POLICY_PRESET_VERSION_CONFLICT);
    }
    // The mock's presets have one release, so an upgrade never has a newer one to apply.
    if (operation === "upgrade") throw fail(API_ERROR_CODES.POLICY_PRESET_UPDATE_UNAVAILABLE);
    return this.savePolicy(policy, body.revision, { settings: structuredClone(policy.baseline) });
  }

  private setPolicyAutomaticUpdates(policyId: string, body: Record<string, unknown>): Policy {
    const policy = this.findPolicy(policyId);
    const enabled = body.enabled === true;
    if (!policy.preset?.own || policy.followsPreset === enabled) {
      throw fail(API_ERROR_CODES.POLICY_AUTOMATIC_UPDATES_UNAVAILABLE);
    }
    if (body.revision !== policy.revision) throw fail(API_ERROR_CODES.POLICY_REVISION_CONFLICT);
    if (body.presetVersion !== 1) throw fail(API_ERROR_CODES.POLICY_PRESET_VERSION_CONFLICT);
    return this.savePolicy(policy, body.revision, {
      followsPreset: enabled,
      ...(enabled
        ? {
            name: MOCK_PRESET_NAMES[policy.preset.id],
            description: "",
            settings: structuredClone(policy.baseline),
          }
        : {}),
    });
  }

  private deletePolicy(policyId: string): Record<string, never> {
    const policy = this.findPolicy(policyId);
    if (policy.id === this.projectPolicyId) throw fail(API_ERROR_CODES.POLICY_IN_USE);
    this.policies.delete(policy.id);
    return {};
  }

  private assignPolicy(body: Record<string, unknown>): Policy {
    const policy = this.findPolicy(String(body.policyId));
    // The project's policy is stored with its settings, so assigning one moves their revision.
    if (this.projectPolicyId !== policy.id) this.settingsRevision += 1;
    this.projectPolicyId = policy.id;
    return this.toPolicy(policy);
  }

  // ---- Authors -----------------------------------------------------------------------------
  // Like AuthorModel.ts: an upload naming an `authorId` creates or touches its author, and the
  // author's strikes are their uploads whose current decision blocks or purges them. The mock
  // counts strikes when it reads an author, from the uploads since the author's record began, so a
  // deleted author's earlier uploads don't count again; `lastStrikeAt` is the latest such upload's
  // `updatedAt`. The mock has no author rule, and a watched author's uploads aren't held.

  private readonly authors = new Map<string, MockAuthor>();

  private touchAuthor(authorId: string, seenAt: number) {
    const author = this.authors.get(authorId);
    if (author) {
      author.lastSeenAt = Math.max(author.lastSeenAt, seenAt);
      return;
    }
    this.authors.set(authorId, {
      id: authorId,
      authorId,
      status: "active",
      statusUntil: null,
      statusReason: null,
      statusActor: null,
      statusChangedAt: null,
      strikes: 0,
      lastStrikeAt: null,
      createdAt: seenAt,
      lastSeenAt: seenAt,
      revision: 1,
      profile: null,
      subject: null,
      name: null,
      email: null,
      replyEmails: true,
    });
  }

  private findAuthor(authorId: string): MockAuthor {
    const author = this.authors.get(authorId);
    if (!author) throw fail(API_ERROR_CODES.AUTHOR_NOT_FOUND);
    return author;
  }

  /** Counts every author's strikes from the project's uploads, as the API keeps them. */
  private async countStrikes() {
    for (const author of this.authors.values()) {
      author.strikes = 0;
      author.lastStrikeAt = null;
    }
    for (const asset of await this.databaseStorage.listAssets(this.projectId)) {
      const author = asset.authorId ? this.authors.get(asset.authorId) : undefined;
      const decision = asset.classification.moderation.decision;
      if (!author || asset.parentId || asset.createdAt < author.createdAt) continue;
      if (decision !== "blocked" && decision !== "purged") continue;
      // A reviewer's reason alone, except a fake, is about the content rather than the author.
      const { review } = asset.classification.moderation;
      if (review?.reason && review.reason !== "fake" && !review.categories.length) continue;
      author.strikes += 1;
      author.lastStrikeAt = Math.max(author.lastStrikeAt ?? 0, asset.updatedAt ?? asset.createdAt);
    }
  }

  /** The author as the API returns it: a status whose `statusUntil` has passed has ended. */
  private async toAuthor(author: MockAuthor, counted = false): Promise<Author> {
    if (!counted) await this.countStrikes();
    const ended = author.statusUntil !== null && author.statusUntil <= this.now();
    return {
      authorId: author.authorId,
      status: ended ? "active" : author.status,
      statusUntil: ended ? null : author.statusUntil,
      statusReason: ended ? null : author.statusReason,
      statusActor: ended ? null : author.statusActor,
      statusChangedAt: ended ? author.statusUntil : author.statusChangedAt,
      strikes: author.strikes,
      lastStrikeAt: author.lastStrikeAt,
      firstSeenAt: author.createdAt,
      lastSeenAt: author.lastSeenAt,
      revision: author.revision,
      profile: this.profileOf(author),
    };
  }

  /**
   * The Discussions profile stored on an author who signed in or was imported, or `null` for an
   * author only uploads name.
   */
  private profileOf(author: MockAuthor): AuthorProfile | null {
    if (author.name === null) return null;
    let publishedPosts = 0;
    for (const post of this.posts.values())
      if (post.authorId === author.authorId && isVisibleStatus(post.status)) publishedPosts += 1;
    return {
      name: author.name,
      // The mock imports and moderates no pictures.
      avatar: null,
      email: author.email,
      replyEmails: author.replyEmails,
      publishedPosts,
      createdAt: author.createdAt,
    };
  }

  /**
   * `GET /projects/:projectId/authors/:authorId/export`: the author, and their discussion posts
   * except deleted ones, oldest first. The mock records no likes.
   */
  private async exportAuthor(authorId: string): Promise<AuthorExport> {
    const author = await this.toAuthor(this.findAuthor(authorId));
    const posts = [...this.posts.values()]
      .filter((post) => post.authorId === authorId && post.status !== "deleted")
      .sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))
      .map((post) => {
        const thread = this.threads.get(post.threadId);
        return {
          id: post.id,
          threadNamespace: thread?.namespace ?? "default",
          threadKey: thread?.key ?? "",
          threadUrl: thread?.url ?? null,
          parentId: post.parentId,
          body: post.body,
          attachments: post.attachments.map((attachment) =>
            this.attachmentAt(attachment, attachment.assetId),
          ),
          status: post.status,
          createdAt: post.createdAt,
          editedAt: post.editedAt,
          revision: post.revision,
        };
      });
    return { author, posts, likes: [] };
  }

  /**
   * `DELETE /projects/:projectId/authors/:authorId`: the author goes, and their discussion posts
   * become deleted placeholders with no text or uploaded content. Their sessions end and they leave
   * their private threads.
   */
  private async deleteAuthor(authorId: string): Promise<Record<string, never>> {
    this.findAuthor(authorId);
    this.authors.delete(authorId);
    this.endAuthorSessions(authorId);
    for (const thread of this.threads.values())
      if (thread.members.includes(authorId))
        thread.members = thread.members.filter((member) => member !== authorId);
    const now = this.now();
    for (const post of this.posts.values()) {
      if (post.authorId !== authorId || post.status === "deleted") continue;
      Object.assign(post, {
        status: "deleted",
        body: "",
        removedBy: null,
        removal: null,
        updatedAt: now,
        revision: post.revision + 1,
      });
      const asset = post.assetId ? await this.databaseStorage.getAsset(post.assetId) : undefined;
      if (!asset) continue;
      for (const id of [asset.id, ...(await this.descendantIds(asset))]) {
        const upload = await this.databaseStorage.getAsset(id);
        if (!upload) continue;
        const unowned = await this.databaseStorage.updateAsset({ ...upload, authorId: null });
        await this.removeContent(unowned);
      }
    }
    return {};
  }

  /**
   * `GET /projects/:projectId/authors`: most recently seen first unless `sort` says otherwise,
   * filtered by stored status and/or email.
   */
  private async listAuthors(query: URLSearchParams): Promise<AuthorPage> {
    const status = query.get("status");
    if (status !== null && !(AUTHOR_STATUSES as readonly string[]).includes(status))
      throw invalidField("validation/invalid-value", "status", status);
    const email = query.get("email")?.trim().toLowerCase() ?? null;
    if (email !== null && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw invalidField("validation/invalid-format", "email", email);
    if (email !== null && email.length > 320)
      throw invalidField("validation/too-big", "email", email);
    const matches = (author: MockAuthor) => {
      if (email === null) return true;
      return author.name !== null && author.email === email;
    };
    const filterKey = `${email ?? ""}`;
    const pageQuery = {
      ...this.pageQuery(query, ["lastSeenAt", "createdAt", "strikes", "id"]),
    };
    await this.countStrikes();
    const page = createPage(
      [...this.authors.values()].filter(
        (author) => (status === null || author.status === status) && matches(author),
      ),
      pageQuery,
      {
        scope: `authors:${this.projectId}:${status ?? ""}:${filterKey}`,
        fail: this.pageFailure,
        defaultSort: [{ field: "lastSeenAt", direction: "desc" }],
      },
    );
    return {
      ...page,
      items: await Promise.all(page.items.map((author) => this.toAuthor(author, true))),
    };
  }

  /**
   * `PATCH /projects/:projectId/authors/:authorId`, like AuthorApi.ts: the body is checked first,
   * then a `revision` other than the author's is `author/changed`, then `statusUntil` must be a
   * future time for `suspended`, may be one for `watched` and is refused for `active` and
   * `banned`. A change of status or `statusUntil` records `author.status-changed`.
   */
  private async updateAuthor(authorId: string, body: Record<string, unknown>): Promise<Author> {
    const unknown = Object.keys(body).find((key) => !AUTHOR_UPDATE_KEYS.includes(key));
    if (unknown !== undefined) throw invalidField("validation/unknown-field", "", body, unknown);
    const { status, statusUntil, reason, revision } = body;
    if (!(AUTHOR_STATUSES as readonly unknown[]).includes(status))
      throw invalidField("validation/invalid-value", "status", status);
    if (statusUntil != null && !Number.isInteger(statusUntil))
      throw invalidField("validation/invalid-type", "statusUntil", statusUntil);
    if (reason != null && typeof reason !== "string")
      throw invalidField("validation/invalid-type", "reason", reason);
    const trimmed = typeof reason === "string" ? reason.trim() : null;
    if (trimmed !== null && trimmed.length > AUTHOR_REASON_MAX_LENGTH)
      throw invalidField("validation/too-big", "reason", reason);
    if (revision !== undefined && !Number.isInteger(revision))
      throw invalidField("validation/invalid-type", "revision", revision);
    if (!this.authors.has(authorId) && !authorId.startsWith("athr_")) {
      this.touchAuthor(authorId, this.now());
    }
    const author = this.findAuthor(authorId);
    if (revision !== undefined && revision !== author.revision)
      throw fail(API_ERROR_CODES.AUTHOR_CHANGED);
    const now = this.now();
    const until = (statusUntil as number | null | undefined) ?? null;
    const invalidUntil =
      status === "suspended"
        ? until === null || until <= now
        : status === "watched"
          ? until !== null && until <= now
          : until !== null;
    if (invalidUntil) throw fail(API_ERROR_CODES.AUTHOR_STATUS_UNTIL_INVALID);
    const previous = (await this.toAuthor(author)).status;
    const changed = previous !== status || author.statusUntil !== until;
    Object.assign(author, {
      status,
      statusUntil: until,
      statusReason: trimmed || null,
      statusActor: MOCK_API_KEY_ACTOR,
      statusChangedAt: now,
      revision: author.revision + 1,
    });
    if (changed) {
      this.pushEvent(
        {
          type: "author.status-changed",
          severity: "high",
          facts: [
            { key: "author-id", value: author.authorId },
            { key: "status", value: author.status },
            { key: "previous-status", value: previous },
            { key: "status-until", value: until },
            { key: "reason", value: author.statusReason },
            { key: "strikes", value: author.strikes },
            { key: "revision", value: author.revision },
          ],
        } as MockEventInput,
        null,
        { kind: "author", id: author.authorId, sequence: author.revision },
      );
    }
    return this.toAuthor(author, true);
  }

  /**
   * `PATCH /projects/:projectId/authors/:authorId/profile`: sets an author's `replyEmails`. An
   * author without a profile (one only uploads name) is `author/not-found`.
   */
  private async updateAuthorProfile(
    authorId: string,
    body: Record<string, unknown>,
  ): Promise<Author> {
    const unknown = Object.keys(body).find((key) => key !== "replyEmails");
    if (unknown !== undefined) throw invalidField("validation/unknown-field", "", body, unknown);
    if (typeof body.replyEmails !== "boolean")
      throw invalidField("validation/invalid-type", "replyEmails", body.replyEmails);
    if (!this.authors.has(authorId) && !authorId.startsWith("athr_")) {
      this.touchAuthor(authorId, this.now());
    }
    const author = this.findAuthor(authorId);
    if (author.name === null) throw fail(API_ERROR_CODES.AUTHOR_NOT_FOUND);
    author.replyEmails = body.replyEmails;
    return this.toAuthor(author);
  }

  // Platform settings, discussion threads, posts and authors live in memory, as the API keeps them in
  // DiscussionModel.ts & AuthorModel.ts. Posts come from imports and from private threads' members.
  // Counts (`postCount`, `replyCount`, `publishedPosts`) are counted when read; a post counts when
  // readers can see it (`published` or `limited`). Imports ignore `classify` (no imported post has
  // an upload), keep each line's status and record no likes, so a restored one is published.

  private readonly threads = new Map<
    string,
    Omit<DiscussionThread, "postCount" | "ratingSummary">
  >();
  private readonly posts = new Map<string, MockPost>();

  private findThread(threadId: string) {
    const thread = this.threads.get(threadId);
    if (!thread) throw fail(API_ERROR_CODES.THREAD_NOT_FOUND);
    return thread;
  }

  private findPost(postId: string): MockPost {
    const post = this.posts.get(postId);
    if (!post) throw fail(API_ERROR_CODES.POST_NOT_FOUND);
    return post;
  }

  /** A page of a list whose query takes only `cursor` and `pageSize` and `filters`. */
  private cursorPageQuery(query: URLSearchParams, filters: readonly string[] = []) {
    const unknown = [...query.keys()].find(
      (key) => key !== "cursor" && key !== "pageSize" && !filters.includes(key),
    );
    if (unknown !== undefined) throw invalidField("validation/unknown-field", "", {}, unknown);
    const pageSize = this.integer(query, "pageSize", DEFAULT_PAGE_SIZE);
    if (pageSize < 1) throw invalidField("validation/too-small", "pageSize", pageSize);
    if (pageSize > 100) throw invalidField("validation/too-big", "pageSize", pageSize);
    return { pageSize, cursor: query.get("cursor") ?? undefined };
  }

  /**
   * A body's `defaultFolderId`: one of the project's folders (`folder/not-found` otherwise), or
   * `null` for the project's root.
   */
  private async checkProjectFolderId(
    folderId: unknown,
    path = "settings.defaultFolderId",
  ): Promise<string | null | undefined> {
    if (folderId === undefined || folderId === null) return folderId;
    if (typeof folderId !== "string") throw invalidField("validation/invalid-type", path, folderId);
    if (!isId(folderId, "fldr")) throw invalidField("validation/invalid-format", path, folderId);
    await this.findOwnFolder(folderId);
    return folderId;
  }

  // ---- Custom domains ------------------------------------------------------------------------
  // Domains live in memory, as CustomDomains.ts keeps them. The mock has no edge provider: a new
  // domain waits for its DNS record (`pending-dns`) and is never checked, so it stays there.

  private readonly domains = new Map<string, CustomDomain>();

  private findDomain(domainId: string): CustomDomain {
    const domain = this.domains.get(domainId);
    if (!domain) throw fail(API_ERROR_CODES.CUSTOM_DOMAIN_NOT_FOUND);
    return domain;
  }

  /** What a domain serves, of the options the body holds. */
  private checkDomainOptions(body: Record<string, unknown>) {
    const cloudinaryPaths = checkOptionalBoolean(body, "cloudinaryPaths");
    const sharedPages = checkOptionalBoolean(body, "sharedPages");
    return {
      ...(cloudinaryPaths !== undefined && { cloudinaryPaths }),
      ...(sharedPages !== undefined && { sharedPages }),
    };
  }

  /** `GET /projects/:projectId/domains`: newest first. */
  private listDomains(query: URLSearchParams): CustomDomainPage {
    const page = this.cursorPageQuery(query);
    const domains = [...this.domains.values()];
    return createPage(domains, page, {
      scope: `domains:${this.projectId}`,
      fail: this.pageFailure,
    });
  }

  /**
   * `POST /projects/:projectId/domains`: the 11th domain is
   * `custom-domain/limit-reached` and a hostname already added is `custom-domain/hostname-taken`.
   */
  private createDomain(body: Record<string, unknown>): CustomDomain {
    rejectUnknownKeys(body, "", DOMAIN_CREATE_KEYS);
    const hostname = checkDomainHostname(body.hostname);
    const options = this.checkDomainOptions(body);
    if (this.domains.size >= CUSTOM_DOMAINS_MAX_PER_PROJECT)
      throw fail(API_ERROR_CODES.CUSTOM_DOMAIN_LIMIT_REACHED, {
        details: { limit: CUSTOM_DOMAINS_MAX_PER_PROJECT },
      });
    if ([...this.domains.values()].some((domain) => domain.hostname === hostname))
      throw fail(API_ERROR_CODES.CUSTOM_DOMAIN_HOSTNAME_TAKEN, { details: { hostname } });
    const now = this.now();
    const id = this.createId("dom");
    const domain: CustomDomain = {
      id,
      projectId: this.projectId,
      hostname,
      status: "pending-dns",
      dnsRecord: { type: "CNAME", name: hostname, value: DOMAIN_CNAME_TARGET },
      // The mock has no DNS to look in, so the domain never leaves `pending-dns`.
      verificationRecord: {
        type: "TXT",
        name: `_calmlens-verification.${hostname}`,
        value: `calmlens-verification=${id}`,
      },
      problems: [],
      cloudinaryPaths: false,
      sharedPages: false,
      checkedAt: null,
      createdAt: now,
      updatedAt: now,
      ...options,
    };
    this.domains.set(domain.id, domain);
    return domain;
  }

  /** `PATCH /domains/:domainId`: changes only what the body holds. */
  private updateDomain(domainId: string, body: Record<string, unknown>): CustomDomain {
    rejectUnknownKeys(body, "", DOMAIN_UPDATE_KEYS);
    const options = this.checkDomainOptions(body);
    const domain = this.findDomain(domainId);
    const updated: CustomDomain = {
      ...domain,
      ...options,
      updatedAt: this.now(),
    };
    this.domains.set(domainId, updated);
    return updated;
  }

  /** `DELETE /domains/:domainId`: the domain stops serving; its assets stay. */
  private deleteDomain(domainId: string): Record<string, never> {
    this.findDomain(domainId);
    this.domains.delete(domainId);
    return {};
  }

  // ---- Shared pages ---------------------------------------------------------------------------
  // Pages live in memory, as SharedPages.ts keeps them. The mock serves none of them: `url` is a
  // link of the API's shape that opens nothing, and no files arrive through it.

  private readonly sharedPages = new Map<string, Omit<SharedPage, "status" | "url">>();

  private findSharedPage(sharedPageId: string) {
    const page = this.sharedPages.get(sharedPageId);
    if (!page) throw fail(API_ERROR_CODES.SHARED_PAGE_NOT_FOUND);
    return page;
  }

  private toSharedPage(page: Omit<SharedPage, "status" | "url">): SharedPage {
    const expired = page.expiresAt !== null && page.expiresAt <= this.now();
    return {
      ...page,
      url: `https://mock.calmlens.page/${page.slug ?? page.id.slice("shr_".length)}`,
      status: expired ? "expired" : "active",
    };
  }

  private checkSharedPageSection(value: unknown, path: string): SharedPageSection {
    const section = checkObject(value, path);
    const { title, folderId, includeSubfolders, assetIds } = section;
    const heading = title == null ? null : checkString(title, `${path}.title`, 1, 120);
    if (folderId != null) checkId(folderId, "fldr", `${path}.folderId`);
    if (includeSubfolders !== undefined && typeof includeSubfolders !== "boolean")
      throw invalidField("validation/invalid-type", `${path}.includeSubfolders`, includeSubfolders);
    if (assetIds != null) {
      const assetsPath = `${path}.assetIds`;
      if (!Array.isArray(assetIds))
        throw invalidField("validation/invalid-type", assetsPath, assetIds);
      if (assetIds.length === 0) throw invalidField("validation/too-small", assetsPath, assetIds);
      if (assetIds.length > SHARED_PAGE_SECTION_MAX_ASSETS)
        throw invalidField("validation/too-big", assetsPath, assetIds);
      assetIds.forEach((assetId, index) => {
        checkId(assetId, "asset", `${assetsPath}.${index}`);
      });
    }
    rejectUnknownKeys(section, path, SHARED_PAGE_SECTION_KEYS);
    if (Boolean(folderId) === Boolean(assetIds))
      throw invalidField("validation/invalid-value", path, section);
    return {
      title: heading,
      folderId: (folderId as string | null | undefined) ?? null,
      includeSubfolders: folderId ? ((includeSubfolders as boolean | undefined) ?? true) : false,
      assetIds: assetIds ? [...new Set(assetIds as string[])] : null,
    };
  }

  /** The body's settings. Only an update takes `null` to clear the text, cover and password. */
  private checkSharedPageBody(body: Record<string, unknown>, update: boolean) {
    const cleared = (path: string) =>
      body[path] === null && (update || path === "collect" || path === "allowedEmails");
    const given = (path: string) => (cleared(path) ? undefined : body[path]);
    const { sections, maxDownloads, expiresAt } = body;
    if (sections !== undefined) {
      if (!Array.isArray(sections))
        throw invalidField("validation/invalid-type", "sections", sections);
      if (sections.length > SHARED_PAGE_MAX_SECTIONS)
        throw invalidField("validation/too-big", "sections", sections);
    }
    const checkedSections = (sections as unknown[] | undefined)?.map((section, index) =>
      this.checkSharedPageSection(section, `sections.${index}`),
    );
    let collect: { folderId: string | null } | null | undefined = cleared("collect")
      ? null
      : undefined;
    if (given("collect") !== undefined) {
      const { folderId, ...rest } = checkObject(body.collect, "collect");
      if (folderId != null) checkId(folderId, "fldr", "collect.folderId");
      rejectUnknownKeys(rest, "collect", []);
      collect = { folderId: (folderId as string | null | undefined) ?? null };
    }
    const text = (path: string, max: number) => {
      const value = given(path);
      if (value !== undefined) return checkString(value, path, 1, max);
      return cleared(path) ? null : undefined;
    };
    const title = text("title", 120);
    const message = text("message", 1000);
    let slug: string | null | undefined = cleared("slug") ? null : undefined;
    if (given("slug") !== undefined) {
      if (typeof body.slug !== "string")
        throw invalidField("validation/invalid-type", "slug", body.slug);
      slug = body.slug.trim().toLowerCase();
      if (!isSharedPageSlug(slug)) throw invalidField("validation/invalid-value", "slug", slug);
    }
    const coverAssetId = given("coverAssetId");
    if (coverAssetId !== undefined) checkId(coverAssetId, "asset", "coverAssetId");
    const allowDownload = checkOptionalBoolean(body, "allowDownload");
    if (maxDownloads != null)
      checkInteger(maxDownloads, "maxDownloads", 1, SHARED_PAGE_MAX_DOWNLOAD_LIMIT);
    // Checked but not kept: an API key has nobody to email.
    checkOptionalBoolean(body, "notifyCreator");
    const excludeAiSafetyFlagged = checkOptionalBoolean(body, "excludeAiSafetyFlagged");
    let allowedEmails: string[] | null | undefined = cleared("allowedEmails") ? null : undefined;
    const emails = given("allowedEmails");
    if (emails !== undefined) {
      if (!Array.isArray(emails))
        throw invalidField("validation/invalid-type", "allowedEmails", emails);
      if (emails.length > SHARED_PAGE_MAX_ALLOWED_EMAILS)
        throw invalidField("validation/too-big", "allowedEmails", emails);
      const entries = emails.map((value: unknown, index) => {
        const path = `allowedEmails.${index}`;
        if (typeof value !== "string") throw invalidField("validation/invalid-type", path, value);
        const entry = value.trim().toLowerCase();
        if (!isAllowedEmailEntry(entry))
          throw invalidField("validation/invalid-value", path, entry);
        return entry;
      });
      allowedEmails = [...new Set(entries)];
    }
    const allowAccessRequests = checkOptionalBoolean(body, "allowAccessRequests");
    const password = given("password");
    if (password !== undefined) {
      if (typeof password !== "string")
        throw invalidField("validation/invalid-type", "password", password);
      if (password.length < SHARED_PAGE_PASSWORD_MIN_LENGTH)
        throw invalidField("validation/too-small", "password", password);
      if (password.length > SHARED_PAGE_PASSWORD_MAX_LENGTH)
        throw invalidField("validation/too-big", "password", password);
    }
    if (expiresAt != null) checkInteger(expiresAt, "expiresAt", 1, Number.MAX_SAFE_INTEGER);
    rejectUnknownKeys(body, "", SHARED_PAGE_KEYS);
    return {
      sections: checkedSections,
      collect,
      settings: {
        ...(title !== undefined && { title }),
        ...(message !== undefined && { message }),
        ...(slug !== undefined && { slug }),
        ...((coverAssetId !== undefined || cleared("coverAssetId")) && {
          coverAssetId: (coverAssetId as string | undefined) ?? null,
        }),
        ...(allowDownload !== undefined && { allowDownload }),
        ...(maxDownloads !== undefined && { maxDownloads: maxDownloads as number | null }),
        ...(excludeAiSafetyFlagged !== undefined && { excludeAiSafetyFlagged }),
        ...(allowedEmails !== undefined && { allowedEmails }),
        ...(allowAccessRequests !== undefined && { allowAccessRequests }),
        ...((password !== undefined || cleared("password")) && {
          passwordProtected: password !== undefined,
        }),
        ...(expiresAt !== undefined && { expiresAt: expiresAt as number | null }),
      },
    };
  }

  /** Refuses folders and assets the project doesn't have, unless `kept` showed them already. */
  private async assertSharedPageContent(
    sections: readonly SharedPageSection[],
    kept: readonly SharedPageSection[] = [],
  ) {
    for (const { folderId } of sections)
      if (folderId && !kept.some((section) => section.folderId === folderId))
        await this.findOwnFolder(folderId);
    const known = new Set(kept.flatMap(({ assetIds }) => assetIds ?? []));
    const ids = [...new Set(sections.flatMap(({ assetIds }) => assetIds ?? []))].filter(
      (id) => !known.has(id),
    );
    const found = await Promise.all(ids.map((id) => this.findSharedAsset(id)));
    const missing = ids.filter((_, index) => !found[index]);
    if (missing.length > 0)
      throw fail(API_ERROR_CODES.ASSET_NOT_FOUND, { details: { assetIds: missing } });
  }

  /** One of the project's assets that a page can show: not a child asset, nor in the trash. */
  private async findSharedAsset(id: string) {
    const asset = await this.databaseStorage.getAsset(id);
    return asset && asset.projectId === this.projectId && !asset.trashedAt && !asset.parentId
      ? asset
      : undefined;
  }

  private async assertSharedPageCover(assetId: string | null | undefined) {
    if (assetId && (await this.findSharedAsset(assetId))?.type !== "image")
      throw fail(API_ERROR_CODES.ASSET_NOT_FOUND, { details: { assetIds: [assetId] } });
  }

  private requireFutureExpiry(expiresAt: number | null | undefined) {
    if (typeof expiresAt === "number" && expiresAt <= this.now())
      throw fail(API_ERROR_CODES.SHARED_PAGE_EXPIRY_INVALID);
  }

  private assertSharedPageSlugFree(slug: string | null | undefined, ownId?: string) {
    if (
      slug &&
      [...this.sharedPages.values()].some((page) => page.slug === slug && page.id !== ownId)
    )
      throw fail(API_ERROR_CODES.SHARED_PAGE_SLUG_TAKEN, { details: { slug } });
  }

  /** Files come through an uploader, which refuses a folder the project doesn't have. */
  private async assertSharedPageCollection(
    collect: { folderId: string | null } | null | undefined,
  ) {
    if (collect?.folderId && !(await this.resolveFolder(collect.folderId)))
      throw fail(API_ERROR_CODES.UPLOADER_INVALID_FOLDER);
  }

  /** `GET /projects/:projectId/shared-pages`: newest first, or only those showing `folderId`. */
  private async listSharedPages(query: URLSearchParams): Promise<SharedPagePage> {
    const page = this.cursorPageQuery(query, ["folderId"]);
    const folderId = query.get("folderId") ?? undefined;
    await this.checkProjectFolderId(folderId, "folderId");
    const pages = [...this.sharedPages.values()]
      .filter(
        ({ sections }) =>
          folderId === undefined || sections.some((section) => section.folderId === folderId),
      )
      .map((stored) => this.toSharedPage(stored));
    return createPage(pages, page, {
      scope: `shared-pages:${this.projectId}:${folderId ?? ""}`,
      fail: this.pageFailure,
    });
  }

  /**
   * `POST /projects/:projectId/shared-pages`: a page that shows folders and assets, collects files,
   * or both, for seven days unless `expiresAt` says otherwise.
   */
  private async createSharedPage(body: Record<string, unknown>): Promise<SharedPage> {
    const { sections = [], collect, settings } = this.checkSharedPageBody(body, false);
    await this.assertSharedPageContent(sections);
    await this.assertSharedPageCover(settings.coverAssetId);
    this.requireFutureExpiry(settings.expiresAt);
    if (!sections.length && !collect) throw fail(API_ERROR_CODES.SHARED_PAGE_EMPTY);
    if (this.sharedPages.size >= SHARED_PAGES_MAX_PER_PROJECT)
      throw fail(API_ERROR_CODES.SHARED_PAGE_LIMIT_REACHED, {
        details: { limit: SHARED_PAGES_MAX_PER_PROJECT },
      });
    this.assertSharedPageSlugFree(settings.slug);
    await this.assertSharedPageCollection(collect);
    const now = this.now();
    const page: Omit<SharedPage, "status" | "url"> = {
      id: this.createId("shr"),
      projectId: this.projectId,
      slug: null,
      title: null,
      message: null,
      coverAssetId: null,
      sections,
      collect: collect ? { ...collect, fileCount: 0, lastFileAt: null } : null,
      allowDownload: true,
      maxDownloads: null,
      notifyCreator: false,
      excludeAiSafetyFlagged: false,
      allowedEmails: null,
      allowAccessRequests: false,
      viewCount: 0,
      downloadCount: 0,
      lastViewedAt: null,
      passwordProtected: false,
      expiresAt: now + SHARED_PAGE_DEFAULT_LIFETIME_MS,
      createdAt: now,
      updatedAt: now,
      ...settings,
    };
    this.sharedPages.set(page.id, page);
    return this.toSharedPage(page);
  }

  /** `PATCH /shared-pages/:sharedPageId`: changes only what the body holds. */
  private async updateSharedPage(
    sharedPageId: string,
    body: Record<string, unknown>,
  ): Promise<SharedPage> {
    const { sections, collect, settings } = this.checkSharedPageBody(body, true);
    const page = this.findSharedPage(sharedPageId);
    if (sections) await this.assertSharedPageContent(sections, page.sections);
    if (settings.coverAssetId !== page.coverAssetId)
      await this.assertSharedPageCover(settings.coverAssetId);
    this.requireFutureExpiry(settings.expiresAt);
    const updated = {
      ...page,
      ...settings,
      ...(sections && { sections }),
      ...(collect !== undefined && {
        collect: collect && { fileCount: 0, lastFileAt: null, ...page.collect, ...collect },
      }),
      updatedAt: this.now(),
    };
    if (!updated.sections.length && !updated.collect) throw fail(API_ERROR_CODES.SHARED_PAGE_EMPTY);
    this.assertSharedPageSlugFree(settings.slug, page.id);
    await this.assertSharedPageCollection(collect);
    this.sharedPages.set(sharedPageId, updated);
    return this.toSharedPage(updated);
  }

  /** `DELETE /shared-pages/:sharedPageId`: the page stops opening; its assets stay. */
  private deleteSharedPage(sharedPageId: string): Record<string, never> {
    this.findSharedPage(sharedPageId);
    this.sharedPages.delete(sharedPageId);
    return {};
  }

  private readClientReadClaims(request: MockRequest): ClientTokenClaims | undefined {
    if (request.headers.has("x-api-key") || request.method !== "GET") return undefined;
    const auth = request.headers.get("authorization");
    if (!auth) return undefined;
    const raw = auth.replace(/^Bearer\s+/i, "");
    const decoded = decodeClientToken(raw);
    if (!decoded || decoded.claims.p !== this.projectId || decoded.claims.r === undefined) {
      throw fail(API_ERROR_CODES.CLIENT_TOKEN_INVALID);
    }
    if (decoded.claims.e <= this.now()) throw fail(API_ERROR_CODES.CLIENT_TOKEN_EXPIRED);
    if (decoded.claims.e > this.now() + CLIENT_TOKEN_MAX_TTL_SECONDS * 1000 + GRANT_CLOCK_SKEW_MS) {
      throw fail(API_ERROR_CODES.CLIENT_TOKEN_INVALID);
    }
    return decoded.claims;
  }

  private toClientAsset(asset: Asset): ClientAsset {
    const type = asset.type === "text" ? "plaintext-document" : asset.type;
    const base = `https://cdn.calmlens.com/v1/${encodeURIComponent(this.projectId)}/${encodeURIComponent(asset.id)}`;
    return {
      id: asset.id,
      name: asset.name,
      mimeType: asset.content.format ?? "application/octet-stream",
      kind: clientAssetKind(type as Parameters<typeof clientAssetKind>[0]),
      size: asset.content.sizeInBytes ?? 0,
      width: asset.content.width ?? null,
      height: asset.content.height ?? null,
      folderId: asset.folderId ?? null,
      createdAt: asset.createdAt,
      visibility: asset.visibility === "private" ? "private" : "public",
      url: `${base}/rendered`,
      previewUrl: null,
      altText: asset.altText ?? null,
    };
  }

  private subtreeIds(folders: Folder[], rootId: string): string[] {
    const children = new Map<string | null, string[]>();
    for (const f of folders) {
      const p = f.parentId ?? null;
      children.set(p, [...(children.get(p) ?? []), f.id]);
    }
    const ids = [rootId];
    for (let i = 0; i < ids.length; i++) {
      for (const c of children.get(ids[i]!) ?? []) ids.push(c);
    }
    return ids;
  }

  /**
   * `POST /projects/:projectId/discussion-imports`, line by line in order, like DiscussionServerApi.ts:
   * a line imported before is skipped, or with `update` corrected; otherwise its thread is found by
   * key (or created), and a reply whose parent isn't imported in that thread fails with
   * `post/parent-not-found`. A line with no text is a deleted placeholder.
   */
  private importDiscussions(
    projectId: string,
    body: Record<string, unknown>,
  ): DiscussionImportResult {
    rejectUnknownKeys(body, "", ["posts", "classify", "update"]);
    const lines = checkImportLines(body.posts, this.now());
    for (const flag of ["classify", "update"] as const)
      if (body[flag] !== undefined && typeof body[flag] !== "boolean")
        throw invalidField("validation/invalid-type", flag, body[flag]);
    const result: DiscussionImportResult = { imported: 0, updated: 0, skipped: 0, failed: [] };
    const seen = new Set<string>();
    for (const line of lines) {
      const status = line.body.trim() ? line.status : "deleted";
      const existing = this.importedPost(projectId, line.id);
      if (existing && body.update === true && !seen.has(line.id)) {
        seen.add(line.id);
        // Takes a post down or deletes it, never brings one back; a deleted one stays deleted.
        const next =
          existing.status === "deleted"
            ? "deleted"
            : status === "deleted"
              ? "deleted"
              : status === "removed"
                ? "removed"
                : existing.status;
        const text = next === "deleted" ? "" : line.body;
        if (existing.status === "deleted" || (next === existing.status && text === existing.body)) {
          result.skipped += 1;
          continue;
        }
        existing.removedBy =
          next === "removed"
            ? (existing.removedBy ?? "moderator")
            : next === "deleted"
              ? null
              : existing.removedBy;
        if (next !== "removed") existing.removal = null;
        existing.status = next;
        existing.body = text;
        existing.revision += 1;
        existing.updatedAt = this.now();
        result.updated += 1;
        continue;
      }
      seen.add(line.id);
      if (existing) {
        result.skipped += 1;
        continue;
      }
      const thread = this.importThread(projectId, line.thread, line.createdAt);
      const parent = line.parentId ? this.importedPost(projectId, line.parentId) : undefined;
      if (line.parentId && parent?.threadId !== thread.id) {
        result.failed.push({ id: line.id, code: API_ERROR_CODES.POST_PARENT_NOT_FOUND });
        continue;
      }
      const author = this.importDiscussionAuthor(line.author, line.createdAt);
      const post: MockPost = {
        id: this.createId("post"),
        projectId,
        threadId: thread.id,
        parentId: parent?.id ?? null,
        depth: parent ? parent.depth + 1 : 0,
        authorId: author.authorId,
        assetId: null,
        attachments: [],
        authorAgeConfirmed: false,
        ageRestricted: false,
        body: status === "deleted" ? "" : line.body,
        title: status === "deleted" || parent ? null : line.title,
        rating: status === "deleted" || parent ? null : line.rating,
        verified: status === "deleted" ? false : line.verified,
        status,
        removedBy: status === "removed" ? "moderator" : null,
        removal: null,
        featured: false,
        likes: 0,
        source: "imported",
        importId: line.id,
        createdAt: line.createdAt,
        editedAt: null,
        updatedAt: this.now(),
        revision: 1,
      };
      this.posts.set(post.id, post);
      if (isVisibleStatus(post.status))
        thread.lastPostAt = Math.max(thread.lastPostAt ?? 0, post.createdAt);
      result.imported += 1;
    }
    return result;
  }

  private importedPost(projectId: string, importId: string): MockPost | undefined {
    for (const post of this.posts.values())
      if (post.projectId === projectId && post.importId === importId) return post;
    return undefined;
  }

  /**
   * The project's thread for `key`, created at `createdAt` on first use; a line's URL and title, when
   * it has them, replace the thread's.
   */
  private importThread(
    projectId: string,
    { namespace, key, url, title, status }: MockImportLine["thread"],
    createdAt: number,
  ) {
    let thread = [...this.threads.values()].find(
      (candidate) =>
        candidate.projectId === projectId &&
        candidate.namespace === namespace &&
        candidate.key === key,
    );
    if (!thread) {
      thread = {
        id: this.createId("thr"),
        projectId: this.projectId,
        namespace,
        key,
        url: null,
        title: null,
        status: status ?? "open",
        visibility: "public",
        members: [],
        premoderation: null,
        createdAt,
        lastPostAt: null,
        revision: 1,
      };
      this.threads.set(thread.id, thread);
    } else if (status) {
      thread.status = status;
    }
    if (url) thread.url = url;
    if (title) thread.title = title;
    return thread;
  }

  /**
   * Finds or creates the unified `Author` for an imported post's author. SSO users share their
   * project `authorId`; email-only guests get a generated `athr_` ID keyed by `subject`.
   */
  private importDiscussionAuthor(lineAuthor: MockImportLine["author"], seenAt: number): MockAuthor {
    const subject = lineAuthor.id ? `sso:${lineAuthor.id}` : `email:${lineAuthor.email}`;
    const name = lineAuthor.name || "Reader";
    const existing = lineAuthor.id
      ? this.authors.get(lineAuthor.id)
      : [...this.authors.values()].find((candidate) => candidate.subject === subject);
    if (existing) {
      existing.subject = subject;
      existing.name = name;
      if (lineAuthor.email) existing.email = lineAuthor.email;
      existing.lastSeenAt = Math.max(existing.lastSeenAt, seenAt);
      return existing;
    }
    const authorId = lineAuthor.id ?? this.createId("athr");
    this.touchAuthor(authorId, seenAt);
    const created = this.authors.get(authorId)!;
    created.subject = subject;
    created.name = name;
    created.email = lineAuthor.email;
    return created;
  }

  private toThread(
    thread: Omit<DiscussionThread, "postCount" | "ratingSummary">,
  ): DiscussionThread {
    let postCount = 0;
    const buckets = [0, 0, 0, 0, 0];
    for (const post of this.posts.values()) {
      if (post.threadId === thread.id && isVisibleStatus(post.status)) {
        postCount += 1;
        if (
          post.parentId === null &&
          post.rating !== null &&
          post.rating >= 1 &&
          post.rating <= 5
        ) {
          buckets[post.rating - 1] = buckets[post.rating - 1]! + 1;
        }
      }
    }
    return {
      ...thread,
      postCount,
      ratingSummary: ratingSummaryFromBuckets({
        rating1Count: buckets[0]!,
        rating2Count: buckets[1]!,
        rating3Count: buckets[2]!,
        rating4Count: buckets[3]!,
        rating5Count: buckets[4]!,
      }),
    };
  }

  /** `GET /projects/:projectId/threads`: newest first, by `status`, `key`/`keys` and `namespace`. */
  private listThreads(projectId: string, query: URLSearchParams): DiscussionThreadPage {
    const page = this.cursorPageQuery(query, [
      "status",
      "key",
      "keys",
      "namespace",
      "visibility",
      "memberId",
    ]);
    const status = query.get("status");
    if (status !== null && status !== "open" && status !== "closed")
      throw invalidField("validation/invalid-value", "status", status);
    const key = query.get("key")?.trim() ?? null;
    if (key !== null && !key) throw invalidField("validation/too-small", "key", key);
    const rawKeys = query.getAll("keys");
    const keys =
      rawKeys.length === 0
        ? null
        : rawKeys.flatMap((entry) => (rawKeys.length === 1 ? entry.split(",") : [entry]));
    if (keys !== null) {
      if (keys.length === 0) throw invalidField("validation/too-small", "keys", keys);
      if (keys.length > 50) throw invalidField("validation/too-big", "keys", keys);
      keys.forEach((entry, index) => {
        checkString(entry.trim(), `keys.${index}`, 1, THREAD_KEY_MAX_LENGTH);
      });
    }
    const namespace = query.has("namespace")
      ? checkString(query.get("namespace"), "namespace", 1, 64)
      : undefined;
    const visibility = query.get("visibility");
    if (visibility !== null) checkEnum(visibility, "visibility", ["public", "private"]);
    const memberId = query.has("memberId")
      ? checkAuthorId(query.get("memberId"), "memberId")
      : undefined;
    const threads = [...this.threads.values()].filter(
      (thread) =>
        thread.projectId === projectId &&
        (visibility === null || thread.visibility === visibility) &&
        (memberId === undefined || thread.members.includes(memberId)) &&
        (namespace === undefined || thread.namespace === namespace) &&
        (status === null || thread.status === status) &&
        (key === null || thread.key === key) &&
        (keys === null || keys.includes(thread.key)),
    );
    const result = createPage(threads, page, {
      scope: `threads:${projectId}:${namespace ?? ""}:${status ?? ""}:${key ?? ""}:${keys ? [...keys].sort().join(",") : ""}:${visibility ?? ""}:${memberId ?? ""}`,
      fail: this.pageFailure,
    });
    return { ...result, items: result.items.map((thread) => this.toThread(thread)) };
  }

  /** `POST /projects/:projectId/threads`: a public thread, or a private one for its members. */
  private createThread(projectId: string, body: Record<string, unknown>): DiscussionThread {
    const namespace =
      body.namespace === undefined ? "default" : checkString(body.namespace, "namespace", 1, 64);
    const key = checkString(body.key, "key", 1, THREAD_KEY_MAX_LENGTH);
    const visibility = body.visibility === undefined ? "public" : body.visibility;
    checkEnum(visibility, "visibility", ["public", "private"]);
    const members = body.members === undefined ? undefined : checkThreadMembers(body.members, 1);
    const title = body.title === undefined ? null : checkThreadTitle(body.title, "title");
    const url = body.url === undefined ? null : checkHttpUrl(body.url, "url");
    const premoderation = body.premoderation ?? null;
    if (premoderation !== null)
      checkEnum(premoderation, "premoderation", DISCUSSION_PREMODERATIONS);
    rejectUnknownKeys(body, "", [
      "namespace",
      "key",
      "visibility",
      "members",
      "title",
      "url",
      "premoderation",
    ]);
    if ((visibility === "private") !== (members !== undefined))
      throw invalidField("validation/invalid-value", "members", members);
    const existing = [...this.threads.values()].find(
      (thread) =>
        thread.projectId === projectId && thread.namespace === namespace && thread.key === key,
    );
    if (existing)
      throw fail(API_ERROR_CODES.THREAD_ALREADY_EXISTS, { details: { threadId: existing.id } });
    const thread = {
      id: this.createId("thr"),
      projectId,
      namespace,
      key,
      url,
      title,
      status: "open" as const,
      visibility: visibility as DiscussionThread["visibility"],
      members: members ?? [],
      premoderation: premoderation as DiscussionThread["premoderation"],
      createdAt: this.now(),
      lastPostAt: null,
      revision: 1,
    };
    this.threads.set(thread.id, thread);
    return this.toThread(thread);
  }

  /** `PATCH /threads/:threadId`: each field given changes, and the revision moves on. */
  private updateThread(threadId: string, body: Record<string, unknown>): DiscussionThread {
    rejectUnknownKeys(body, "", ["status", "premoderation", "title", "url", "members", "revision"]);
    const { status, premoderation, title, url, revision } = body;
    const members = body.members === undefined ? undefined : checkThreadMembers(body.members, 0);
    if (status !== undefined && status !== "open" && status !== "closed")
      throw invalidField("validation/invalid-value", "status", status);
    if (premoderation !== undefined && premoderation !== null)
      checkEnum(premoderation, "premoderation", DISCUSSION_PREMODERATIONS);
    const checkedTitle = title === undefined ? undefined : checkThreadTitle(title, "title");
    const checkedUrl = url === undefined ? undefined : checkHttpUrl(url, "url");
    if (revision !== undefined) checkInteger(revision, "revision", 1, Number.MAX_SAFE_INTEGER);
    const thread = this.findThread(threadId);
    if (members && thread.visibility !== "private") throw fail(API_ERROR_CODES.THREAD_NOT_PRIVATE);
    if (revision !== undefined && revision !== thread.revision)
      throw fail(API_ERROR_CODES.THREAD_CHANGED);
    const hasChanges =
      status !== undefined ||
      premoderation !== undefined ||
      checkedTitle !== undefined ||
      checkedUrl !== undefined ||
      members !== undefined;
    if (hasChanges) {
      Object.assign(thread, {
        ...(members && { members }),
        ...(status !== undefined && { status }),
        ...(premoderation !== undefined && { premoderation }),
        ...(checkedTitle !== undefined && { title: checkedTitle }),
        ...(checkedUrl !== undefined && { url: checkedUrl }),
        revision: thread.revision + 1,
      });
    }
    return this.toThread(thread);
  }

  private toPost(post: MockPost): DiscussionPost {
    const author = this.authors.get(post.authorId);
    let replyCount = 0;
    for (const reply of this.posts.values())
      if (reply.parentId === post.id && isVisibleStatus(reply.status)) replyCount += 1;
    return {
      id: post.id,
      projectId: post.projectId,
      threadId: post.threadId,
      parentId: post.parentId,
      depth: post.depth,
      author: {
        authorId: post.authorId,
        name: author?.name ?? "",
        // The mock imports and moderates no pictures, so readers always see the initial.
        avatarUrl: null,
      },
      body: post.body,
      // The mock masks no words.
      maskedBody: null,
      maskedTitle: null,
      title: post.status === "deleted" ? null : post.title,
      rating: post.status === "deleted" ? null : post.rating,
      verified: post.status === "deleted" ? false : post.verified,
      attachments: post.attachments.map((attachment) =>
        this.attachmentAt(attachment, attachment.assetId),
      ),
      status: post.status,
      removedBy: post.removedBy,
      removal: post.removal,
      assetId: post.assetId,
      featured: post.featured,
      likes: post.likes,
      replyCount,
      source: post.source,
      createdAt: post.createdAt,
      editedAt: post.editedAt,
      revision: post.revision,
    };
  }

  /** `GET /projects/:projectId/posts`: newest first, in any status, by thread, author or status. */
  private listPosts(projectId: string, query: URLSearchParams): DiscussionPostPage {
    const page = this.cursorPageQuery(query, ["threadId", "authorId", "status"]);
    const threadId = query.get("threadId");
    const authorId = query.get("authorId");
    const status = query.get("status");
    if (threadId !== null && !isId(threadId, "thr"))
      throw invalidField("validation/invalid-format", "threadId", threadId);
    if (authorId !== null) checkString(authorId, "authorId", 1, 256);
    if (status !== null) checkEnum(status, "status", POST_STATUSES);
    const posts = [...this.posts.values()].filter(
      (post) =>
        post.projectId === projectId &&
        (threadId === null || post.threadId === threadId) &&
        (authorId === null || post.authorId === authorId) &&
        (status === null || post.status === status),
    );
    const result = createPage(posts, page, {
      scope: `posts:${projectId}:${threadId ?? ""}:${authorId ?? ""}:${status ?? ""}`,
      fail: this.pageFailure,
    });
    return { ...result, items: result.items.map((post) => this.toPost(post)) };
  }

  /**
   * `POST /posts/:postId/decisions`: decides the post's upload, which the post follows. An imported
   * post has none, so its decision is kept on the post itself.
   */
  private async decidePost(postId: string, body: Record<string, unknown>): Promise<DiscussionPost> {
    const { decision, note, categories, reason } = readDecision(
      body,
      REVIEW_DECISIONS.filter((option) => option !== "purged"),
    );
    const post = this.findPost(postId);
    if (post.status === "deleted") throw fail(API_ERROR_CODES.POST_NOT_FOUND);
    const asset = post.assetId ? await this.databaseStorage.getAsset(post.assetId) : undefined;
    if (asset && !asset.trashedAt) {
      await this.decideAsset(asset.id, body);
      await this.syncPosts();
      return this.toPost(post);
    }
    const status =
      decision === "allowed" ? "published" : decision === "limited" ? "limited" : "removed";
    if (status === post.status) throw fail(API_ERROR_CODES.ASSET_DECISION_UNCHANGED);
    const removed = status === "removed";
    post.status = status;
    post.removedBy = removed ? "moderator" : null;
    post.removal = removed
      ? ({ reason: reason ?? null, categories, note } as DiscussionPost["removal"])
      : null;
    post.revision += 1;
    post.updatedAt = this.now();
    return this.toPost(post);
  }

  /** `PATCH /posts/:postId`: `featured` features it. */
  private updatePost(postId: string, body: Record<string, unknown>): DiscussionPost {
    rejectUnknownKeys(body, "", ["featured", "revision"]);
    const { featured, revision } = body;
    if (featured !== undefined && typeof featured !== "boolean")
      throw invalidField("validation/invalid-type", "featured", featured);
    if (revision !== undefined) checkInteger(revision, "revision", 1, Number.MAX_SAFE_INTEGER);
    const post = this.findPost(postId);
    if (revision !== undefined && revision !== post.revision)
      throw fail(API_ERROR_CODES.POST_CHANGED);
    const previousFeatured = post.featured;
    let changed = false;
    if (typeof featured === "boolean") {
      post.featured = featured;
      changed = true;
    }
    if (changed) {
      post.revision += 1;
      post.updatedAt = this.now();
    }
    if (post.featured && !previousFeatured) {
      this.pushPostFeaturedEvent("post.featured", post);
    } else if (!post.featured && previousFeatured) {
      this.pushPostFeaturedEvent("post.unfeatured", post);
    }
    return this.toPost(post);
  }

  private pushPostFeaturedEvent(type: "post.featured" | "post.unfeatured", post: MockPost) {
    const thread = this.threads.get(post.threadId);
    this.pushEvent({
      type,
      facts: [
        { key: "thread-namespace", value: thread?.namespace ?? "default" },
        { key: "thread-id", value: post.threadId },
        { key: "thread-key", value: thread?.key ?? "" },
        { key: "post-id", value: post.id },
        { key: "author-id", value: post.authorId },
      ],
    } as MockEventInput);
  }

  // ---- Private threads for their members --------------------------------------------------
  // What the comments and chat widgets call under `/discussions/:projectId`, with an author's
  // session instead of the API key. The mock serves private threads this way: signing in, listing,
  // posting with attachments, opening, reporting and deleting. It has no live connection, human
  // check, rate limits or origin check.

  /** Each session's author and when it ends. */
  private readonly authorSessions = new Map<
    string,
    { authorId: string; expiresAt: number; ageConfirmed: boolean }
  >();
  /** The upload tokens `startAttachments` gave out: only they upload attachments. */
  private readonly attachmentTokens = new Set<string>();
  /** The post each attachment bundle was started for. */
  private readonly attachmentPosts = new Map<string, string>();
  /** The post each decided upload belongs to. */
  private readonly postsByAsset = new Map<string, string>();
  /** Uploads of posts whose latest event may have changed their post. */
  private readonly changedPostAssets = new Set<string>();
  /** Post uploads that wait for a reviewer before they show, whatever their decision. */
  private readonly heldUploads = new Set<string>();
  private readonly postEventSequences = new Map<string, number>();
  private readonly postCountSequences = new Map<string, number>();
  private attachmentUploaderId: string | null = null;
  private postSync: Promise<unknown> = Promise.resolve();

  /**
   * Answers an app's or browser's request (see `MockCalmLensServerClient.fetchApi`): the URL's
   * path is read under the client's base URL whatever its origin, so a test server can pass on the
   * paths it receives.
   */
  async fetchApi(
    url: string,
    init: RequestInit | undefined,
    endpoints: MockEndpoints,
    session: MockAppSession,
  ): Promise<Response> {
    const headers = new Headers(init?.headers);
    const cors = {
      "Access-Control-Allow-Origin": headers.get("origin") ?? "*",
      Vary: "Origin",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers":
        headers.get("access-control-request-headers") ?? "Content-Type, Authorization",
      "Access-Control-Max-Age": "86400",
    };
    if (init?.method?.toUpperCase() === "OPTIONS") {
      return new Response(null, { status: 204, headers: cors });
    }
    const { pathname, search } = new URL(url, endpoints.baseUrl);
    const basePath = new URL(endpoints.baseUrl).pathname.replace(/\/+$/, "");
    let response: Response;
    if (pathname.startsWith(`${basePath}/`)) {
      const target = `${endpoints.baseUrl}${pathname.slice(basePath.length)}${search}`;
      try {
        response = await this.handle(target, init, endpoints, session);
      } catch (error) {
        const direct = error as { [MOCK_DIRECT_ERROR]?: unknown } | undefined;
        throw direct?.[MOCK_DIRECT_ERROR] ?? error;
      }
    } else {
      response = this.failureResponse(
        fail(API_ERROR_CODES.REQUEST_ROUTE_NOT_FOUND, {
          message: `${pathname} isn't under the client's base URL, whose path is ${basePath}`,
        }),
        url,
      );
    }
    for (const [name, value] of Object.entries(cors)) response.headers.set(name, value);
    return response;
  }

  private async discussionRoute(request: MockRequest): Promise<Answer> {
    const { method, segments, query } = request;
    const [, projectId, ...path] = segments;
    if (projectId !== this.projectId) throw fail(API_ERROR_CODES.PROJECT_NOT_FOUND);
    const { discussions } = this.toProjectSettings().settings;
    if (!discussions.enabled) throw fail(API_ERROR_CODES.DISCUSSIONS_DISABLED);
    const [root, id, action] = path;
    switch (`${method} ${root}`) {
      case "POST sessions":
        if (id === "sso" && !action)
          return [200, await this.startAuthorSession(this.json(request), discussions)];
        break;
      case "DELETE sessions":
        if (id === "current" && !action) {
          const token = readBearer(request);
          const session = token && this.authorSessions.get(token);
          if (session) this.endAuthorSessions(session.authorId);
          return [204, undefined];
        }
        break;
      case "POST post-attachments":
        if (!id) return [200, await this.startPostAttachments(request)];
        break;
      case "GET posts":
        if (!id) return [200, await this.listThreadPosts(query, this.readAuthorSession(request))];
        if (!action) return [200, await this.openPost(id, request)];
        break;
      case "POST posts":
        if (!id) return [201, await this.createPost(request)];
        if (action === "reports") return [200, await this.reportPost(id, request)];
        break;
      case "DELETE posts":
        if (id && !action) return [200, this.deleteOwnPost(id, this.requireAuthorSession(request))];
        break;
    }
    throw fail(API_ERROR_CODES.REQUEST_ROUTE_NOT_FOUND, {
      message: `The mock has no route for ${method} /${segments.join("/")}`,
    });
  }

  /** Exchanges an author token the project's API key signed for a session. */
  private async startAuthorSession(body: Record<string, unknown>, discussions: DiscussionSettings) {
    rejectUnknownKeys(body, "", ["token", "silent"]);
    const token = body.token;
    if (typeof token !== "string") throw invalidField("validation/invalid-type", "token", token);
    if (!discussions.signIn.sso)
      throw fail(API_ERROR_CODES.AUTHOR_SIGN_IN_DISABLED, { details: { method: "sso" } });
    const decoded = decodeClientToken(token);
    const now = this.now();
    if (
      !decoded ||
      decoded.claims.p !== this.projectId ||
      decoded.claims.e > now + CLIENT_TOKEN_MAX_TTL_SECONDS * 1000 + GRANT_CLOCK_SKEW_MS ||
      !(await verifyClientTokenSignature(
        decoded.body,
        decoded.signature,
        await apiKeySigningSecret(this.apiKey),
      ))
    )
      throw fail(API_ERROR_CODES.CLIENT_TOKEN_INVALID);
    if (decoded.claims.e <= now) throw fail(API_ERROR_CODES.CLIENT_TOKEN_EXPIRED);
    const claims = decoded.claims.a;
    if (!claims?.u || !claims.n?.trim()) throw fail(API_ERROR_CODES.CLIENT_TOKEN_INVALID);
    if (this.grants.length > 0 && !permits(this.grants, "discussions:write", null, []))
      throw fail(API_ERROR_CODES.CLIENT_TOKEN_INVALID, {
        message:
          "The API key that signed the client token can't write discussions. Sign it with a key that has the discussions:write permission.",
        details: { missingPermission: "discussions:write" },
      });
    const author = this.importDiscussionAuthor(
      {
        id: claims.u,
        name: claims.n.trim().slice(0, AUTHOR_NAME_MAX_LENGTH),
        email: claims.m ?? null,
      },
      now,
    );
    const session = `clas_${newId("post").slice(5)}${newId("post").slice(5)}`;
    const expiresAt = now + AUTHOR_SESSION_TTL_MS;
    this.authorSessions.set(session, {
      authorId: author.authorId,
      expiresAt,
      ageConfirmed: claims.g === true,
    });
    const profile = this.profileOf(author)!;
    return {
      session,
      expiresAt,
      author: {
        authorId: author.authorId,
        name: profile.name,
        avatar: null,
        email: profile.email,
        replyEmails: profile.replyEmails,
        publishedPosts: profile.publishedPosts,
        createdAt: profile.createdAt,
        lastSeenAt: author.lastSeenAt,
      },
    } satisfies WidgetAuthorSession;
  }

  private endAuthorSessions(authorId: string): void {
    for (const [token, session] of this.authorSessions)
      if (session.authorId === authorId) this.authorSessions.delete(token);
  }

  /** The author whose session the request carries, or undefined when it carries none. */
  private readAuthorSession(request: MockRequest): MockAuthor | undefined {
    const token = readBearer(request);
    if (token === undefined) return undefined;
    const session = this.authorSessions.get(token);
    const author = session && this.authors.get(session.authorId);
    if (!author || session.expiresAt <= this.now())
      throw fail(API_ERROR_CODES.AUTHOR_SESSION_INVALID);
    return author;
  }

  /** Whether the token the request's session came from said its author is a confirmed adult. */
  private isConfirmedAdult(request: MockRequest): boolean {
    return this.authorSessions.get(readBearer(request) ?? "")?.ageConfirmed === true;
  }

  private requireAuthorSession(request: MockRequest): MockAuthor {
    const author = this.readAuthorSession(request);
    if (!author) throw fail(API_ERROR_CODES.AUTHOR_SESSION_REQUIRED);
    this.touchAuthor(author.authorId, this.now());
    return author;
  }

  /** Why the author can't post for now: they are suspended until a time, or banned. */
  private authorRestriction(authorId: string): WidgetPostPage["restriction"] {
    const { status, statusUntil } = this.uploadAuthor(authorId);
    return status === "suspended" || status === "banned" ? { status, until: statusUntil } : null;
  }

  private checkAuthorMayPost(authorId: string): void {
    const restriction = this.authorRestriction(authorId);
    if (restriction) throw fail(API_ERROR_CODES.AUTHOR_RESTRICTED, { details: { ...restriction } });
  }

  /**
   * The thread a member named by its key, or undefined when there is none. Anyone else is told that
   * a private thread doesn't exist.
   */
  private threadForReader(
    { key, namespace }: { key: string; namespace?: string },
    reader: MockAuthor | undefined,
  ) {
    const thread = [...this.threads.values()].find(
      (candidate) => candidate.key === key && candidate.namespace === (namespace ?? "default"),
    );
    if (!thread) return undefined;
    if (thread.visibility !== "private")
      throw fail(API_ERROR_CODES.REQUEST_ROUTE_NOT_FOUND, {
        message: "The mock serves private threads to their members, not public threads",
      });
    if (!reader || !thread.members.includes(reader.authorId))
      throw fail(API_ERROR_CODES.THREAD_NOT_FOUND);
    return thread;
  }

  /** A post of a private thread the reader is a member of. */
  private postForReader(postId: string, reader: MockAuthor | undefined): MockPost {
    const post = this.findPost(postId);
    const thread = this.threads.get(post.threadId);
    if (!reader || !thread?.members.includes(reader.authorId) || post.status === "deleted")
      throw fail(API_ERROR_CODES.POST_NOT_FOUND);
    return post;
  }

  private async listThreadPosts(
    query: URLSearchParams,
    reader: MockAuthor | undefined,
  ): Promise<WidgetPostPage> {
    const key = checkString(query.get("thread") ?? undefined, "thread", 1, THREAD_KEY_MAX_LENGTH);
    const namespace = query.has("namespace")
      ? checkString(query.get("namespace"), "namespace", 1, 64)
      : undefined;
    const thread = this.threadForReader({ key, namespace }, reader);
    const { settings } = this.toProjectSettings();
    const { discussions, theme } = settings;
    const counted = thread && this.toThread(thread);
    const page: WidgetPostPage = {
      thread: {
        threadId: thread?.id ?? null,
        status: thread?.status ?? "open",
        visibility: thread?.visibility ?? "public",
        postCount: counted?.postCount ?? 0,
        ratingSummary:
          counted?.ratingSummary ??
          ratingSummaryFromBuckets({
            rating1Count: 0,
            rating2Count: 0,
            rating3Count: 0,
            rating4Count: 0,
            rating5Count: 0,
          }),
        settings: {
          signIn: discussions.signIn,
          reactions: discussions.reactions,
          avatarUploaderId: null,
          attachmentUploaderId: discussions.attachments ? this.attachmentUploaderId : null,
          sort: discussions.sort,
          theme: theme as WidgetPostPage["thread"]["settings"]["theme"],
          font: null,
          humanCheck: settings.humanCheck,
          branding: discussions.branding,
        },
      },
      posts: [],
      nextCursor: null,
      viewerReview: null,
      restriction: reader ? this.authorRestriction(reader.authorId) : null,
    };
    if (!thread || !reader) return page;
    const direction = query.get("sort") === "oldest" ? 1 : -1;
    const parentId = query.get("parentId");
    const compare = (a: { createdAt: number; id: string }, b: { createdAt: number; id: string }) =>
      direction * (a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const cursor = query.get("cursor");
    const [, time, id] = /^([0-9a-z]{1,11})\.(.+)$/.exec(cursor ?? "") ?? [];
    if (cursor && (!time || !id)) throw fail(API_ERROR_CODES.CURSOR_INVALID);
    const after = time && id ? { createdAt: Number.parseInt(time, 36), id } : undefined;
    const found = [...this.posts.values()]
      .filter(
        (post) =>
          post.threadId === thread.id &&
          (isVisibleStatus(post.status) ||
            (post.authorId === reader.authorId && post.status !== "deleted")) &&
          (!parentId || post.parentId === parentId) &&
          (!after || compare(post, after) > 0),
      )
      .sort(compare);
    const posts = found.slice(0, PRIVATE_THREAD_PAGE_SIZE);
    page.posts = await Promise.all(posts.map((post) => this.toWidgetPost(post, reader)));
    const last = posts.at(-1);
    if (last && found.length > posts.length)
      page.nextCursor = `${last.createdAt.toString(36)}.${last.id}`;
    return page;
  }

  /** `GET .../posts/:postId`: one post in full, which opens a covered one. */
  private async openPost(postId: string, request: MockRequest): Promise<WidgetPost> {
    const reader = this.readAuthorSession(request);
    const post = this.postForReader(postId, reader);
    const own = post.authorId === reader!.authorId;
    if (!isVisibleStatus(post.status) && !own) throw fail(API_ERROR_CODES.POST_NOT_FOUND);
    if (post.ageRestricted && !own && !this.isConfirmedAdult(request))
      throw fail(API_ERROR_CODES.VIEWER_AGE_CONFIRMATION_REQUIRED);
    return this.toWidgetPost(post, reader!, true);
  }

  /**
   * A post as one member sees it. Their own keeps its text whatever became of it; someone else's
   * limited post comes without its content until they open it.
   */
  private async toWidgetPost(
    post: MockPost,
    reader: MockAuthor,
    opened = false,
  ): Promise<WidgetPost> {
    const own = post.authorId === reader.authorId;
    const refused = own && post.status === "removed";
    const limited = !own && post.status === "limited";
    const covered = limited && !opened;
    const asset =
      (refused || covered) && post.assetId
        ? await this.databaseStorage.getAsset(post.assetId)
        : undefined;
    const categories = (asset?.classification.moderation.flaggedCategories ?? []) as NonNullable<
      WidgetPost["coveredCategories"]
    >;
    const { author, replyCount } = this.toPost(post);
    return {
      id: post.id,
      parentId: post.parentId,
      depth: post.depth,
      author: { authorId: author.authorId, name: author.name, avatarUrl: author.avatarUrl },
      body: covered ? null : post.body,
      title: covered ? null : post.title,
      rating: refused ? null : (post.rating as WidgetPost["rating"]),
      verified: !refused && post.verified,
      attachments: covered || refused ? [] : await this.signAttachments(post),
      status: post.status,
      featured: post.featured,
      likes: post.likes,
      liked: false,
      own,
      replyCount,
      createdAt: post.createdAt,
      editedAt: post.editedAt,
      ...(post.status === "limited" && post.ageRestricted && { ageRestricted: true }),
      ...(refused && { removedCategories: categories }),
      ...(covered && { covered: true, coveredCategories: categories }),
    };
  }

  /** The post's attachments with URLs that serve them for an hour. */
  private async signAttachments(post: MockPost): Promise<DiscussionPost["attachments"]> {
    const expiresAt = Math.ceil((this.now() + PRIVATE_ATTACHMENT_URL_TTL_MS) / 1000) * 1000;
    return Promise.all(
      post.attachments.map(async ({ assetId, type }) => {
        const grant = await signAssetGrant(
          { projectId: this.projectId, asset: { assetId }, scope: "all", expiresAt },
          this.apiKey,
        );
        this.attachmentGrants.add(grant);
        const attachment = this.attachmentAt({ assetId, type }, grant);
        if (!post.ageRestricted) return attachment;
        // Given only to the author and to confirmed adults, so the URLs say so.
        const claims = `?viewerClaims=${encodeURIComponent('{"ageConfirmed":true}')}`;
        return {
          ...attachment,
          url: attachment.url + claims,
          previewUrl: attachment.previewUrl + claims,
        };
      }),
    );
  }

  /** The grants CalmLens itself signed, which don't depend on the API key's permissions. */
  private readonly attachmentGrants = new Set<string>();

  private attachmentAt(
    { assetId, type }: MockPostAttachment,
    segment: string,
  ): DiscussionPost["attachments"][number] {
    const base = `${this.cdnBaseUrl}/assets/${encodeURIComponent(this.projectId)}/${segment}`;
    return {
      assetId,
      type: type as DiscussionPost["attachments"][number]["type"],
      url: `${base}/rendered`,
      previewUrl: `${base}/preview`,
    };
  }

  /** The project's built-in uploader for posts' attachments; private threads also take audio. */
  private async attachmentUploader(token: string | undefined): Promise<Uploader> {
    const bundleId = token ? decodeClientToken(token)?.claims.u?.p : undefined;
    const bundle = bundleId ? await this.databaseStorage.getAsset(bundleId) : undefined;
    const now = this.now();
    return {
      id: this.attachmentUploaderId!,
      projectId: this.projectId,
      key: "discussion-attachments",
      name: "Discussion attachments",
      revision: this.settingsRevision,
      createdAt: now,
      updatedAt: now,
      access: "token",
      enabled: this.toProjectSettings().settings.discussions.attachments,
      allowedContentTypes: [
        "image/*",
        "video/*",
        ...(bundle?.visibility === "private" ? ["audio/*"] : []),
      ],
      maxSizeInBytes: POST_ATTACHMENT_MAX_BYTES,
      byType: null,
      folderId: null,
      policyId: null,
      visibility: "public",
      processingOptions: { retainContent: true },
      revealDecision: true,
      allowOverwrite: false,
      dailyUploadLimit: null,
    };
  }

  /** `POST .../post-attachments`: an open bundle for a post, and a token for each attachment. */
  private async startPostAttachments(request: MockRequest) {
    const author = this.requireAuthorSession(request);
    const { settings } = this.toProjectSettings();
    if (!settings.discussions.attachments || !this.attachmentUploaderId)
      throw fail(API_ERROR_CODES.POST_ATTACHMENTS_DISABLED);
    const body = request.bytes.byteLength ? this.json(request) : {};
    rejectUnknownKeys(body, "", ["thread"]);
    const thread =
      body.thread === undefined
        ? undefined
        : this.threadForReader(readThreadReference(body.thread, []), author);
    this.checkAuthorMayPost(author.authorId);
    const postId = this.createId("post");
    const { id: bundleId } = await this.storeAsset(
      {
        type: "bundle",
        name: "Post attachments",
        authorId: author.authorId,
        externalId: `${postId}-v1`,
        visibility: thread?.visibility ?? "public",
        uploaderId: this.attachmentUploaderId,
        folderId: settings.defaultFolderId ?? undefined,
        processingOptions: { retainContent: true },
      },
      true,
    );
    this.attachmentPosts.set(bundleId, postId);
    const expiresAt = this.now() + CLIENT_TOKEN_DEFAULT_TTL_SECONDS * 1000;
    const tokens = await Promise.all(
      Array.from({ length: POST_ATTACHMENTS_MAX }, (_, index) =>
        signClientToken(
          {
            v: 1,
            p: this.projectId,
            k: "author",
            e: expiresAt,
            u: { u: this.attachmentUploaderId!, n: `${bundleId}-${index}`, p: bundleId },
            a: { u: author.authorId },
          },
          this.apiKey,
        ),
      ),
    );
    for (const token of tokens) this.attachmentTokens.add(token);
    return { bundleId, uploaderId: this.attachmentUploaderId, tokens, expiresAt };
  }

  /** The author's open bundle, with the post it was started for and what was uploaded to it. */
  private async readPostAttachments(
    bundleId: string,
    author: MockAuthor,
    visibility: DiscussionThread["visibility"],
  ) {
    if (!this.toProjectSettings().settings.discussions.attachments)
      throw fail(API_ERROR_CODES.POST_ATTACHMENTS_DISABLED);
    const bundle = await this.databaseStorage.getAsset(bundleId);
    const postId = this.attachmentPosts.get(bundleId);
    if (
      !bundle ||
      !postId ||
      bundle.authorId !== author.authorId ||
      bundle.visibility !== visibility ||
      bundle.trashedAt
    )
      throw fail(API_ERROR_CODES.POST_ATTACHMENTS_NOT_FOUND);
    const status = bundle.bundle?.status;
    if (status !== "open") throw fail(API_ERROR_CODES.BUNDLE_CLOSED, { details: { status } });
    const uploads = await this.bundleChildren(bundleId);
    if (!uploads.length) throw fail(API_ERROR_CODES.BUNDLE_EMPTY);
    if (uploads.length > POST_ATTACHMENTS_MAX)
      throw fail(API_ERROR_CODES.POST_ATTACHMENTS_TOO_MANY, {
        details: { limit: POST_ATTACHMENTS_MAX },
      });
    const attachments = uploads.flatMap(({ id, type }): MockPostAttachment[] =>
      type === "image" || type === "video" || type === "audio"
        ? [{ assetId: id, type: type as MockPostAttachment["type"] }]
        : [],
    );
    if (attachments.length !== uploads.length)
      throw fail(API_ERROR_CODES.POST_ATTACHMENTS_NOT_FOUND);
    return { bundle, postId, attachments };
  }

  /**
   * `POST .../posts`: moderates the post as an upload by its author, or with attachments as the
   * bundle they were uploaded to, and gives it that upload's decision.
   */
  private async createPost(request: MockRequest): Promise<WidgetPost> {
    const body = this.json(request);
    rejectUnknownKeys(body, "", ["thread", "parentId", "body", "bundleId"]);
    const reference = readThreadReference(body.thread, ["url", "title", "visibility"]);
    const text =
      body.body === undefined ? "" : checkString(body.body, "body", 0, POST_BODY_MAX_LENGTH);
    const { parentId, bundleId } = body;
    if (parentId !== undefined && typeof parentId !== "string")
      throw invalidField("validation/invalid-type", "parentId", parentId);
    if (bundleId !== undefined && !(typeof bundleId === "string" && isId(bundleId, "asset")))
      throw invalidField("validation/invalid-format", "bundleId", bundleId);
    if (!text && bundleId === undefined) throw invalidField("validation/invalid-value", "body", "");
    const author = this.requireAuthorSession(request);
    // The mock starts no public threads, so a post needs a private thread that exists.
    const thread = this.threadForReader(reference, author);
    if (!thread) throw fail(API_ERROR_CODES.THREAD_NOT_FOUND);
    this.checkAuthorMayPost(author.authorId);
    if (thread.status === "closed") throw fail(API_ERROR_CODES.THREAD_CLOSED);
    const parent = parentId === undefined ? undefined : this.posts.get(parentId);
    if (parentId !== undefined && (parent?.threadId !== thread.id || parent.status === "pending"))
      throw fail(API_ERROR_CODES.POST_PARENT_NOT_FOUND);

    const { settings } = this.toProjectSettings();
    const mode = thread.premoderation ?? settings.discussions.premoderation;
    const isNew = this.profileOf(author)!.publishedPosts < settings.discussions.newAuthorPosts;
    const reviewHold =
      this.uploadAuthor(author.authorId).status === "watched" ||
      mode === "all" ||
      (isNew && (mode === "new-authors" || textLinks(text).length > 0));
    const context = this.conversationContext(thread.id, parent);
    const upload: UploadFields = {
      name: "post.txt",
      contentType: "text/plain",
      bytes: new TextEncoder().encode(text),
      processingOptions: { retainContent: true, features: { autoTagging: { enabled: false } } },
      ...(context.length && { context: { items: context.map((assetId) => ({ assetId })) } }),
    };
    const attached =
      bundleId === undefined
        ? undefined
        : await this.readPostAttachments(bundleId, author, thread.visibility);
    const postId = attached?.postId ?? this.createId("post");
    let asset: Asset;
    if (attached) {
      const { bundle } = attached;
      if (reviewHold) this.heldUploads.add(bundle.id);
      if (text) {
        const fields = { ...upload, parentId: bundle.id };
        await this.storeAsset(await this.asBundleSubAsset(fields, fields), true);
      }
      asset = await this.completeBundle(bundle.id);
    } else {
      asset = await this.storeAsset(
        {
          ...upload,
          name: `${postId}-v1.txt`,
          authorId: author.authorId,
          externalId: `${postId}-v1`,
          folderId: settings.defaultFolderId ?? undefined,
          reviewHold,
        },
        false,
      );
    }
    const now = this.now();
    const authorAgeConfirmed = this.isConfirmedAdult(request);
    const post: MockPost = {
      id: postId,
      projectId: this.projectId,
      threadId: thread.id,
      parentId: parent?.id ?? null,
      depth: parent ? Math.min(parent.depth + 1, POST_MAX_DEPTH) : 0,
      authorId: author.authorId,
      assetId: asset.id,
      attachments: attached?.attachments ?? [],
      body: text,
      title: null,
      rating: null,
      verified: false,
      authorAgeConfirmed,
      ...this.postDecision(asset, authorAgeConfirmed),
      featured: false,
      likes: 0,
      source: "posted",
      importId: null,
      createdAt: now,
      editedAt: null,
      updatedAt: now,
      revision: 1,
    };
    this.posts.set(post.id, post);
    this.postsByAsset.set(asset.id, post.id);
    this.postStatusChanged(post, null);
    return this.toWidgetPost(post, author);
  }

  /** The uploads a message is read against, oldest first: the last ones, and the one it answers. */
  private conversationContext(threadId: string, parent: MockPost | undefined): string[] {
    const recent = [...this.posts.values()]
      .filter((post) => post.threadId === threadId && post.assetId && isVisibleStatus(post.status))
      .sort((a, b) => a.createdAt - b.createdAt)
      .slice(-PRIVATE_THREAD_CONTEXT_POSTS)
      .map((post) => post.assetId!);
    const answered = parent?.status === "deleted" ? undefined : parent?.assetId;
    return answered && !recent.includes(answered) ? [answered, ...recent] : recent;
  }

  /** `DELETE .../posts/:postId`: the author's own post, which leaves a placeholder with no text. */
  private deleteOwnPost(postId: string, author: MockAuthor): Record<string, never> {
    const post = this.findPost(postId);
    if (post.status === "deleted") throw fail(API_ERROR_CODES.POST_NOT_FOUND);
    if (post.authorId !== author.authorId) throw fail(API_ERROR_CODES.POST_NOT_OWN);
    post.body = "";
    this.changePostStatus(post, { status: "deleted", removedBy: null, removal: null });
    return {};
  }

  /** `POST .../posts/:postId/reports`: asks a reviewer to look at the post's upload. */
  private async reportPost(postId: string, request: MockRequest): Promise<Record<string, never>> {
    const body = this.json(request);
    rejectUnknownKeys(body, "", ["reason"]);
    const reason =
      body.reason === undefined
        ? undefined
        : checkString(body.reason, "reason", 0, POST_REPORT_REASON_MAX_LENGTH);
    const reader = this.requireAuthorSession(request);
    const post = this.postForReader(postId, reader);
    if (!isVisibleStatus(post.status)) throw fail(API_ERROR_CODES.POST_NOT_FOUND);
    const asset = post.assetId ? await this.databaseStorage.getAsset(post.assetId) : undefined;
    if (asset)
      await this.requestReview(
        asset.id,
        { ...(reason && { note: reason }), reporterId: reader.authorId },
        SYSTEM_ACTOR,
      );
    return {};
  }

  /**
   * The status a post takes from its upload, and why a person removed it. A confirmed adult's
   * age-restricted message is covered instead of removed, for other confirmed adults to open.
   */
  private postDecision(
    asset: Asset,
    authorAgeConfirmed: boolean,
  ): Pick<MockPost, "status" | "ageRestricted" | "removedBy" | "removal"> {
    const { decision, review, pendingReview, history } = asset.classification.moderation;
    const ageRestricted = authorAgeConfirmed && decision === "age-restricted";
    const shown = decision === "allowed" || decision === "limited" || ageRestricted;
    const reviewed = history.some(({ type }) => type === "decided");
    if (
      decision === null ||
      (shown && this.heldUploads.has(asset.id) && (pendingReview || !reviewed))
    )
      return { status: "pending", ageRestricted: false, removedBy: null, removal: null };
    if (shown)
      return {
        status: decision === "allowed" ? "published" : "limited",
        ageRestricted,
        removedBy: null,
        removal: null,
      };
    return {
      status: "removed",
      ageRestricted: false,
      removedBy: review ? "moderator" : "moderation",
      removal: review
        ? ({
            reason: review.reason ?? null,
            categories: review.categories,
            note: review.note,
          } as DiscussionPost["removal"])
        : null,
    };
  }

  /** Brings the posts whose uploads' events were recorded since the last call in line with them. */
  private syncPosts(): Promise<void> {
    const run = this.postSync.then(async () => {
      const assetIds = [...this.changedPostAssets];
      this.changedPostAssets.clear();
      for (const assetId of assetIds) {
        const asset = await this.databaseStorage.getAsset(assetId);
        const post = this.posts.get(this.postsByAsset.get(assetId) ?? "");
        if (!asset || !post || post.status === "deleted") continue;
        const next = this.postDecision(asset, post.authorAgeConfirmed);
        if (
          next.status === post.status &&
          next.ageRestricted === post.ageRestricted &&
          next.removedBy === post.removedBy &&
          stringifyJsonCanonical(next.removal) === stringifyJsonCanonical(post.removal)
        )
          continue;
        const decided = asset.classification.moderation.history
          .filter(({ type }) => type === "decided")
          .at(-1);
        this.changePostStatus(
          post,
          next,
          !decided
            ? SYSTEM_ACTOR
            : decided.actor?.type === "user"
              ? MOCK_REVIEWER_ACTOR
              : MOCK_API_KEY_ACTOR,
        );
      }
    });
    this.postSync = run.catch(() => {});
    return run;
  }

  private changePostStatus(
    post: MockPost,
    next: Partial<MockPost> & Pick<MockPost, "status">,
    actor: TypedEvent["actor"] = SYSTEM_ACTOR,
  ): void {
    const previous = post.status;
    Object.assign(post, next, { revision: post.revision + 1, updatedAt: this.now() });
    if (previous !== next.status) this.postStatusChanged(post, previous, actor);
  }

  /** Records a post's new status: `previous` is null for a new post. */
  private postStatusChanged(
    post: MockPost,
    previous: DiscussionPostStatus | null,
    actor: TypedEvent["actor"] = SYSTEM_ACTOR,
  ): void {
    const { status } = post;
    const thread = this.threads.get(post.threadId);
    const visible = isVisibleStatus(status);
    if (visible !== (previous !== null && isVisibleStatus(previous))) {
      const sequence = this.postCountSequences.get(post.threadId) ?? 0;
      this.postCountSequences.set(post.threadId, sequence + 1);
      if (thread && previous === null)
        thread.lastPostAt = Math.max(thread.lastPostAt ?? 0, post.createdAt);
    }
    const type =
      previous === null
        ? "post.created"
        : status === "removed"
          ? "post.removed"
          : status === "deleted"
            ? "post.deleted"
            : previous === "removed"
              ? "post.restored"
              : previous === "pending"
                ? "post.published"
                : undefined;
    if (!type) return;
    const sequence = (this.postEventSequences.get(post.id) ?? 0) + 1;
    this.postEventSequences.set(post.id, sequence);
    const attachmentCount = { key: "attachment-count", value: post.attachments.length };
    this.pushEvent(
      {
        type,
        actor,
        facts: [
          { key: "thread-namespace", value: thread?.namespace ?? "default" },
          { key: "thread-id", value: post.threadId },
          { key: "thread-key", value: thread?.key ?? "" },
          { key: "post-id", value: post.id },
          { key: "author-id", value: post.authorId },
          { key: "post-count", value: thread ? this.toThread(thread).postCount : 0 },
          {
            key: "post-count-sequence",
            value: this.postCountSequences.get(post.threadId) ?? 0,
          },
          ...(type === "post.created" ? [{ key: "parent-id", value: post.parentId }] : []),
          ...(type === "post.created" || type === "post.published"
            ? [{ key: "status", value: status }, attachmentCount]
            : []),
          ...(type === "post.restored" ? [{ key: "status", value: status }] : []),
          ...(type === "post.removed"
            ? [
                { key: "removed-by", value: post.removedBy ?? "moderation" },
                ...(post.removal?.reason
                  ? [{ key: "removal-reason", value: post.removal.reason }]
                  : []),
                ...(post.removal?.categories.length
                  ? [{ key: "removal-categories", value: post.removal.categories }]
                  : []),
              ]
            : []),
        ],
      } as MockEventInput,
      null,
      { kind: "post", id: post.id, externalId: null, sequence },
    );
  }

  /** `DELETE /threads/:threadId`: the thread, its posts and their uploads go for good. */
  private async deleteThread(threadId: string): Promise<void> {
    this.findThread(threadId);
    this.threads.delete(threadId);
    this.postCountSequences.delete(threadId);
    for (const post of [...this.posts.values()]) {
      if (post.threadId !== threadId) continue;
      this.posts.delete(post.id);
      if (!post.assetId) continue;
      this.postsByAsset.delete(post.assetId);
      const asset = await this.databaseStorage.getAsset(post.assetId);
      if (asset) await this.deleteOrTrash(asset, { permanent: true });
    }
  }

  // ---- Hash lists --------------------------------------------------------------------------
  // Lists and entries live in memory for the mock's lifetime. Uploads aren't matched against them.

  private readonly hashLists = new Map<string, HashList>();
  private readonly hashListEntries = new Map<string, HashListEntry>();

  private createHashList(body: Record<string, unknown>): HashList {
    checkHashListFields(body, true);
    const { description } = body;
    const name = body.name as string;
    const action = body.action as HashList["action"];
    const now = this.now();
    const list: HashList = {
      id: this.createId("hl"),
      projectId: this.projectId,
      name: name.trim(),
      description: typeof description === "string" ? description : null,
      action,
      createdAt: now,
      updatedAt: now,
    };
    this.hashLists.set(list.id, list);
    return list;
  }

  private listHashLists(query: URLSearchParams) {
    return createPage([...this.hashLists.values()], this.pageQuery(query), {
      scope: `hash-lists:${this.projectId}`,
      fail: this.pageFailure,
    });
  }

  private findHashList(hashListId: string): HashList {
    const list = this.hashLists.get(hashListId);
    if (!list) throw fail(API_ERROR_CODES.HASH_LIST_NOT_FOUND);
    return list;
  }

  private updateHashList(hashListId: string, body: Record<string, unknown>): HashList {
    checkHashListFields(body, false);
    const list = this.findHashList(hashListId);
    const updated: HashList = {
      ...list,
      ...(typeof body.name === "string" ? { name: body.name.trim() } : {}),
      ...(body.description !== undefined
        ? { description: (body.description as string | null) ?? null }
        : {}),
      ...(body.action === "flag" || body.action === "block" ? { action: body.action } : {}),
      updatedAt: this.now(),
    };
    this.hashLists.set(hashListId, updated);
    return updated;
  }

  private deleteHashList(hashListId: string): Record<string, never> {
    this.findHashList(hashListId);
    this.hashLists.delete(hashListId);
    for (const [id, entry] of this.hashListEntries) {
      if (entry.hashListId === hashListId) this.hashListEntries.delete(id);
    }
    return {};
  }

  private listHashListEntries(hashListId: string, query: URLSearchParams): HashListEntryPage {
    this.findHashList(hashListId);
    return createPage(
      [...this.hashListEntries.values()].filter((entry) => entry.hashListId === hashListId),
      this.pageQuery(query),
      { scope: `hash-list-entries:${hashListId}`, fail: this.pageFailure },
    );
  }

  private async addHashListEntry(
    hashListId: string,
    body: Record<string, unknown>,
  ): Promise<Answer> {
    let hash = typeof body.hash === "string" ? body.hash.trim().toLowerCase() : undefined;
    let quality = typeof body.quality === "number" ? body.quality : null;
    const assetId = typeof body.assetId === "string" ? body.assetId : undefined;
    // Like the API's schema, before the list is looked up.
    if (hash !== undefined && !/^[0-9a-f]{64}$/.test(hash))
      throw invalidField("validation/invalid-format", "hash", body.hash);
    if ((hash === undefined) === (assetId === undefined))
      throw invalidField("validation/invalid-value", "", body);
    const list = this.findHashList(hashListId);
    if (assetId) {
      const { content } = await this.findOwnAsset(assetId);
      if (!content.perceptualHash) throw fail(API_ERROR_CODES.HASH_LIST_ASSET_NOT_HASHED);
      hash = content.perceptualHash;
      quality = content.perceptualHashQuality ?? null;
    }
    const existing = [...this.hashListEntries.values()].find(
      (entry) => entry.hashListId === list.id && entry.hash === hash,
    );
    if (existing) return [200, existing];
    const entry: HashListEntry = {
      id: this.createId("hle"),
      projectId: this.projectId,
      hashListId: list.id,
      hash: hash!,
      quality,
      label: typeof body.label === "string" ? body.label : null,
      assetId: assetId ?? null,
      createdAt: this.now(),
    };
    this.hashListEntries.set(entry.id, entry);
    return [201, entry];
  }

  /**
   * The request's JSON body: `{}` without one or when it isn't JSON, as the API reads it. A body
   * that isn't an object is refused as the API's object schemas refuse it.
   */
  private json(request: MockRequest): Record<string, unknown> {
    if (request.bytes.byteLength === 0) return {};
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(request.bytes));
    } catch {
      return {};
    }
    if (!body || typeof body !== "object" || Array.isArray(body))
      throw invalidField("validation/invalid-type", "", body);
    return body as Record<string, unknown>;
  }

  /**
   * `GET /assets/:assetId`: a trashed asset is `asset/not-found` unless `includeTrashed=true`, which
   * needs `assets:trash` in the asset's folder whether or not it is in the trash.
   */
  private async retrieveAsset(assetId: string, query: URLSearchParams): Promise<Asset> {
    const raw = query.get("includeTrashed");
    if (raw !== null && raw !== "true" && raw !== "false")
      throw invalidField("validation/invalid-type", "includeTrashed", raw);
    const includeTrashed = raw === "true";
    const asset = await this.findOwnAsset(assetId, { includeTrashed });
    if (includeTrashed) await this.requireGrant("assets:trash", asset.folderId ?? null);
    return asset;
  }

  // ---- Query values ------------------------------------------------------------------------

  /** A whole number from the query, or `fallback` when absent; other values fail like zod. */
  /**
   * Like the API's query schema (GET_ASSET_QUERY_SCHEMA): `waitFor` is `decision`, and
   * `waitTimeout` a whole number of seconds from 1 to 30.
   */
  private checkDecisionWait(query: URLSearchParams): void {
    const waitFor = query.get("waitFor");
    if (waitFor !== null && waitFor !== "decision")
      throw invalidField("validation/invalid-value", "waitFor", waitFor);
    const waitTimeout = this.integer(query, "waitTimeout", 30);
    if (waitTimeout < 1) throw invalidField("validation/too-small", "waitTimeout", waitTimeout);
    if (waitTimeout > 30) throw invalidField("validation/too-big", "waitTimeout", waitTimeout);
  }

  private integer(query: URLSearchParams, name: string, fallback: number): number {
    const raw = query.get(name);
    if (raw === null) return fallback;
    const value = Number(raw);
    // Like the API's query coercion, a value the field still refuses keeps its string.
    if (raw.trim() === "" || !Number.isInteger(value))
      throw invalidField("validation/invalid-type", name, raw);
    return value;
  }

  /** A query field the API's schema reads with `z.coerce.number().int()` (see `coercedInteger`). */
  private coercedInteger(
    query: URLSearchParams,
    name: string,
    fallback: number,
    options: { positive?: boolean } = {},
  ): number {
    return coercedInteger(query.get(name) ?? undefined, name, options) ?? fallback;
  }

  /** The list's `sort`, from `fields`, as the API's `sortQueryField` reads it. */
  private sort(
    query: URLSearchParams,
    fields: readonly string[],
    max: number,
    options?: { allowMetadata?: boolean },
  ) {
    return parseSort(
      query.get("sort"),
      fields,
      max,
      (reason, field) =>
        invalidField(
          "validation/invalid-value",
          "sort",
          query.get("sort"),
          field,
          reason,
        ) as unknown as Error,
      options,
    );
  }

  private pageFailure = (
    code: "validation/too-small" | "validation/too-big" | "cursor/invalid",
    path?: string,
  ): Error =>
    (code === "cursor/invalid"
      ? fail(API_ERROR_CODES.CURSOR_INVALID)
      : invalidField(code, path ?? "pageSize", undefined)) as unknown as Error;

  /**
   * A cursor list's query, checked like CURSOR_PAGE_QUERY_SCHEMA before anything else: `pageSize`
   * from 1 to 100, and a `sort` of at most two fields from `createdAt` and `id`.
   */
  private pageQuery(
    query: URLSearchParams,
    sortFields: readonly string[] = ["createdAt", "id"],
    options?: { allowMetadata?: boolean },
  ) {
    const pageSize = this.integer(query, "pageSize", DEFAULT_PAGE_SIZE);
    if (pageSize < 1) throw invalidField("validation/too-small", "pageSize", pageSize);
    if (pageSize > 100) throw invalidField("validation/too-big", "pageSize", pageSize);
    return {
      pageSize,
      cursor: query.get("cursor") ?? undefined,
      sort: this.sort(query, sortFields, 2, options),
    };
  }

  // ---- Assets ------------------------------------------------------------------------------

  /**
   * The project's asset with this ID. Like the API (uzeAssetWithAccessOrThrow), an asset in the
   * trash acts as deleted unless `includeTrashed` asks for it: only the trash's own operations
   * (retrieving with `includeTrashed`, restoring, deleting for good) see it, and they check
   * `assets:trash` with `requireGrant`.
   */
  private async findOwnAsset(
    assetId: string,
    options: { includeTrashed?: boolean } = {},
  ): Promise<Asset> {
    if (!isId(assetId, "asset")) {
      throw fail(API_ERROR_CODES.VALIDATION_INVALID_REQUEST);
    }
    const asset = await this.databaseStorage.getAsset(assetId);
    if (
      !asset ||
      asset.projectId !== this.projectId ||
      (asset.trashedAt && !options.includeTrashed)
    ) {
      throw fail(API_ERROR_CODES.ASSET_NOT_FOUND);
    }
    return asset;
  }

  /**
   * `auth/permission-denied` unless the API key holds `action` in the folder, as the API's
   * permission check refuses it. The mock's default key has no grants and holds every permission,
   * as a full-access key does; give it grants (`grants`) to check what a narrower key may do.
   */
  private async requireGrant(action: PermissionAction, folderId: string | null): Promise<void> {
    if (this.grants.length === 0) return;
    const folders = await this.databaseStorage.listFolders(this.projectId);
    if (!permits(this.grants, action, folderId, folders))
      throw fail(API_ERROR_CODES.AUTH_PERMISSION_DENIED, { details: { permission: action } });
  }

  /**
   * `GET /projects/:projectId/assets/by-external-id/:externalId`: the asset outside the trash with
   * that external ID.
   */
  private async findByExternalId(externalId: string): Promise<Asset> {
    const assets = await this.databaseStorage.listAssets(this.projectId);
    const asset = assets.find((candidate) => holdsExternalId(candidate, externalId));
    if (!asset) throw fail(API_ERROR_CODES.ASSET_NOT_FOUND);
    return asset;
  }

  /**
   * The review the queue holds for an asset, or undefined when none is waiting. A review a
   * decision left waiting (`pendingReview`) gets its ID the first time it is read.
   */
  private pendingReviewOf(asset: Asset): AssetReviewRequest | undefined {
    const pending = asset.classification.moderation.pendingReview;
    if (!pending) {
      this.pendingReviews.delete(asset.id);
      return undefined;
    }
    let review = this.pendingReviews.get(asset.id);
    if (!review) {
      review = {
        id: this.createId("rev"),
        assetId: asset.id,
        reason: pending.reason,
        status: "pending",
        note: null,
        createdAt: pending.requestedAt,
      };
      this.pendingReviews.set(asset.id, review);
    }
    return review;
  }

  /**
   * `POST /assets/:assetId/review-requests`, like the API (publicPostAssetReviewRequest.ts and
   * getReportRefusal): a held asset is `asset/held`; a child asset, and a purged one or one whose
   * content is gone are `asset/not-reviewable` with that `reason`. A review already waiting is
   * returned unchanged with 200; otherwise a `reported` review is answered with 201. A decided
   * asset's review joins the queue at once, setting `pendingReview` and recording
   * `asset.review-requested` with the API key as its actor. An asset without a decision (still
   * uploading or processing, or failed) gets only the report: its review joins the queue once a
   * decision lands (`recordQueued`).
   */
  private async requestReview(
    assetId: string,
    body: Record<string, unknown>,
    by: typeof MOCK_API_KEY_ACTOR | typeof SYSTEM_ACTOR = MOCK_API_KEY_ACTOR,
  ): Promise<Answer> {
    const { note: rawNote, reporterId: rawReporterId } = body;
    if (rawReporterId !== undefined && typeof rawReporterId !== "string")
      throw invalidField("validation/invalid-type", "reporterId", rawReporterId);
    // Like the API's schema (REPORTER_ID_SCHEMA): trimmed, 1 to 256 characters.
    const reporterId = rawReporterId?.trim();
    if (reporterId !== undefined && !reporterId)
      throw invalidField("validation/too-small", "reporterId", reporterId);
    if (reporterId && reporterId.length > 256)
      throw invalidField("validation/too-big", "reporterId", reporterId);
    if (rawNote !== undefined && typeof rawNote !== "string") {
      throw invalidField("validation/invalid-type", "note", rawNote);
    }
    const note = rawNote?.trim();
    if (note !== undefined && !note) throw invalidField("validation/too-small", "note", note);
    if (note && note.length > MAX_DECISION_NOTE_LENGTH) {
      throw invalidField("validation/too-big", "note", note);
    }
    const asset = await this.findOwnAsset(assetId);
    if (asset.content.safetyHold) {
      throw fail(API_ERROR_CODES.ASSET_HELD, { details: { hold: "safety" } });
    }
    const decision = asset.classification.moderation.decision;
    const reason = asset.parentId
      ? "child-asset"
      : decision === "purged" || asset.content.status === "removed"
        ? "content-unavailable"
        : undefined;
    if (reason) throw fail(API_ERROR_CODES.ASSET_NOT_REVIEWABLE, { details: { reason } });
    const undecided =
      asset.upload.status === "uploading" ||
      asset.classification.status !== "completed" ||
      decision === null;
    const now = this.now();
    const reported = (reviewId: string) =>
      ({
        type: "reported",
        at: now,
        actor: { ...by, name: null },
        reviewId,
        note: note ?? null,
        reporterId: reporterId ?? null,
      }) as Extract<HistoryEntry, { type: "reported" }>;
    // Like the API, every report is recorded and sent, also one joining a review already waiting
    // or one an earlier report made before the decision.
    const waiting = this.reportsBeforeDecision.get(asset.id) ?? this.pendingReviewOf(asset);
    if (waiting) {
      const stored = await this.databaseStorage.updateAsset(
        this.appendHistory(asset, [reported(waiting.id)]),
      );
      this.recordReported(stored, reported(waiting.id));
      return [200, { ...waiting, note: note ?? null }];
    }
    const review: AssetReviewRequest = {
      id: this.createId("rev"),
      assetId: asset.id,
      reason: "reported",
      status: "pending",
      note: note ?? null,
      createdAt: now,
    };
    if (undecided) {
      // Like the API, only the report is recorded now: the review joins the queue, setting
      // `pendingReview`, once the decision lands.
      this.reportsBeforeDecision.set(asset.id, review);
      const stored = await this.databaseStorage.updateAsset(
        this.appendHistory(asset, [reported(review.id)]),
      );
      this.recordReported(stored, reported(review.id));
      return [201, review];
    }
    this.pendingReviews.set(asset.id, review);
    const pendingReview = {
      requestedAt: now,
      reason: "reported" as const,
      uncertainCategories: [],
    };
    // The report, then the queue entry it caused, at the same time.
    const stored = await this.databaseStorage.updateAsset(
      this.appendHistory(
        {
          ...asset,
          classification: {
            ...asset.classification,
            moderation: {
              ...asset.classification.moderation,
              pendingReview,
            },
          },
        },
        [
          reported(review.id),
          {
            type: "review-requested",
            at: now,
            actor: { ...by, name: null },
            reviewId: review.id,
            reason: "reported",
            uncertainCategories: [],
          } as HistoryEntry,
        ],
      ),
    );
    this.recordReported(stored, reported(review.id));
    this.recordReportReviewRequested(stored, review.id, by);
    return [201, review];
  }

  /** `asset.review-requested` for a report's review, with whoever reported it as its actor. */
  private recordReportReviewRequested(
    asset: Asset,
    reviewId: string,
    actor: TypedEvent["actor"] = MOCK_API_KEY_ACTOR,
  ): void {
    const moderation = asset.classification.moderation;
    this.pushEvent(
      {
        type: "asset.review-requested",
        severity: "low",
        assetId: asset.id,
        actor,
        facts: [
          assetNameFact(asset),
          { key: "asset-type", value: asset.type },
          { key: "review-id", value: reviewId },
          { key: "automated-status", value: moderation.decision },
          { key: "review-reason", value: "reported" },
          {
            key: "uncertain-categories",
            value: moderation.pendingReview?.uncertainCategories ?? [],
          },
        ],
      } as MockEventInput,
      asset.externalId ?? null,
    );
  }

  /**
   * The `asset.review-requested` of a report made before the decision, which joined the queue as
   * `recordQueued` stored it: like the API, after the decision's own events.
   */
  private recordReportJoinedQueue(asset: Asset): void {
    const review = this.reportsJoiningQueue.get(asset.id);
    if (!review) return;
    this.reportsJoiningQueue.delete(asset.id);
    this.recordReportReviewRequested(asset, review.id);
  }

  /** `asset.reported`, like the API (HumanReviewModel.ts `recordReported`). */
  private recordReported(asset: Asset, entry: Extract<HistoryEntry, { type: "reported" }>): void {
    this.pushEvent(
      {
        type: "asset.reported",
        severity: "low",
        assetId: asset.id,
        actor: entry.actor?.type === "system" ? SYSTEM_ACTOR : MOCK_API_KEY_ACTOR,
        facts: [
          assetNameFact(asset),
          { key: "asset-type", value: asset.type },
          { key: "review-id", value: entry.reviewId },
          { key: "note", value: entry.note },
          { key: "reporter-id", value: entry.reporterId },
        ],
      } as MockEventInput,
      asset.externalId ?? null,
    );
  }

  /**
   * Like the API (listedAssetCondition): the trash is left out unless `trashed=true` lists only
   * it, and previous versions, replaced by a newer upload with their external ID, never listed.
   */
  private async listAssets(query: URLSearchParams, clientClaims?: ClientTokenClaims) {
    const rawTrashed = query.get("trashed");
    if (rawTrashed !== null && rawTrashed !== "true" && rawTrashed !== "false")
      throw invalidField("validation/invalid-type", "trashed", rawTrashed);
    const trashed = rawTrashed === "true";
    if (clientClaims && trashed) throw fail(API_ERROR_CODES.AUTH_PERMISSION_DENIED);
    const { uploaderId } = this.assetSourceFilters(query);
    const folders = await this.databaseStorage.listFolders(this.projectId);
    const rawFolderId = query.get("folderId");
    const folderIdFilter =
      rawFolderId === null
        ? undefined
        : rawFolderId === "null" || rawFolderId === ""
          ? null
          : rawFolderId;
    const rawAccept = query.get("accept");
    const acceptPatterns = rawAccept ? parseClientTokenAccept(rawAccept) : undefined;
    const tokenAccept = clientClaims?.r?.t ? parseClientTokenAccept(clientClaims.r.t) : undefined;
    const rootFolderId = clientClaims?.r?.f ?? null;
    if (rootFolderId && !folders.some((f) => f.id === rootFolderId)) {
      throw fail(API_ERROR_CODES.CLIENT_TOKEN_INVALID);
    }
    const subtree = rootFolderId ? new Set(this.subtreeIds(folders, rootFolderId)) : undefined;
    if (folderIdFilter !== undefined) {
      if (folderIdFilter === null) {
        if (rootFolderId !== null) throw fail(API_ERROR_CODES.FOLDER_NOT_FOUND);
      } else if (subtree && !subtree.has(folderIdFilter)) {
        throw fail(API_ERROR_CODES.FOLDER_NOT_FOUND);
      } else if (!clientClaims) {
        await this.findOwnFolder(folderIdFilter);
      }
    }
    const canTrash = (folderId: string | null) =>
      this.grants.length === 0 || permits(this.grants, "assets:trash", folderId, folders);
    if (
      trashed &&
      this.grants.length > 0 &&
      !this.grants.some((grant) => permits([grant], "assets:trash", grant.folderId, folders))
    )
      throw fail(API_ERROR_CODES.AUTH_PERMISSION_DENIED, {
        details: { permission: "assets:trash" },
      });
    let assets = (await this.databaseStorage.listAssets(this.projectId)).filter((asset) => {
      if (
        Boolean(asset.trashedAt) !== trashed ||
        (trashed && !canTrash(asset.folderId ?? null)) ||
        asset.replacedByAssetId ||
        (uploaderId !== null && asset.uploaderId !== uploaderId)
      ) {
        return false;
      }
      if (folderIdFilter !== undefined && (asset.folderId ?? null) !== folderIdFilter) return false;
      if (acceptPatterns && !clientTokenAcceptsType(acceptPatterns, asset.content.format ?? "")) {
        return false;
      }
      if (clientClaims) {
        if (
          asset.parentId !== null ||
          asset.classification.moderation.decision !== "allowed" ||
          asset.content.safetyHold ||
          asset.content.status !== "stored" ||
          asset.type === "website"
        ) {
          return false;
        }
        if (subtree && (!asset.folderId || !subtree.has(asset.folderId))) return false;
        if (tokenAccept && !clientTokenAcceptsType(tokenAccept, asset.content.format ?? "")) {
          return false;
        }
      }
      return true;
    });
    const page = this.pageQuery(query, ["createdAt", "id"], { allowMetadata: true });
    const metadataFields = this.metadataFieldList as MetadataFieldsResource["fields"];
    const metadataById = new Map(metadataFields.map((field) => [field.id, field]));
    const sortMetadataTypes: Array<[string, string]> = [];
    for (const order of page.sort ?? []) {
      const metadataFieldId = parseMetadataSelector(order.field);
      if (metadataFieldId !== undefined) {
        const definition = metadataById.get(metadataFieldId);
        if (!definition) {
          throw fail(API_ERROR_CODES.ORDERING_UNSUPPORTED_FIELD, {
            message: `Unknown ordering field: ${order.field}`,
          });
        }
        sortMetadataTypes.push([metadataFieldId, definition.type]);
      }
    }
    const filter = query.get("filter") ?? undefined;
    try {
      assets = filterAssets(assets, filter, metadataFields);
    } catch (error) {
      if (error instanceof MockInvalidFilter) throw fail(API_ERROR_CODES.FILTER_INVALID);
      throw error;
    }
    const result = createPage(assets, page, {
      scope: JSON.stringify([
        clientClaims ? "client" : "api",
        this.projectId,
        uploaderId,
        folderIdFilter ?? null,
        rawAccept ?? null,
        filter ?? null,
        trashed,
        sortMetadataTypes,
      ]),
      fail: this.pageFailure,
      resolveSortField: (fieldName) => {
        const metadataFieldId = parseMetadataSelector(fieldName);
        if (metadataFieldId === undefined) return undefined;
        const field = metadataById.get(metadataFieldId);
        if (!field) return undefined;
        return {
          nullable: true,
          isCursorValue: (value) =>
            value === null ||
            (field.type === "number"
              ? typeof value === "number" && Number.isFinite(value)
              : typeof value === "string"),
          readValue: (asset) => readMetadataValue(asset, field),
        };
      },
    });
    return clientClaims
      ? { ...result, items: result.items.map((asset) => this.toClientAsset(asset)) }
      : result;
  }

  private assetSourceFilters(query: URLSearchParams) {
    const uploaderId = query.get("uploaderId");
    if (uploaderId !== null && !isId(uploaderId, "upl"))
      throw invalidField("validation/invalid-format", "uploaderId", uploaderId);
    return { uploaderId };
  }

  /**
   * Keyword search like the API's: every whitespace-separated token must appear,
   * case-insensitively, in the asset's name, ID, external ID, tags, type, content format or
   * extension, moderation status, or retained text while its content is stored. There is no
   * semantic search.
   */
  private async searchAssets(params: URLSearchParams, clientClaims?: ClientTokenClaims) {
    // Like the API's query schema: a trimmed query of 1 to 200 characters, 1 to 20 results.
    const rawQuery = params.get("query");
    if (rawQuery === null) throw invalidField("validation/invalid-type", "query", undefined);
    const query = rawQuery.trim();
    if (!query) throw invalidField("validation/too-small", "query", query);
    if (query.length > MAX_SEARCH_QUERY_LENGTH)
      throw invalidField("validation/too-big", "query", query);
    const pageSize = this.coercedInteger(params, "pageSize", 10);
    if (pageSize < 1) throw invalidField("validation/too-small", "pageSize", pageSize);
    if (pageSize > MAX_SEARCH_PAGE_SIZE)
      throw invalidField("validation/too-big", "pageSize", pageSize);
    const { uploaderId } = this.assetSourceFilters(params);
    const folders = await this.databaseStorage.listFolders(this.projectId);
    const rootFolderId = clientClaims?.r?.f ?? null;
    const tokenSubtree = rootFolderId ? new Set(this.subtreeIds(folders, rootFolderId)) : undefined;
    const requestedFolderId = params.get("folderId");
    let filterSubtree: Set<string> | undefined;
    if (requestedFolderId) {
      if (tokenSubtree && !tokenSubtree.has(requestedFolderId)) {
        throw fail(API_ERROR_CODES.FOLDER_NOT_FOUND);
      }
      if (!folders.some((f) => f.id === requestedFolderId)) {
        throw fail(API_ERROR_CODES.FOLDER_NOT_FOUND);
      }
      filterSubtree = new Set(this.subtreeIds(folders, requestedFolderId));
    }
    const rawAccept = params.get("accept");
    const acceptPatterns = rawAccept ? parseClientTokenAccept(rawAccept) : undefined;
    const tokenAccept = clientClaims?.r?.t ? parseClientTokenAccept(clientClaims.r.t) : undefined;
    const assets = (await this.databaseStorage.listAssets(this.projectId)).filter((asset) => {
      if (uploaderId !== null && asset.uploaderId !== uploaderId) return false;
      if (filterSubtree && (!asset.folderId || !filterSubtree.has(asset.folderId))) return false;
      if (acceptPatterns && !clientTokenAcceptsType(acceptPatterns, asset.content.format ?? "")) {
        return false;
      }
      if (clientClaims) {
        if (
          asset.parentId !== null ||
          asset.trashedAt ||
          asset.replacedByAssetId ||
          asset.classification.moderation.decision !== "allowed" ||
          asset.content.safetyHold ||
          asset.content.status !== "stored" ||
          asset.type === "website"
        ) {
          return false;
        }
        if (tokenSubtree && (!asset.folderId || !tokenSubtree.has(asset.folderId))) return false;
        if (tokenAccept && !clientTokenAcceptsType(tokenAccept, asset.content.format ?? "")) {
          return false;
        }
      }
      return true;
    });
    const rawMode = params.get("mode") ?? "hybrid";
    if (rawMode !== "keyword" && rawMode !== "semantic" && rawMode !== "hybrid") {
      throw invalidField("validation/invalid-value", "mode", rawMode);
    }
    const mode: "keyword" | "semantic" | "hybrid" = rawMode;
    const rawCursor = params.get("cursor");
    const cursorFilter = {
      query,
      mode,
      uploaderId: uploaderId ?? undefined,
      folderId: requestedFolderId ?? undefined,
      accept: rawAccept ?? undefined,
    };
    let offset = 0;
    if (rawCursor !== null) {
      if (rawCursor.length === 0 || rawCursor.length > 2048) {
        throw fail(API_ERROR_CODES.CURSOR_INVALID);
      }
      const decoded = decodeAssetSearchCursor(rawCursor, cursorFilter);
      if (decoded === null) throw fail(API_ERROR_CODES.CURSOR_INVALID);
      offset = decoded;
    }
    const extractedTexts = new Map(
      await Promise.all(
        assets.map(async (asset) => [asset.id, await this.searchText(asset)] as const),
      ),
    );
    const allItems = searchAssets(assets, extractedTexts, query);
    const page = allItems.slice(offset, offset + pageSize);
    const hasMore = offset + pageSize < allItems.length;
    const nextCursor = hasMore
      ? encodeAssetSearchCursor({ ...cursorFilter, offset: offset + pageSize })
      : null;
    const items = clientClaims
      ? page.map((item) => ({ ...item, asset: this.toClientAsset(item.asset) }))
      : page;
    return { query, items, semanticStatus: "disabled", nextCursor, hasMore };
  }

  private async listChildren(assetId: string, query: URLSearchParams) {
    const parent = await this.findOwnAsset(assetId);
    const assets = await this.databaseStorage.listAssets(this.projectId);
    return createPage(
      assets.filter((asset) => asset.parentId === parent.id),
      this.pageQuery(query),
      { scope: parent.id, fail: this.pageFailure },
    );
  }

  /**
   * An asset's findings timeline, as the API lists it (publicGetAssetTimeline.ts): refused while a
   * safety hold is on. The mock analyses no audio or video, so it keeps no segments: every
   * timeline is empty, and no cursor continues one.
   */
  private async listTimeline(assetId: string, query: URLSearchParams) {
    const asset = await this.findOwnAsset(assetId);
    const pageSize = this.integer(query, "pageSize", DEFAULT_PAGE_SIZE);
    if (pageSize < 1) throw invalidField("validation/too-small", "pageSize", pageSize);
    if (pageSize > 100) throw invalidField("validation/too-big", "pageSize", pageSize);
    if (asset.content.safetyHold) {
      throw fail(API_ERROR_CODES.ASSET_HELD, { details: { hold: "safety" } });
    }
    if (query.get("cursor") !== null) throw fail(API_ERROR_CODES.CURSOR_INVALID);
    return { items: [], nextCursor: null, hasMore: false };
  }

  private assertValidMetadata(metadata: unknown) {
    checkMetadata(metadata);
    if (!isPlainObject(metadata) && !Array.isArray(metadata)) return;
    const cleaned = cleanMetadata(metadata);
    const issues = validateAssetMetadataAgainstFields(
      cleaned,
      this.metadataFieldList as MetadataFieldsResource["fields"],
    );
    if (!issues.length) return;
    throw new ApiFailure(
      400,
      API_ERROR_CODES.VALIDATION_INVALID_REQUEST,
      issues.length === 1
        ? `${issues[0]!.path}: ${issues[0]!.message}`
        : `The request has ${issues.length} problems; details.issues lists each.`,
      { issues },
    );
  }

  private async updateAsset(assetId: string, body: Record<string, unknown>): Promise<Asset> {
    // Like the API's strict schema: a field the asset can't be updated with is refused.
    rejectUnknownKeys(body, "", ASSET_UPDATE_KEYS);
    this.assertValidMetadata(body.metadata);
    if (body.name === null) throw invalidField("validation/invalid-type", "name", body.name);
    if (body.altText !== undefined && body.altText !== null && typeof body.altText !== "string") {
      throw invalidField("validation/invalid-type", "altText", body.altText);
    }
    const asset = await this.findOwnAsset(assetId);
    // Like the API: an externalId stays unique in the project; `null` clears a field.
    if (body.externalId) {
      const assets = await this.databaseStorage.listAssets(this.projectId);
      const holder = assets.find(
        (other) => other.id !== asset.id && holdsExternalId(other, body.externalId as string),
      );
      if (holder) throw duplicateExternalId(holder);
    }
    const nextMetadata =
      body.metadata === undefined
        ? {}
        : { metadata: body.metadata === null ? {} : cleanMetadata(body.metadata) };
    return this.databaseStorage.updateAsset({
      ...asset,
      ...body,
      ...nextMetadata,
      updatedAt: this.now(),
    });
  }

  /**
   * Like the API (deleteOrTrashAsset): into the project's trash, with its child assets, recording
   * `asset.trashed`; or for good, recording `asset.deleted`, with `permanent=true` (which also
   * needs `assets:trash`) or when the project keeps no trash (`trashRetentionDays` 0). An asset in
   * the trash acts as deleted: only `permanent` finds it.
   */
  private async deleteAsset(
    assetId: string,
    query: URLSearchParams,
  ): Promise<{ asset: Asset | null }> {
    const rawPermanent = query.get("permanent");
    if (rawPermanent !== null && rawPermanent !== "true" && rawPermanent !== "false")
      throw invalidField("validation/invalid-type", "permanent", rawPermanent);
    const permanent = rawPermanent === "true";
    const asset = await this.findOwnAsset(assetId, { includeTrashed: permanent });
    if (asset.parentId) throw fail(API_ERROR_CODES.ASSET_CHILD_NOT_DELETABLE);
    // Deleting for good bypasses the trash, so it needs the trash's permission even out of it.
    if (permanent) await this.requireGrant("assets:trash", asset.folderId ?? null);
    return { asset: await this.deleteOrTrash(asset, { permanent }) };
  }

  /** Trashes the asset and returns it, or deletes it for good and returns `null`. */
  private async deleteOrTrash(
    asset: Asset,
    { batchId, permanent = false }: { batchId?: string; permanent?: boolean } = {},
  ): Promise<Asset | null> {
    if (permanent || this.toProjectSettings().settings.trashRetentionDays === 0) {
      await this.deleteAssetTree(asset);
      await this.unlinkDeletedVersion(asset);
      this.recordLifecycleEvent("asset.deleted", asset, { batchId });
      return null;
    }
    const trashed = await this.setTrashedAt(asset, this.now());
    this.recordLifecycleEvent("asset.trashed", trashed, { batchId });
    return trashed;
  }

  /**
   * `POST /assets/:assetId/restore`: brings a trashed asset back with its child assets, recording
   * `asset.restored`; `asset/not-trashed` for one that isn't in the trash.
   */
  private async restoreAsset(assetId: string): Promise<Asset> {
    const asset = await this.findOwnAsset(assetId, { includeTrashed: true });
    await this.requireGrant("assets:trash", asset.folderId ?? null);
    if (!asset.trashedAt) throw fail(API_ERROR_CODES.ASSET_NOT_TRASHED);
    // Like the API: an asset whose externalId a live asset took while it was in the trash stays
    // there until that externalId is free again.
    const holder = await this.externalIdHolder(asset);
    if (holder)
      throw fail(API_ERROR_CODES.ASSET_EXTERNAL_ID_TAKEN, { details: { assetId: holder.id } });
    return this.restoreTrashed(asset);
  }

  /**
   * `POST /assets/:assetId/rollback`, as the API makes an earlier version current again
   * (rollbackAssetVersion): the versions after it leave the chain as standalone assets without an
   * external ID, and it takes the external ID back.
   */
  private async rollbackVersion(assetId: string): Promise<Asset> {
    const asset = await this.findOwnAsset(assetId);
    if (asset.externalId && !asset.replacedByAssetId) return asset;
    const externalId = asset.versionExternalId;
    if (!asset.replacedByAssetId || !externalId) throw notRestorable("not-a-version");
    if (asset.content.status === "removed") throw notRestorable("content-removed");
    const { moderation } = asset.classification;
    const approved =
      (moderation.decision === "allowed" || moderation.decision === "limited") &&
      asset.classification.faceDetection?.requirement !== "not-met" &&
      moderation.pendingReview?.reason !== "held" &&
      moderation.pendingReview?.reason !== "uncertain";
    if (!approved) throw notRestorable("not-approved");
    const now = this.now();
    let holder: Asset | undefined;
    const seen = new Set([asset.id]);
    for (
      let newer = await this.databaseStorage.getAsset(asset.replacedByAssetId);
      newer && !seen.has(newer.id);
      newer = newer.replacedByAssetId
        ? await this.databaseStorage.getAsset(newer.replacedByAssetId)
        : undefined
    ) {
      seen.add(newer.id);
      if (holdsExternalId(newer, externalId)) holder = newer;
      await this.databaseStorage.updateAsset({
        ...newer,
        externalId: null,
        versionExternalId: null,
        previousAssetId: null,
        replacedByAssetId: null,
        updatedAt: now,
      });
    }
    const current = await this.databaseStorage.updateAsset({
      ...asset,
      externalId,
      versionExternalId: null,
      replacedByAssetId: null,
      updatedAt: now,
    });
    if (holder)
      this.recordLifecycleEvent("asset.replaced", holder, { replacedByAssetId: asset.id });
    return current;
  }

  /** The live asset other than `asset` that holds `asset`'s externalId, if any. */
  private async externalIdHolder(asset: Asset): Promise<Asset | undefined> {
    if (!asset.externalId) return undefined;
    const assets = await this.databaseStorage.listAssets(this.projectId);
    return assets.find(
      (other) => other.id !== asset.id && holdsExternalId(other, asset.externalId),
    );
  }

  private async restoreTrashed(asset: Asset, batchId?: string): Promise<Asset> {
    const restored = await this.setTrashedAt(asset, null);
    this.recordLifecycleEvent("asset.restored", restored, { batchId });
    return restored;
  }

  /** Sets `trashedAt` on the asset and its child assets, as the API's trash does. */
  private async setTrashedAt(asset: Asset, trashedAt: number | null): Promise<Asset> {
    const now = this.now();
    for (const id of await this.descendantIds(asset)) {
      const child = await this.databaseStorage.getAsset(id);
      if (child) await this.databaseStorage.updateAsset({ ...child, trashedAt, updatedAt: now });
    }
    return this.databaseStorage.updateAsset({ ...asset, trashedAt, updatedAt: now });
  }

  /** The IDs of the asset's descendants: its child assets, theirs, and so on. */
  private async descendantIds(asset: Asset): Promise<string[]> {
    const assets = await this.databaseStorage.listAssets(this.projectId);
    const found = new Set([asset.id]);
    for (let added = true; added; ) {
      added = false;
      for (const other of assets) {
        if (other.parentId && found.has(other.parentId) && !found.has(other.id)) {
          found.add(other.id);
          added = true;
        }
      }
    }
    found.delete(asset.id);
    return [...found];
  }

  /** The asset an upload with `returnExisting` returns instead of being stored, if there is one. */
  private async findExistingAsset(fields: UploadFields): Promise<Asset | undefined> {
    const { returnExisting, externalId, overwrite, parentId } = fields;
    if (returnExisting === undefined || returnExisting === null) return undefined;
    if (typeof returnExisting !== "boolean")
      throw invalidField("validation/invalid-type", "returnExisting", returnExisting);
    // A bundle's sub-asset is refused for it by `asBundleSubAsset`
    if (!returnExisting || parentId) return undefined;
    if (!externalId || overwrite || fields.part || fields.type === "bundle")
      throw fail(API_ERROR_CODES.VALIDATION_INVALID_REQUEST, {
        message: "returnExisting needs an externalId, and one whole upload that isn't an overwrite",
        details: { field: "returnExisting" },
      });
    const assets = await this.databaseStorage.listAssets(this.projectId);
    return assets.find((asset) => holdsExternalId(asset, externalId));
  }

  /**
   * The `externalId` and `versionExternalId` an upload is stored with, as the API resolves them
   * (resolveOverwriteExternalId): without `overwrite`, an external ID another asset holds is
   * refused with `asset/duplicate-external-id`; with it, that external ID is only claimed, for
   * `settleVersion` to take over once the upload is approved.
   */
  private async resolveOverwriteExternalId(
    fields: UploadFields,
  ): Promise<{ externalId: string | null; versionExternalId: string | null }> {
    const { externalId, overwrite } = fields;
    if (overwrite !== undefined && overwrite !== null && typeof overwrite !== "boolean")
      throw invalidField("validation/invalid-type", "overwrite", overwrite);
    if (overwrite && !externalId)
      throw fail(API_ERROR_CODES.VALIDATION_INVALID_REQUEST, {
        message: "overwrite needs the externalId of the asset to replace",
        details: { field: "overwrite" },
      });
    if (!externalId) return { externalId: null, versionExternalId: null };
    const assets = await this.databaseStorage.listAssets(this.projectId);
    const holder = assets.find((asset) => holdsExternalId(asset, externalId));
    if (!holder) return { externalId, versionExternalId: null };
    if (!overwrite) throw duplicateExternalId(holder);
    return { externalId: null, versionExternalId: externalId };
  }

  /**
   * Like the API (settleAssetVersion), after every decision: an overwrite upload still claiming
   * its external ID takes it over once it is approved (allowed or limited, and not held for a
   * person to decide). The earlier holder gives it up, keeping `versionExternalId` and recording
   * `replacedByAssetId` and `asset.replaced`; the new asset records `previousAssetId`. A refused
   * upload keeps waiting, so a reviewer who later allows it moves the external ID then.
   */
  private async settleVersion(asset: Asset): Promise<Asset> {
    const moderation = asset.classification.moderation;
    const claiming = Boolean(
      asset.versionExternalId &&
        !asset.externalId &&
        !asset.previousAssetId &&
        !asset.replacedByAssetId &&
        !asset.parentId &&
        !asset.trashedAt,
    );
    const approved =
      (moderation.decision === "allowed" || moderation.decision === "limited") &&
      asset.classification.faceDetection?.requirement !== "not-met" &&
      moderation.pendingReview?.reason !== "held" &&
      moderation.pendingReview?.reason !== "uncertain";
    if (!claiming || !approved || asset.content.status === "removed") return asset;
    const externalId = asset.versionExternalId!;
    const now = this.now();
    const assets = await this.databaseStorage.listAssets(this.projectId);
    const previous = assets.find(
      (other) => other.id !== asset.id && holdsExternalId(other, externalId),
    );
    if (previous) {
      await this.databaseStorage.updateAsset({
        ...previous,
        externalId: null,
        versionExternalId: externalId,
        replacedByAssetId: asset.id,
        updatedAt: now,
      });
    }
    const current = await this.databaseStorage.updateAsset({
      ...asset,
      externalId,
      previousAssetId: previous?.id ?? null,
      updatedAt: now,
    });
    if (previous)
      this.recordLifecycleEvent("asset.replaced", previous, {
        actor: AUTOMATED_ACTOR,
        replacedByAssetId: asset.id,
      });
    return current;
  }

  /**
   * Keeps a version chain whole when a version is deleted for good, as the API does
   * (unlinkDeletedVersion): its newer version now replaces its older one.
   */
  private async unlinkDeletedVersion(asset: Asset): Promise<void> {
    const now = this.now();
    const older = asset.previousAssetId
      ? await this.databaseStorage.getAsset(asset.previousAssetId)
      : undefined;
    const newer = asset.replacedByAssetId
      ? await this.databaseStorage.getAsset(asset.replacedByAssetId)
      : undefined;
    if (older)
      await this.databaseStorage.updateAsset({
        ...older,
        replacedByAssetId: asset.replacedByAssetId ?? null,
        updatedAt: now,
      });
    if (newer)
      await this.databaseStorage.updateAsset({
        ...newer,
        previousAssetId: asset.previousAssetId ?? null,
        updatedAt: now,
      });
  }

  /**
   * `GET /assets/:assetId/versions`, as the API lists them (listAssetVersions): newest first, from
   * the version holding the external ID back through each one it replaced. `cursor` is the ID of
   * the next, older version, as `nextCursor` gave it.
   */
  private async listVersions(assetId: string, query: URLSearchParams) {
    const asset = await this.findOwnAsset(assetId);
    const pageSize = this.coercedInteger(query, "pageSize", DEFAULT_PAGE_SIZE);
    if (pageSize < 1) throw invalidField("validation/too-small", "pageSize", pageSize);
    if (pageSize > 100) throw invalidField("validation/too-big", "pageSize", pageSize);
    const inProject = async (id: string | null | undefined) => {
      if (!id) return undefined;
      const found = await this.databaseStorage.getAsset(id);
      return found?.projectId === this.projectId ? found : undefined;
    };
    const cursor = query.get("cursor");
    let next: Asset | undefined;
    if (cursor) {
      next = await inProject(cursor);
    } else {
      next = asset;
      const seen = new Set([asset.id]);
      for (let newer = await inProject(asset.replacedByAssetId); newer; ) {
        if (seen.has(newer.id)) break;
        seen.add(newer.id);
        next = newer;
        newer = await inProject(newer.replacedByAssetId);
      }
    }
    const items: Asset[] = [];
    const seen = new Set<string>();
    while (next && items.length < pageSize && !seen.has(next.id)) {
      seen.add(next.id);
      items.push(next);
      next = await inProject(next.previousAssetId);
    }
    const nextCursor = next && !seen.has(next.id) ? next.id : null;
    return { items, nextCursor, hasMore: nextCursor !== null };
  }

  /**
   * `GET /assets/:assetId/similar` (publicGetSimilarAssets.ts). The mock keeps no search index or
   * perceptual hashes, so it finds no similar assets and says so with `status: "unavailable"`, as
   * the API does where similarity search isn't available.
   */
  private async findSimilar(assetId: string, query: URLSearchParams) {
    await this.findOwnAsset(assetId);
    const mode = query.get("mode") ?? "similar";
    if (mode !== "similar" && mode !== "duplicates")
      throw invalidField("validation/invalid-value", "mode", mode);
    const pageSize = this.coercedInteger(query, "pageSize", 10);
    if (pageSize < 1) throw invalidField("validation/too-small", "pageSize", pageSize);
    if (pageSize > 20) throw invalidField("validation/too-big", "pageSize", pageSize);
    return { mode, items: [], status: "unavailable" as const };
  }

  private async moveAsset(assetId: string, body: Record<string, unknown>): Promise<Asset> {
    const asset = await this.findOwnAsset(assetId);
    // Like the API, a child asset stays in its parent's folder, moving only with it.
    if (asset.parentId) throw fail(API_ERROR_CODES.ASSET_CHILD_NOT_MOVABLE);
    const { folder } = body as Pick<UploadFields, "folder">;
    if (folder ? body.folderId : body.folderId === undefined)
      throw fail(API_ERROR_CODES.VALIDATION_INVALID_REQUEST, {
        message: "Send either folderId or folder",
        details: { field: "folderId" },
      });
    if (folder) {
      checkUploadFolder({ folder });
      return this.moveWithChildren(asset, (await this.findFolderPath(folder)) ?? null);
    }
    const folderId = (body.folderId as string | null) ?? null;
    if (folderId !== null && !(await this.resolveFolder(folderId))) {
      throw fail(API_ERROR_CODES.FOLDER_NOT_FOUND);
    }
    return this.moveWithChildren(asset, folderId);
  }

  /** Files an asset and every asset extracted from it, a generation at a time, in `folderId`. */
  private async moveWithChildren(asset: Asset, folderId: string | null): Promise<Asset> {
    const assets = await this.databaseStorage.listAssets(this.projectId);
    const updatedAt = this.now();
    for (let parents = new Set([asset.id]); parents.size; ) {
      const children = assets.filter((other) => other.parentId && parents.has(other.parentId));
      for (const child of children)
        await this.databaseStorage.updateAsset({ ...child, folderId, updatedAt });
      parents = new Set(children.map((child) => child.id));
    }
    return this.databaseStorage.updateAsset({ ...asset, folderId, updatedAt });
  }

  private async retryAsset(assetId: string): Promise<Asset> {
    const asset = await this.findOwnAsset(assetId);
    if (
      asset.classification.status !== "failed" ||
      asset.classification.moderation.decision !== null
    ) {
      throw fail(API_ERROR_CODES.ASSET_NOT_RETRYABLE);
    }
    if (asset.content.status === "removed") {
      throw fail(API_ERROR_CODES.ASSET_CONTENT_UNAVAILABLE);
    }
    // Like the API: back to processing, to be moderated again, with an `asset.retried` event.
    const retried = await this.databaseStorage.updateAsset(
      await this.applyOutcome(asset, "pending"),
    );
    this.recordLifecycleEvent("asset.retried", retried);
    return this.moderateStored(retried, "retry");
  }

  /**
   * Checks the request and every asset like the API (an ID that is not an asset ID is
   * `validation/invalid-format`, an unknown one `asset/not-found`, a child asset named to
   * `delete` or `restore` `asset/child-not-deletable` and to `move` `asset/child-not-movable`, a
   * `move` to an unknown folder
   * `folder/not-found`, and each refuses the whole batch), then applies the operation at once
   * instead of in the background: `delete` trashes or deletes each asset as `assets.delete` does,
   * and `delete-permanently` deletes it for good as `assets.delete` with `permanent` does;
   * `restore` restores each trashed asset; `auto-tag` has each asset ask for automatic tagging and
   * describes it in place (`requestAutoTagging`); `remove-content` removes the content like
   * `removeContent`; `add-tags`, `remove-tags`, `move` and `update-metadata` edit each asset and
   * record no event. Each event carries the batch's `batch-id` fact. Mock assets carry no safety
   * holds, so none is skipped.
   */
  private async batch(body: Record<string, unknown>) {
    const { assetIds, operation, tags, folderId, visibility, metadata } = body;
    if (!Array.isArray(assetIds))
      throw invalidField("validation/invalid-type", "assetIds", assetIds);
    if (assetIds.length === 0) throw invalidField("validation/too-small", "assetIds", assetIds);
    if (assetIds.length > 500) throw invalidField("validation/too-big", "assetIds", assetIds);
    assetIds.forEach((assetId: unknown, index) => {
      if (typeof assetId !== "string")
        throw invalidField("validation/invalid-type", `assetIds.${index}`, assetId);
      if (!isId(assetId, "asset"))
        throw invalidField("validation/invalid-format", `assetIds.${index}`, assetId);
    });
    if (!(ASSET_BATCH_OPERATIONS as readonly unknown[]).includes(operation)) {
      throw invalidField("validation/invalid-value", "operation", operation);
    }
    checkBatchArguments({ tags, folderId, visibility, metadata });
    // Like the API's schema, each operation takes the one argument it needs and no other.
    const needed = BATCH_ARGUMENTS[operation as string];
    if (needed && body[needed] === undefined)
      throw invalidField("validation/invalid-value", needed, undefined);
    for (const field of ["tags", "folderId", "visibility", "metadata"] as const) {
      if (field !== needed && body[field] !== undefined)
        throw invalidField("validation/invalid-value", field, body[field]);
    }
    if (operation === "update-metadata") this.assertValidMetadata(metadata);
    if (operation === "move" && typeof folderId === "string") await this.findOwnFolder(folderId);
    const assets: Asset[] = [];
    // Like the API, only restoring and deleting for good see assets in the trash, and both need
    // `assets:trash`: deleting for good bypasses the trash, so wherever the asset is.
    const includeTrashed = operation === "delete-permanently" || operation === "restore";
    for (const assetId of new Set(assetIds as string[])) {
      const asset = await this.findOwnAsset(assetId, { includeTrashed });
      if (includeTrashed) await this.requireGrant("assets:trash", asset.folderId ?? null);
      // A child is part of its parent's one decision: deleted and restored only with it.
      if (
        (operation === "delete" || operation === "delete-permanently" || operation === "restore") &&
        asset.parentId
      )
        throw fail(API_ERROR_CODES.ASSET_CHILD_NOT_DELETABLE);
      if (operation === "move" && asset.parentId)
        throw fail(API_ERROR_CODES.ASSET_CHILD_NOT_MOVABLE);
      assets.push(asset);
    }
    const batchId = this.createId("batch");
    for (const asset of assets) {
      switch (operation) {
        case "delete":
          await this.deleteOrTrash(asset, { batchId });
          break;
        case "delete-permanently":
          await this.deleteOrTrash(asset, { batchId, permanent: true });
          break;
        case "auto-tag":
          await this.requestAutoTagging(asset);
          break;
        case "restore":
          // Like the API, an asset whose externalId a live asset holds stays in the trash.
          if (asset.trashedAt && !(await this.externalIdHolder(asset)))
            await this.restoreTrashed(asset, batchId);
          break;
        case "remove-content":
          await this.removeContent(asset, batchId);
          break;
        case "move":
          // Its children move with it.
          await this.moveWithChildren(asset, (folderId as string | null | undefined) ?? null);
          break;
        default: {
          const edited = batchEditedValues(asset, operation as string, {
            tags: tags as string[] | undefined,
            folderId: folderId as string | null | undefined,
            visibility: visibility as Asset["visibility"] | undefined,
            metadata: metadata as Record<string, unknown> | undefined,
          });
          if (edited)
            await this.databaseStorage.updateAsset({ ...asset, ...edited, updatedAt: this.now() });
        }
      }
    }
    return { batchId, status: "queued", assetCount: assets.length };
  }

  /**
   * Removes an asset's content like the API: the record and report stay; stored content,
   * extracted text and the placeholder go. Content already removed keeps its reason, and an
   * `asset.content-removed` event is recorded either way.
   */
  private async removeContent(asset: Asset, batchId?: string): Promise<Asset> {
    await this.imageStorage.deleteContent(asset.id);
    let removed = asset;
    if (asset.content.status === "removed") {
      if (asset.content.rendered || asset.content.preview) {
        removed = await this.databaseStorage.updateAsset({
          ...asset,
          content: { ...asset.content, ...NO_RENDERING },
        });
      }
    } else {
      const now = this.now();
      const withEntry = this.appendHistory(asset, [
        {
          type: "content-removed",
          at: now,
          actor: MOCK_API_KEY_HISTORY_ACTOR,
          reason: "requested",
        } as HistoryEntry,
      ]);
      removed = await this.databaseStorage.updateAsset({
        ...withEntry,
        context: null,
        content: {
          ...asset.content,
          status: "removed",
          removalReason: "requested",
          updatedAt: now,
          extractedText: null,
          maskedText: null,
          metadata: null,
          ...NO_RENDERING,
        },
        updatedAt: now,
      });
    }
    this.recordLifecycleEvent("asset.content-removed", removed, { batchId });
    return removed;
  }

  /** Deletes an asset, its stored child assets and their content. */
  private async deleteAssetTree(asset: Asset): Promise<void> {
    const assets = await this.databaseStorage.listAssets(this.projectId);
    const deleting = new Set([asset.id]);
    for (let added = true; added; ) {
      added = false;
      for (const other of assets) {
        if (other.parentId && deleting.has(other.parentId) && !deleting.has(other.id)) {
          deleting.add(other.id);
          added = true;
        }
      }
    }
    for (const id of deleting) {
      await this.imageStorage.deleteContent(id);
      await this.databaseStorage.deleteAsset(id);
      this.pendingReviews.delete(id);
      this.reportsBeforeDecision.delete(id);
    }
  }

  // ---- Uploads -----------------------------------------------------------------------------

  /**
   * The upload fields of `POST .../assets`, from the JSON body (text and URLs) or an upload form's
   * options (files). Like the API, asset fields in the query are refused.
   */
  private uploadFields(request: MockRequest): UploadFields {
    const { query } = request;
    assertNoUploadOptionsInQuery(query);
    const upload = request.headers.get("x-calmlens-upload");
    if (upload !== "content" && upload !== "part") {
      const body = this.json(request);
      this.assertValidMetadata(body.metadata);
      if (body.altText !== undefined && body.altText !== null && typeof body.altText !== "string") {
        throw invalidField("validation/invalid-type", "altText", body.altText);
      }
      const { content, part, totalSizeInBytes, ...fields } = body as Record<string, unknown> & {
        content?: { plainText?: unknown; type?: unknown };
        part?: {
          plainText?: unknown;
          type?: unknown;
          partNumber?: unknown;
          isFinal?: unknown;
          sizeInBytes?: unknown;
        };
        totalSizeInBytes?: unknown;
      };
      const text = content ?? part;
      if (text === undefined) return fields as unknown as UploadFields;
      // As the API does, `content` text without a type is `text/plain`; a part needs its type.
      const type = content && text.type === undefined ? "text/plain" : text.type;
      // Like the API's schema, which reports the plain-text option of the payload union.
      const field = content ? "content" : "part";
      if (typeof text.plainText !== "string")
        throw invalidField("validation/invalid-type", `${field}.plainText`, text.plainText);
      if (typeof type !== "string")
        throw invalidField("validation/invalid-type", `${field}.type`, text.type);
      if (content && !/\S/.test(text.plainText))
        throw invalidField("validation/invalid-format", "content.plainText", text.plainText);
      const partNumber = part
        ? coercedInteger(part.partNumber, "part.partNumber", { positive: true })
        : undefined;
      return {
        ...(fields as unknown as UploadFields),
        contentType: type,
        bytes: new TextEncoder().encode(text.plainText) as Uint8Array<ArrayBuffer>,
        part: part
          ? {
              partNumber: partNumber ?? 1,
              isFinal: part.isFinal === true,
              totalSizeInBytes: typeof totalSizeInBytes === "number" ? totalSizeInBytes : undefined,
              sizeInBytes: typeof part.sizeInBytes === "number" ? part.sizeInBytes : undefined,
            }
          : undefined,
      };
    }
    const form = readUploadForm(request);
    let options: Record<string, unknown>;
    try {
      options = JSON.parse(form.options);
    } catch {
      throw fail(API_ERROR_CODES.UPLOAD_PAYLOAD_INVALID, {
        message: "The options part must be a JSON object with the asset's fields",
      });
    }
    if (!options || typeof options !== "object" || Array.isArray(options)) {
      throw fail(API_ERROR_CODES.UPLOAD_PAYLOAD_INVALID, {
        message: "The options part must be a JSON object with the asset's fields",
      });
    }
    const unknown = Object.keys(options).find(
      (key) => !(UPLOAD_OPTION_KEYS as readonly string[]).includes(key),
    );
    if (unknown !== undefined) throw invalidField("validation/unknown-field", "", options, unknown);
    if (typeof options.name !== "string")
      throw invalidField("validation/invalid-type", "name", options.name);
    this.assertValidMetadata(options.metadata);
    if (
      options.altText !== undefined &&
      options.altText !== null &&
      typeof options.altText !== "string"
    ) {
      throw invalidField("validation/invalid-type", "altText", options.altText);
    }
    const total = query.get("totalSizeInBytes");
    return {
      ...(options as unknown as UploadFields),
      contentType: query.get("contentType") ?? "",
      bytes: form.bytes,
      sha256: sentSha256(query, "sha256"),
      totalSha256: sentSha256(query, "totalSha256"),
      parallelParts: query.get("parallelParts") === "true",
      part:
        upload === "part"
          ? {
              partNumber: this.coercedInteger(query, "partNumber", 1, { positive: true }),
              isFinal: query.get("isFinal") === "true",
              totalSizeInBytes:
                total === null
                  ? undefined
                  : this.coercedInteger(query, "totalSizeInBytes", 0, { positive: true }),
              sizeInBytes:
                query.get("sizeInBytes") === null
                  ? undefined
                  : this.coercedInteger(query, "sizeInBytes", 0, { positive: true }),
            }
          : undefined,
    };
  }

  private async createAsset(request: MockRequest): Promise<Asset> {
    const sent = this.uploadFields(request);
    const { externalId } = sent;
    if (!externalId) return this.createAssetFrom(request, sent);
    // Uploads naming one external ID take turns, so only the first of several at once is stored
    const previous = this.externalIdUploads.get(externalId);
    const upload = (async () => {
      await previous?.catch(() => {});
      return this.createAssetFrom(request, sent);
    })();
    this.externalIdUploads.set(externalId, upload);
    try {
      return await upload;
    } finally {
      if (this.externalIdUploads.get(externalId) === upload)
        this.externalIdUploads.delete(externalId);
    }
  }

  private async createAssetFrom(request: MockRequest, sent: UploadFields): Promise<Asset> {
    checkProcessingOptions(sent.processingOptions, "processingOptions");
    checkUploadFolder(sent);
    const fields = this.applyUploader(sent);
    if (fields.policyId && !fields.parentId) this.findPolicy(fields.policyId);
    const existing = await this.findExistingAsset(fields);
    if (existing) return existing;
    if (fields.type === "bundle") {
      // Like the API (privatePostUploadAsset.ts), a bundle can't be a sub-asset of another.
      if (fields.parentId) throw fail(API_ERROR_CODES.BUNDLE_NESTED);
      return this.storeAsset(fields, true);
    }
    // A bundle's sub-assets are always queued: their bundle answers for them.
    if (fields.parentId) return this.storeAsset(await this.asBundleSubAsset(sent, fields), true);
    return this.storeAsset(fields, request.query.get("wait") === "false");
  }

  /**
   * An upload joining the open bundle `parentId` names, as the API takes one (Bundles.ts,
   * resolveBundleForSubAsset, and privatePostUploadAsset.ts): one of the project's bundles, still
   * open, with room for another sub-asset; the fields the upload sent (`sent`) may not set its
   * external ID, overwrite, folder, visibility or policy. The sub-asset takes the bundle's folder,
   * visibility and policy, and its author unless it names its own.
   */
  private async asBundleSubAsset(sent: UploadFields, fields: UploadFields): Promise<UploadFields> {
    const parentId = fields.parentId as string;
    const bundle = await this.findOwnAsset(parentId).catch((error) => {
      if (error instanceof ApiFailure && error.code === API_ERROR_CODES.ASSET_NOT_FOUND) {
        throw fail(API_ERROR_CODES.ASSET_NOT_FOUND, { details: { assetId: parentId } });
      }
      throw error;
    });
    if (bundle.type !== "bundle") throw fail(API_ERROR_CODES.BUNDLE_NOT_A_BUNDLE);
    const status = bundle.bundle?.status;
    if (status !== "open") throw fail(API_ERROR_CODES.BUNDLE_CLOSED, { details: { status } });
    const assets = await this.databaseStorage.listAssets(this.projectId);
    if (assets.filter((asset) => asset.parentId === bundle.id).length >= MAX_BUNDLE_SUB_ASSETS)
      throw fail(API_ERROR_CODES.BUNDLE_TOO_MANY_SUB_ASSETS, {
        details: { limit: MAX_BUNDLE_SUB_ASSETS },
      });
    for (const field of [
      "externalId",
      "overwrite",
      "returnExisting",
      "folderId",
      "folder",
      "visibility",
      "policyId",
    ] as const) {
      const value = sent[field];
      if (value !== undefined && value !== null && value !== false)
        throw fail(API_ERROR_CODES.BUNDLE_SUB_ASSET_FIELD_NOT_ALLOWED, { details: { field } });
    }
    return {
      ...fields,
      folderId: bundle.folderId ?? undefined,
      visibility: bundle.visibility,
      policyId: bundle.policyId ?? undefined,
      authorId: fields.authorId ?? bundle.authorId ?? undefined,
    };
  }

  /**
   * `POST /assets/:assetId/complete`, as the API completes a bundle (Bundles.ts,
   * completeBundle): one that is still open and has a sub-asset. It takes no more sub-assets and is
   * `processing` until its decision; the mock decides it as any processing asset, with
   * `completeProcessing` or `mockOptions.completeProcessing`.
   */
  private async completeBundle(assetId: string): Promise<Asset> {
    const bundle = await this.findOwnAsset(assetId);
    if (bundle.type !== "bundle") throw fail(API_ERROR_CODES.BUNDLE_NOT_A_BUNDLE);
    const status = bundle.bundle?.status;
    if (status !== "open") throw fail(API_ERROR_CODES.BUNDLE_CLOSED, { details: { status } });
    const children = await this.bundleChildren(bundle.id);
    if (children.length === 0) throw fail(API_ERROR_CODES.BUNDLE_EMPTY);
    const now = this.now();
    return this.databaseStorage.updateAsset({
      ...bundle,
      updatedAt: now,
      bundle: { status: "completed", expiresAt: bundle.bundle!.expiresAt },
      classification: { ...bundle.classification, status: "processing", updatedAt: now },
    });
  }

  /**
   * Apply uploader rules and the project default folder.
   */
  private applyUploader(fields: UploadFields): UploadFields {
    if (!fields.uploaderId) {
      return fields;
    }
    const uploader = [...this.configuredUploaders.values()].find(
      ({ id }) => id === fields.uploaderId,
    );
    if (!uploader) throw fail(API_ERROR_CODES.UPLOADER_NOT_FOUND);
    if (!uploader.enabled) throw fail(API_ERROR_CODES.UPLOADER_DISABLED);
    if (uploader.folderId && fields.folderId && fields.folderId !== uploader.folderId) {
      throw fail(API_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED, {
        details: { field: "folderId" },
      });
    }
    if (uploader.folderId && fields.folder) {
      throw fail(API_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED, { details: { field: "folder" } });
    }
    if (fields.visibility && fields.visibility !== uploader.visibility) {
      throw fail(API_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED, {
        details: { field: "visibility" },
      });
    }
    // Like the API, replacing an asset by external ID is the uploader's to allow.
    if (fields.overwrite && !uploader.allowOverwrite) {
      throw fail(API_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED, {
        details: { field: "overwrite" },
      });
    }
    const contentType = fields.contentType;
    if (
      uploader.allowedContentTypes?.length &&
      contentType !== undefined &&
      !uploader.allowedContentTypes.some((type) => matchesFileType(type, contentType))
    ) {
      throw fail(API_ERROR_CODES.UPLOAD_UNSUPPORTED_TYPE, {
        details: {
          source: "uploader",
          contentType,
          allowedContentTypes: uploader.allowedContentTypes,
        },
      });
    }
    const size = fields.part?.totalSizeInBytes ?? fields.bytes?.byteLength;
    checkUploaderSize(uploader, contentType, size);
    return {
      ...fields,
      folderId:
        uploader.folderId ??
        fields.folderId ??
        this.toProjectSettings().settings.defaultFolderId ??
        undefined,
      visibility: uploader.visibility,
      processingOptions: applyMergePatch(
        uploader.processingOptions ?? {},
        applyMergePatch({}, fields.processingOptions ?? {}),
      ) as ProcessingOptions,
    };
  }

  private async storeAsset(fields: UploadFields, queue: boolean): Promise<Asset> {
    if (typeof fields.name !== "string")
      throw invalidField("validation/invalid-type", "name", fields.name);
    if (!fields.name)
      throw fail(API_ERROR_CODES.UPLOAD_PAYLOAD_INVALID, { message: "Asset name is required" });
    // A URL upload fetches the URL: a served URL's content is stored and typed by its content
    // type, as an upload of those bytes would be; an HTML page is a website, as any other URL.
    const isBundle = fields.type === "bundle";
    const served = fields.url === undefined ? undefined : this.servedContent(fields.url);
    const fetched = served && inferAssetType(served.type) !== "website" ? served : undefined;
    const { part } = fields;
    const contentType = fetched ? fetched.type : fields.contentType;
    const bytes = fetched?.bytes ?? fields.bytes ?? new Uint8Array(0);
    if (contentType !== undefined && !isAcceptedUploadMimeType(contentType)) {
      throw fail(API_ERROR_CODES.UPLOAD_UNSUPPORTED_TYPE, {
        message: getRejectedUploadMimeTypeError(contentType),
        details: { mimeType: contentType, source: "calmlens" },
      });
    }
    const type = isBundle
      ? "bundle"
      : served
        ? inferAssetType(served.type)
        : fields.url === undefined
          ? inferAssetType(contentType ?? "")
          : urlAssetType(fields.url);
    if (part) {
      if (part.partNumber > 1) throw fail(API_ERROR_CODES.UPLOAD_USE_UPLOAD_PART);
      // Like the API, a declared total is checked before anything is stored, then a single final
      // part is checked as the whole upload, then the part itself.
      const partSize = bytes.byteLength;
      const sizeError =
        (part.totalSizeInBytes === undefined
          ? undefined
          : this.multipartImageSizeError(type, part.totalSizeInBytes)) ??
        (part.isFinal
          ? (this.multipartTotalSizeError(part.totalSizeInBytes, partSize, true) ??
            this.multipartImageSizeError(type, partSize))
          : undefined);
      if (sizeError) throw this.sizeFailure(sizeError);
      const validation = validateAssetPayload(
        { uint8Array: bytes },
        { multipart: true, isFinal: part.isFinal },
      );
      if (!validation.ok) {
        throw fail(API_ERROR_CODES.UPLOAD_PAYLOAD_INVALID, { message: validation.error });
      }
      this.checkDeclaredPartSize(part.sizeInBytes, partSize);
      if (!part.isFinal) {
        const totalError = this.multipartTotalSizeError(part.totalSizeInBytes, partSize, false);
        if (totalError) throw fail(totalError);
        if (fields.parallelParts) {
          if (part.totalSizeInBytes === undefined || part.sizeInBytes === undefined)
            throw fail(API_ERROR_CODES.UPLOAD_PAYLOAD_INVALID);
          if (part.totalSizeInBytes <= partSize) throw fail(API_ERROR_CODES.UPLOAD_SIZE_MISMATCH);
        }
      } else await checkSha256(bytes, fields.totalSha256, "file");
    }
    await checkSha256(bytes, fields.sha256, "part");
    if (fields.folder && !fields.parentId)
      fields = { ...fields, folderId: await this.findFolderPath(fields.folder) };
    else if (fields.folderId) await this.findOwnFolder(fields.folderId);
    const { externalId, versionExternalId } = await this.resolveOverwriteExternalId(fields);

    const id = this.createId("asset");
    if (fields.reviewHold) this.heldUploads.add(id);
    const now = this.now();
    const isOpenUpload = part !== undefined && !part.isFinal;
    const processingOptions = {
      ...fields.processingOptions,
      retainContent:
        fields.processingOptions?.retainContent ?? this.toProjectSettings().settings.retainContent,
    };
    const keepContent = processingOptions.retainContent === true;
    this.processingOptions.set(id, processingOptions);
    const hasContent = !isBundle && (fields.url === undefined || fetched !== undefined);
    const context = await this.selectContext(fields.context);
    // Fields the API returns as `null` when they are not set.
    const asset: Asset = {
      id,
      projectId: this.projectId,
      parentId: fields.parentId ?? null,
      parentPages: [],
      folderId: fields.folderId ?? null,
      uploaderId: fields.uploaderId ?? null,
      policyId: fields.policyId ?? null,
      createdAt: now,
      updatedAt: now,
      name: fields.name,
      externalId,
      externalUrl: fields.url ?? fields.externalUrl ?? null,
      trashedAt: null,
      versionExternalId,
      previousAssetId: null,
      replacedByAssetId: null,
      type,
      metadata: cleanMetadata(fields.metadata),
      authorId: fields.authorId ?? null,
      // Like the API, only the posts CalmLens uses are kept, and only while the content is held.
      context,
      tags: fields.tags ?? [],
      // Written when the asset is decided, when it asks for automatic tagging (`withAutoTags`).
      autoTags: [],
      altText: typeof fields.altText === "string" ? fields.altText.trim() || null : null,
      autoTaggingStatus: this.asksForAutoTagging(processingOptions) ? "pending" : null,
      visibility: fields.visibility ?? "private",
      // Set as the asset leaves the mock (toPublished).
      sequence: 0,
      bundle: isBundle ? { status: "open", expiresAt: now + BUNDLE_OPEN_MS } : null,
      content: {
        status: keepContent ? "stored" : "temporary",
        removalReason: null,
        updatedAt: now,
        safetyHold: null,
        format: hasContent ? (contentType ?? null) : null,
        extension: null,
        sizeInBytes: hasContent ? bytes.byteLength : null,
        checksums: null,
        // The mock decodes nothing, so the file's own details are unknown.
        width: null,
        height: null,
        durationSeconds: null,
        pageCount: null,
        perceptualHash: null,
        perceptualHashQuality: null,
        metadata: null,
        extractedText: null,
        maskedText: null,
        // Like the API, the rendered file and preview come with processing.
        ...NO_RENDERING,
      },
      upload: {
        status: isOpenUpload ? "uploading" : "completed",
        updatedAt: now,
        // Like the API, only an open upload counts the parts received.
        partsReceived: isOpenUpload ? part.partNumber : null,
        expiresAt: isOpenUpload ? now + UPLOAD_EXPIRY_MS : null,
      },
      classification: {
        // An open bundle waits until it is completed.
        status: isOpenUpload || isBundle ? "queued" : "processing",
        failureReason: null,
        updatedAt: now,
        completedAt: null,
        // The mock never reads test inputs.
        progress: null,
        testInput: false,
        moderation: {
          decision: null,
          history: [],
          decidedBy: null,
          flaggedCategories: [],
          masked: false,
          automated: null,
          review: null,
          pendingReview: null,
          regions: [],
          raw: null,
          timeline: null,
        },
        // Like the API, a feature's result is `null` until it has run.
        ocr: null,
        linkDetection: null,
        personDetection: null,
        faceDetection: null,
      },
    } as unknown as Asset;

    if (part) {
      await this.imageStorage.putPart(id, {
        uint8Array: bytes,
        type: contentType,
        partNumber: part.partNumber,
        isFinal: part.isFinal,
      });
      if (isOpenUpload) {
        this.openUploads.set(id, {
          queue,
          totalSizeInBytes: part.totalSizeInBytes,
          totalSha256: fields.totalSha256,
          parallelPartSize: fields.parallelParts ? bytes.byteLength : undefined,
          parts: new Map([[1, { sizeInBytes: bytes.byteLength, sha256: fields.sha256 ?? null }]]),
        });
      }
    } else if (hasContent) {
      await this.imageStorage.putContent(id, { uint8Array: bytes, type: contentType ?? "" });
    }

    // Like the API (UploadAuthor.ts), the response reports the author's status as the upload
    // arrived: `active` for an author not seen before, and once a status's `statusUntil` passes.
    const author = asset.authorId ? this.uploadAuthor(asset.authorId) : undefined;
    const withAuthor = (response: Asset): Asset => (author ? { ...response, author } : response);
    if (asset.authorId) this.touchAuthor(asset.authorId, now);
    if (isOpenUpload) return withAuthor(await this.databaseStorage.createAsset(asset));
    if (isBundle) {
      const stored = await this.databaseStorage.createAsset(asset);
      this.recordUploaded(asset);
      return withAuthor(stored);
    }
    if (hasContent) asset.content = { ...asset.content, ...mockRendering(asset, false) };
    const decision = await this.decisionFor(asset, "upload", queue, hasContent ? bytes : null);
    const stored = await this.recordQueued(
      await this.databaseStorage.createAsset(
        decision.status === "pending" ? asset : await this.decided(asset, decision),
      ),
    );
    this.recordUploaded(asset);
    this.recordProcessingEvents(stored, decision);
    this.recordReportJoinedQueue(stored);
    return withAuthor(await this.settleVersion(stored));
  }

  /** The status an upload's response reports for its author (UploadAuthor.ts, `statusOf`). */
  private uploadAuthor(authorId: string): { status: Author["status"]; statusUntil: number | null } {
    const author = this.authors.get(authorId);
    if (!author || (author.statusUntil !== null && author.statusUntil <= this.now()))
      return { status: "active", statusUntil: null };
    return { status: author.status, statusUntil: author.statusUntil };
  }

  /**
   * Like the API (uploadR2MultipartPart), a part whose declared `sizeInBytes` isn't the size of
   * the bytes it carries is refused before anything is stored.
   */
  private checkDeclaredPartSize(declared: number | undefined, received: number): void {
    if (declared !== undefined && declared !== received)
      throw fail(API_ERROR_CODES.UPLOAD_PAYLOAD_INVALID, {
        message: "sizeInBytes must match the multipart upload payload size",
      });
  }

  /** What an unfinished multipart upload has received (`GET .../parts`). */
  private async listParts(assetId: string) {
    const asset = await this.findOwnAsset(assetId);
    const upload = this.openUploads.get(assetId);
    if (!upload) throw fail(API_ERROR_CODES.UPLOAD_NOT_OPEN);
    return {
      assetId,
      parallel: upload.parallelPartSize !== undefined,
      partSizeInBytes: upload.parts.get(1)!.sizeInBytes,
      totalSizeInBytes: upload.totalSizeInBytes ?? null,
      expiresAt: asset.createdAt + UPLOAD_EXPIRY_MS,
      parts: [...upload.parts]
        .sort(([first], [second]) => first - second)
        .map(([partNumber, part]) => ({ partNumber, ...part })),
    };
  }

  /** Continues a multipart upload, one part at a time however many arrive at once. */
  private async uploadPart(assetId: string, request: MockRequest): Promise<Asset> {
    const previous = this.partTurns.get(assetId);
    const turn = (async () => {
      await previous?.catch(() => {});
      return this.storePart(assetId, request);
    })();
    this.partTurns.set(assetId, turn);
    try {
      return await turn;
    } finally {
      if (this.partTurns.get(assetId) === turn) this.partTurns.delete(assetId);
    }
  }

  /**
   * Checks a part of an upload started with `parallelParts`, whose parts come in any order. Whether
   * the upload has it already, and whether it is the last one missing.
   */
  private checkParallelPart(
    upload: OpenUpload,
    partSize: number,
    {
      partNumber,
      sizeInBytes,
      sha256,
    }: { partNumber: number; sizeInBytes: number; sha256?: string },
  ): "received" | "last" | "more" {
    const total = upload.totalSizeInBytes!;
    const partCount = Math.ceil(total / partSize);
    if (partNumber < 1 || partNumber > partCount) {
      throw fail(API_ERROR_CODES.UPLOAD_PART_INVALID_NUMBER, {
        details: { partCount, receivedPartNumber: partNumber },
      });
    }
    const expected = partNumber === partCount ? total - (partCount - 1) * partSize : partSize;
    if (sizeInBytes !== expected) {
      throw fail(API_ERROR_CODES.UPLOAD_SIZE_MISMATCH, {
        details: { expectedSizeInBytes: expected, receivedSizeInBytes: sizeInBytes },
      });
    }
    const received = upload.parts.get(partNumber);
    if (!received) return upload.parts.size + 1 === partCount ? "last" : "more";
    if (sha256 && received.sha256 && sha256 !== received.sha256)
      throw fail(API_ERROR_CODES.UPLOAD_PART_CONFLICT, { details: { partNumber } });
    return "received";
  }

  /**
   * Stores a part of an `uploading` asset: in order, or in any order for an upload started with
   * `parallelParts`.
   */
  private async storePart(assetId: string, request: MockRequest): Promise<Asset> {
    const { query, bytes } = request;
    const partNumber = this.coercedInteger(query, "partNumber", 0, { positive: true });
    let isFinal = query.get("isFinal") === "true";
    const sha256 = sentSha256(query, "sha256");
    // In the API's order: the upload must be open, parts arrive in order, image totals and
    // the declared total are checked, then the part itself (5 MiB unless it is the last).
    const asset = await this.findOwnAsset(assetId);
    if (asset.upload.status !== "uploading") throw fail(API_ERROR_CODES.UPLOAD_NOT_OPEN);
    const upload = this.openUploads.get(assetId);
    const expectedPartNumber = (asset.upload.partsReceived ?? 0) + 1;
    if (upload?.parallelPartSize !== undefined) {
      const state = this.checkParallelPart(upload, upload.parallelPartSize, {
        partNumber,
        sizeInBytes: bytes.byteLength,
        sha256,
      });
      if (state === "received") return asset;
      isFinal = state === "last";
    } else if (partNumber !== expectedPartNumber) {
      throw fail(API_ERROR_CODES.UPLOAD_PART_INVALID_NUMBER, {
        message: `Expected part ${expectedPartNumber}`,
        details: { expectedPartNumber, receivedPartNumber: partNumber },
      });
    }
    await checkSha256(bytes, sha256, "part");
    const received = (asset.content.sizeInBytes ?? 0) + bytes.byteLength;
    const sizeError =
      this.multipartImageSizeError(asset.type, received) ??
      this.multipartTotalSizeError(upload?.totalSizeInBytes, received, isFinal);
    if (sizeError) throw this.sizeFailure(sizeError);
    // A parallel upload's last part may arrive before others; its size is checked above.
    const mayBeSmall = isFinal || upload?.parallelPartSize !== undefined;
    const validation = validateAssetPayload(
      { uint8Array: bytes },
      { multipart: true, isFinal: mayBeSmall },
    );
    if (!validation.ok) {
      throw fail(API_ERROR_CODES.UPLOAD_PAYLOAD_INVALID, { message: validation.error });
    }
    this.checkDeclaredPartSize(
      query.get("sizeInBytes") === null
        ? undefined
        : this.coercedInteger(query, "sizeInBytes", 0, { positive: true }),
      bytes.byteLength,
    );

    await this.imageStorage.putPart(assetId, {
      uint8Array: bytes,
      partNumber,
      isFinal: mayBeSmall,
    });
    upload?.parts.set(partNumber, { sizeInBytes: bytes.byteLength, sha256: sha256 ?? null });
    if (isFinal && upload?.totalSha256) {
      try {
        await checkSha256((await this.storedBytes(asset))!, upload.totalSha256, "file");
      } catch (error) {
        // Like the API, a file that isn't the one declared is removed.
        this.openUploads.delete(assetId);
        await this.imageStorage.deleteContent(assetId);
        await this.databaseStorage.deleteAsset(assetId);
        throw error;
      }
    }
    // `wait=false` queues the final part; without `wait`, the upload's saved choice applies.
    const waitOverride = query.get("wait");
    const queue = waitOverride === null ? (upload?.queue ?? false) : waitOverride === "false";
    if (isFinal) this.openUploads.delete(assetId);
    const now = this.now();
    const next: Asset = {
      ...asset,
      updatedAt: now,
      content: { ...asset.content, sizeInBytes: received },
      // Like the API, a completed upload no longer counts parts.
      upload: {
        ...asset.upload,
        updatedAt: now,
        partsReceived: isFinal ? null : (upload?.parts.size ?? partNumber),
        ...(isFinal && { expiresAt: null }),
      },
    };
    if (!isFinal) return this.databaseStorage.updateAsset(next);
    const processing = await this.applyOutcome(next, "pending");
    const decision = await this.decisionFor(processing, "upload", queue);
    const stored = await this.recordQueued(
      await this.databaseStorage.updateAsset(
        decision.status === "pending" ? processing : await this.decided(processing, decision),
      ),
    );
    this.recordUploaded(processing);
    this.recordProcessingEvents(stored, decision);
    this.recordReportJoinedQueue(stored);
    return stored;
  }

  /** Like the API: image uploads in parts total at most 20 MiB, at any size below that. */
  private multipartImageSizeError(type: string, sizeInBytes: number): ApiErrorCode | undefined {
    if (type !== "image") return undefined;
    if (sizeInBytes > MAX_IMAGE_UPLOAD_BYTES) return API_ERROR_CODES.UPLOAD_TOO_LARGE;
    return undefined;
  }

  /** The failure for a size error code, with the limit `upload/too-large` carries. */
  private sizeFailure(code: ApiErrorCode) {
    return fail(
      code,
      code === API_ERROR_CODES.UPLOAD_TOO_LARGE
        ? { details: { limitBytes: MAX_IMAGE_UPLOAD_BYTES, source: "plan" } }
        : {},
    );
  }

  /** Like the API: the parts may not overshoot a declared total, and must reach it at the end. */
  private multipartTotalSizeError(
    totalSizeInBytes: number | undefined,
    receivedSizeInBytes: number,
    isFinal: boolean,
  ): ApiErrorCode | undefined {
    if (totalSizeInBytes === undefined) return undefined;
    return receivedSizeInBytes > totalSizeInBytes ||
      (isFinal && receivedSizeInBytes !== totalSizeInBytes)
      ? API_ERROR_CODES.UPLOAD_SIZE_MISMATCH
      : undefined;
  }

  /**
   * The content a URL upload fetches from a URL `serveUrl` registered, or undefined: then the
   * mock fetches nothing, and the URL's path's extension types it.
   */
  private servedContent(url: string): { bytes: Uint8Array<ArrayBuffer>; type: string } | undefined {
    let key: string;
    try {
      key = new URL(url).href;
    } catch {
      return undefined;
    }
    const served = this.servedUrls.get(key);
    return served && { bytes: served.bytes.slice(), type: served.type };
  }

  /** An asset's stored content, its parts in order, or `null` once it is removed. */
  /**
   * Like the API (ModerationContextResolution.ts), a reply's context references the project's own
   * assets, each read for its text: a text asset's own text or the text found in it. Only the
   * references CalmLens uses are kept, with those the project doesn't have listed in
   * `missingItems`; a post whose content isn't retained is refused.
   */
  private async selectContext(
    sent: ModerationContext | null | undefined,
  ): Promise<UsedModerationContext | null> {
    const items = sent?.items ?? [];
    const description = sent?.description?.trim();
    if (description === "")
      throw invalidField("validation/too-small", "context.description", sent?.description);
    if (description && description.length > MODERATION_CONTEXT_DESCRIPTION_MAX_LENGTH)
      throw invalidField("validation/too-big", "context.description", sent?.description);
    // Like the API's schema, a reference that isn't an asset ID is refused before any lookup.
    items.forEach((item, index) => {
      if (!isId(item.assetId, "asset"))
        throw invalidField(
          "validation/invalid-format",
          `context.items.${index}.assetId`,
          item.assetId,
        );
    });
    const posts = await Promise.all(
      items.map(async (item) => {
        const asset = await this.databaseStorage.getAsset(item.assetId);
        if (!asset || asset.projectId !== this.projectId) return { item, text: "", missing: true };
        // An asset an earlier mock left in shared storage has no options here, only its content.
        const options = this.processingOptions.get(asset.id);
        const retained = options
          ? options.retainContent === true
          : (await this.imageStorage.getContent(asset.id)) !== undefined;
        if (!retained) {
          throw fail(API_ERROR_CODES.CONTEXT_CONTENT_NOT_RETAINED, {
            details: { assetId: item.assetId },
          });
        }
        return { item, text: await this.contextText(asset), missing: false };
      }),
    );
    const missingItems = posts.filter((post) => post.missing).map((post) => post.item);
    const selected = selectModerationContextItems(
      posts.filter((post) => !post.missing),
      (post) => post.text,
    ).map((post) => post.item);
    if (!selected.length && !missingItems.length && !description) return null;
    return {
      ...(description && { description }),
      items: selected,
      ...(missingItems.length && { missingItems }),
    };
  }

  /** An earlier post's text, to the most CalmLens reads of one post; empty once its content is gone. */
  private async contextText(asset: Asset): Promise<string> {
    const text = (await this.retainedText(asset)).trim();
    return Array.from(text).slice(0, MODERATION_CONTEXT_MAX_ITEM_CHARACTERS).join("");
  }

  /** The text keyword search reads, like the API: the retained text, only while content is stored. */
  private async searchText(asset: Asset): Promise<string> {
    return asset.content.status === "stored" ? this.retainedText(asset) : "";
  }

  /** A text upload's stored bytes, or the text extracted from its content (such as OCR). */
  private async retainedText(asset: Asset): Promise<string> {
    const extracted = asset.content.extractedText;
    const bytes = asset.type === "plaintext-document" && (await this.storedBytes(asset));
    if (bytes) return new TextDecoder().decode(bytes);
    return extracted?.type === "string" ? extracted.content : "";
  }

  private async storedBytes(asset: Asset): Promise<Uint8Array | null> {
    if (asset.content.status === "removed") return null;
    const stored = await this.imageStorage.getContent(asset.id);
    if (!stored) return null;
    const parts = [...stored.parts].sort(([a], [b]) => a - b).map(([, part]) => part);
    return new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer());
  }

  /**
   * A decided image with its hash and the project's hash list matches, as the API records them
   * (AssetClassification.ts, HashMatching.ts and HashList.ts). The mock computes no PDQ hash: an
   * image's `content.perceptualHash` is the SHA-256 of its bytes in lowercase hex, with quality
   * 100, unless `setPerceptualHash` declared one for those bytes. An entry matches a hash up to 31
   * bits away, so different images' SHA-256 stand-ins never match, and an entry taken from an
   * image matches the same bytes at distance 0. Hashes below quality 50 never match. A match takes
   * its list's action, except that a block list only flags matches more than 16 bits away;
   * blocking matches come first, then the closest. A block raises an allowed, limited or
   * age-restricted decision to `blocked`, with `source: "hash-list"`, and a flag only records the
   * match.
   */
  private async withHashMatches(asset: Asset, bytes: Uint8Array): Promise<Asset> {
    const { hash, quality } = this.perceptualHashes.find((known) =>
      sameBytes(known.bytes, bytes),
    ) ?? {
      hash: await sha256Hex(bytes),
      quality: 100,
    };
    const matches = [...this.hashListEntries.values()]
      .flatMap((entry) => {
        const list = this.hashLists.get(entry.hashListId);
        const distance = hashDistance(hash, entry.hash);
        if (
          !list ||
          quality < HASH_MATCH_MIN_QUALITY ||
          (entry.quality !== null && entry.quality < HASH_MATCH_MIN_QUALITY) ||
          distance > HASH_MATCH_MAX_DISTANCE
        )
          return [];
        const action =
          list.action === "block" && distance <= HASH_BLOCK_MAX_DISTANCE ? "block" : "flag";
        return [
          {
            source: "hash-list" as const,
            hashListId: entry.hashListId,
            hashListEntryId: entry.id,
            distance,
            action: action as typeof list.action,
          },
        ];
      })
      .sort(
        (a, b) =>
          Number(b.action === "block") - Number(a.action === "block") || a.distance - b.distance,
      )
      .slice(0, MAX_RECORDED_HASH_MATCHES);
    const hashed = {
      ...asset,
      content: { ...asset.content, perceptualHash: hash, perceptualHashQuality: quality },
    };
    if (!matches.length) return hashed;
    const { moderation } = asset.classification;
    const raised =
      matches.some((match) => match.action === "block") &&
      (moderation.decision === "allowed" ||
        moderation.decision === "limited" ||
        moderation.decision === "age-restricted");
    return {
      ...hashed,
      classification: {
        ...asset.classification,
        moderation: {
          ...moderation,
          ...(raised && {
            decision: "blocked",
            automated: { ...moderation.automated!, decision: "blocked", source: "hash-list" },
          }),
          raw: { ...moderation.raw!, hashMatches: matches },
        },
      },
    } as Asset;
  }

  /**
   * Asks `moderate` how to decide `asset`, with its content: `bytes` when the caller has them,
   * otherwise the stored parts in order (none once the content is removed).
   */
  private async decisionFor(
    asset: Asset,
    trigger: MockModerationTrigger,
    queued: boolean,
    bytes?: Uint8Array | null,
  ): Promise<MockDecision> {
    const data = bytes === undefined ? await this.storedBytes(asset) : bytes;
    const content = {
      bytes: data,
      text: data && asset.type === "plaintext-document" ? new TextDecoder().decode(data) : null,
    };
    // Like the API, an upload that is always moderated in the background is queued even when the
    // caller waits.
    const background = trigger === "upload" && classifiesInBackground(asset);
    return toDecision(
      await this.options.moderate({
        asset: this.toPublished(asset),
        content,
        trigger,
        queued: queued || background,
      }),
    );
  }

  /**
   * `asset` decided as `decision` says, with its report. Like the API for an image with nobody in
   * it, a decided image reports the person and face detection its upload turned on. A decided image
   * or text asset reports link detection unless its upload turned it off; text has no QR codes,
   * and lists the links in its text, read as the API reads them, unless the decision supplies
   * links of its own (`withLinkDetection`).
   */
  private async decided(asset: Asset, decision: MockDecision): Promise<Asset> {
    return this.withAutoTags(await this.decidedWithFindings(asset, decision));
  }

  /** Whether an upload asks for automatic tagging: by its own option, else the project's setting. */
  private asksForAutoTagging(options: ProcessingOptions | undefined): boolean {
    const own = options?.features?.autoTagging?.enabled;
    return typeof own === "boolean"
      ? own
      : this.toProjectSettings().settings.autoTaggingEnabled === true;
  }

  /**
   * The `auto-tag` batch operation, like the API's requestAutoTagging: an asset not described yet
   * asks for automatic tagging from now on and is tagged in place, as `withAutoTags` tags an
   * upload once it is decided; one still being processed stays `pending` until then. A child asset,
   * or one already described, is left as it is.
   */
  private async requestAutoTagging(asset: Asset): Promise<void> {
    if (asset.parentId || asset.autoTaggingStatus === "done" || asset.autoTags?.length) return;
    const options = this.processingOptions.get(asset.id) ?? {};
    this.processingOptions.set(asset.id, {
      ...options,
      features: { ...options.features, autoTagging: { enabled: true } },
    });
    const pending: Asset = { ...asset, autoTaggingStatus: "pending" };
    const decided = asset.classification.moderation.decision != null;
    await this.databaseStorage.updateAsset({
      ...(decided ? this.withAutoTags(pending) : pending),
      updatedAt: this.now(),
    });
  }

  /**
   * Like the API's automatic tagging (AssetTaggingQueue.ts), at once instead of in a job: a decided
   * asset that asks for it gets fake tags (`mock` and its type) and alt text (`A mock description of
   * <name>`) when it is shown, is a type tagging describes and keeps its content; otherwise its
   * tagging is `skipped`.
   */
  private withAutoTags(asset: Asset): Asset {
    if (asset.autoTaggingStatus !== "pending" || asset.parentId) return asset;
    const taggable =
      ["image", "audio", "video", "plaintext-document", "multimedia-document"].includes(
        asset.type,
      ) &&
      ["allowed", "limited", "age-restricted"].includes(
        asset.classification.moderation.decision ?? "",
      ) &&
      asset.content.status === "stored";
    return taggable
      ? {
          ...asset,
          autoTags: ["mock", asset.type],
          altText: asset.altText ?? `A mock description of ${asset.name}`,
          autoTaggingStatus: "done",
        }
      : { ...asset, autoTaggingStatus: "skipped" };
  }

  private async decidedWithFindings(asset: Asset, decision: MockDecision): Promise<Asset> {
    // Read before the outcome removes content kept only for processing.
    const image = asset.type === "image" ? await this.storedBytes(asset) : null;
    const text = asset.type === "plaintext-document" ? await this.retainedText(asset) : "";
    const outcome = await this.applyOutcome(
      asset,
      decision.status,
      "policy",
      decision.report(this.now()),
    );
    const features = this.processingOptions.get(asset.id)?.features;
    if (outcome.classification.status !== "completed") return outcome;
    if (asset.type === "plaintext-document") {
      if (features?.linkDetection?.enabled === false) return outcome;
      return {
        ...outcome,
        classification: {
          ...outcome.classification,
          linkDetection: {
            status: "evaluated",
            qrCodes: [],
            links:
              decision.linkFindings?.links ??
              textLinks(text).map((url) => ({ url, source: "text" as const })),
          },
        },
      };
    }
    if (asset.type !== "image") return outcome;
    const next = image ? await this.withHashMatches(outcome, image) : outcome;
    // The mock reads nothing in an image: features find only what the decision supplies
    // (`withOcr`, `withLinkDetection`, `withPersonDetection`, `withFaceDetection`). Like the API,
    // a face has its age range only when the upload asked for age estimation.
    const ocr = features?.ocr?.enabled === true ? decision.ocrFindings : undefined;
    const ages = features?.faceDetection?.ageEstimation === true;
    const faces = (decision.faceFindings ?? []).map(({ ageRange, ...face }) =>
      ages && ageRange ? { ...face, ageRange } : face,
    );
    const rule = features?.faceDetection?.require;
    return {
      ...next,
      ...(ocr?.text != null &&
        next.content.status === "stored" && {
          content: { ...next.content, extractedText: { type: "string", content: ocr.text } },
        }),
      classification: {
        ...next.classification,
        ...(features?.ocr?.enabled === true && {
          ocr: { status: "evaluated", textRegions: ocr?.textRegions ?? [] },
        }),
        ...(features?.linkDetection?.enabled !== false && {
          linkDetection: {
            status: "evaluated",
            ...(decision.linkFindings ?? { qrCodes: [], links: [] }),
          },
        }),
        ...(features?.personDetection?.enabled === true && {
          personDetection: { status: "evaluated", people: decision.personFindings ?? [] },
        }),
        ...(features?.faceDetection?.enabled === true && {
          faceDetection: {
            status: "evaluated",
            faces,
            ...(rule && faceRequirementResult(rule, faces)),
          },
        }),
      },
    };
  }

  /**
   * Stores a processing asset's `decision` and records its events; a `pending` decision leaves it
   * processing.
   */
  private async settle(asset: Asset, decision: MockDecision): Promise<Asset> {
    if (decision.status === "pending") return asset;
    const stored = await this.recordQueued(
      await this.databaseStorage.updateAsset(await this.decided(asset, decision)),
    );
    this.recordProcessingEvents(stored, decision);
    this.recordReportJoinedQueue(stored);
    return this.settleVersion(stored);
  }

  /**
   * Like HumanReviewModel.ts (recordReviewRequested): a sampled or uncertain decision that just
   * left the asset waiting for review joins the queue in its history. A report made before the
   * decision joins it instead, under its own review ID and reason, unless processing failed or the
   * decision can't be reviewed (purged, content gone), which drops it.
   */
  private async recordQueued(decided: Asset): Promise<Asset> {
    const settled = ["completed", "failed"].includes(decided.classification.status);
    const early = settled ? this.reportsBeforeDecision.get(decided.id) : undefined;
    if (early) {
      this.reportsBeforeDecision.delete(decided.id);
      return this.queueEarlyReport(decided, early);
    }
    const { decision } = decided.classification.moderation;
    const queued =
      this.heldUploads.has(decided.id) && decision !== null && decision !== "purged"
        ? ({
            requestedAt: decided.updatedAt ?? decided.createdAt,
            reason: "held",
            uncertainCategories: [],
          } as NonNullable<typeof decided.classification.moderation.pendingReview>)
        : decided.classification.moderation.pendingReview;
    if (!queued || queued.reason === "reported" || this.pendingReviews.has(decided.id))
      return decided;
    // The review joins the queue once the decision is made, as the API queues it.
    const at = Math.max(queued.requestedAt, decided.classification.completedAt ?? 0);
    const pending = { ...queued, requestedAt: at };
    const stored: Asset = {
      ...decided,
      classification: {
        ...decided.classification,
        moderation: { ...decided.classification.moderation, pendingReview: pending },
      },
    };
    const review = this.pendingReviewOf(stored);
    if (!review) return decided;
    return this.databaseStorage.updateAsset(
      this.appendHistory(stored, [
        {
          type: "review-requested",
          at,
          actor: { ...AUTOMATED_ACTOR, name: null },
          reviewId: review.id,
          reason: pending.reason,
          uncertainCategories: [...pending.uncertainCategories],
        } as HistoryEntry,
      ]),
    );
  }

  /**
   * Queues `review`, of a report made before `decided`'s decision, or drops it. Like the API, its
   * reason stays `reported` with no uncertain categories, also for a sampled or uncertain decision.
   */
  private async queueEarlyReport(decided: Asset, review: AssetReviewRequest): Promise<Asset> {
    const { classification, content } = decided;
    const reviewable =
      classification.status === "completed" &&
      classification.moderation.decision !== null &&
      classification.moderation.decision !== "purged" &&
      content.status !== "removed";
    if (!reviewable) {
      return this.databaseStorage.updateAsset({
        ...decided,
        classification: {
          ...classification,
          moderation: { ...classification.moderation, pendingReview: null },
        },
      });
    }
    const at = classification.completedAt ?? this.now();
    this.pendingReviews.set(decided.id, review);
    this.reportsJoiningQueue.set(decided.id, review);
    return this.databaseStorage.updateAsset(
      this.appendHistory(
        {
          ...decided,
          classification: {
            ...classification,
            moderation: {
              ...classification.moderation,
              pendingReview: {
                requestedAt: review.createdAt,
                reason: "reported",
                uncertainCategories: [],
              },
            },
          },
        },
        [
          {
            type: "review-requested",
            at,
            actor: MOCK_API_KEY_HISTORY_ACTOR,
            reviewId: review.id,
            reason: "reported",
            uncertainCategories: [],
          } as HistoryEntry,
        ],
      ),
    );
  }

  /** Asks `moderate` (unless `decision` is given) and settles a processing asset. */
  private async moderateStored(
    asset: Asset,
    trigger: MockModerationTrigger,
    decision?: MockDecision,
  ): Promise<Asset> {
    const resolved =
      decision ??
      (asset.type === "bundle"
        ? await this.bundleDecision(asset, trigger)
        : await this.decisionFor(asset, trigger, true));
    return this.settle(asset, resolved);
  }

  private async bundleChildren(bundleId: string): Promise<Asset[]> {
    const assets = await this.databaseStorage.listAssets(this.projectId);
    return assets
      .filter((asset) => asset.parentId === bundleId)
      .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  private async completeBundleChildren(bundle: Asset): Promise<void> {
    for (const child of await this.bundleChildren(bundle.id)) {
      if (child.classification.status === "processing" && child.upload.status === "completed") {
        await this.moderateStored(child, "complete");
      }
    }
  }

  private async bundleDecision(
    bundle: Asset,
    trigger: MockModerationTrigger,
  ): Promise<MockDecision> {
    const children = await this.bundleChildren(bundle.id);
    if (children.length === 0) {
      return this.decisionFor(bundle, trigger, true);
    }
    let winning: MockAssetOutcome = "allowed";
    const childOutcomes: MockAssetOutcome[] = [];
    for (const child of children) {
      const clsStatus = child.classification.status;
      const childOutcome = child.classification.moderation.decision;
      let effective: MockAssetOutcome = "pending";
      if (childOutcome === "purged") {
        effective = "purged";
      } else if (childOutcome === "blocked") {
        effective = "blocked";
      } else if (clsStatus === "failed") {
        effective = "failed";
      } else if (clsStatus === "completed" && childOutcome && childOutcome !== "pending") {
        effective = childOutcome as MockAssetOutcome;
      }
      childOutcomes.push(effective);
      if ((BUNDLE_OUTCOME_RANK[effective] ?? 0) > (BUNDLE_OUTCOME_RANK[winning] ?? 0)) {
        winning = effective;
      }
    }
    if (winning === "pending" || winning === "failed") {
      return new MockDecision(winning);
    }
    const decision = new MockDecision(winning);
    type Category = (typeof CLASSIFICATION_CATEGORIES)[number];
    if (winning !== "allowed") {
      const flagScores = new Map<Category, number>();
      for (let i = 0; i < children.length; i++) {
        if (childOutcomes[i] !== winning) continue;
        const mod = children[i]!.classification.moderation;
        const rawCats = (mod.raw?.categories ?? {}) as Record<string, { score?: number }>;
        for (const cat of mod.flaggedCategories ?? []) {
          const rawScore = rawCats[cat]?.score;
          const score = typeof rawScore === "number" && rawScore >= 0.5 ? rawScore : 1.0;
          const prev = flagScores.get(cat as Category) ?? 0;
          if (score > prev) flagScores.set(cat as Category, score);
        }
      }
      for (const cat of CLASSIFICATION_CATEGORIES) {
        const score = flagScores.get(cat);
        if (score !== undefined) decision.flag(cat, score);
      }
    }
    const bestRegions = new Map<string, MockRegionalDecision>();
    for (const child of children) {
      for (const entry of child.classification.moderation.regions ?? []) {
        if (
          !entry.region ||
          (BUNDLE_OUTCOME_RANK[entry.status] ?? 0) <= (BUNDLE_OUTCOME_RANK[winning] ?? 0)
        ) {
          continue;
        }
        const prev = bestRegions.get(entry.region);
        if (
          !prev ||
          (BUNDLE_OUTCOME_RANK[entry.status] ?? 0) > (BUNDLE_OUTCOME_RANK[prev.status] ?? 0)
        ) {
          bestRegions.set(entry.region, entry as MockRegionalDecision);
        }
      }
    }
    for (const reg of [...bestRegions.keys()].sort()) {
      const entry = bestRegions.get(reg)!;
      decision.region(
        entry.region as MockRegionalDecision["region"],
        entry.status as MockRegionalDecision["status"],
        entry.rule,
        entry.category as Category | undefined,
      );
    }
    const uncertainCategories = new Set<Category>();
    let hasUncertain = false;
    let hasSampled = false;
    for (const child of children) {
      const review = child.classification.moderation.pendingReview;
      if (!review) continue;
      if (review.reason === "uncertain") {
        hasUncertain = true;
        for (const cat of review.uncertainCategories ?? []) {
          uncertainCategories.add(cat as Category);
        }
      } else if (review.reason === "sampled") {
        hasSampled = true;
      }
    }
    if (hasUncertain) {
      decision.pendingReview(
        "uncertain",
        CLASSIFICATION_CATEGORIES.filter((cat) => uncertainCategories.has(cat)),
      );
    } else if (hasSampled) {
      decision.pendingReview("sampled");
    }
    return decision;
  }

  /** `asset.uploaded`, as the API records it when an upload completes (UploadAssetUtils.ts). */
  private recordUploaded(asset: Asset): void {
    this.pushEvent(
      {
        type: "asset.uploaded",
        severity: "low",
        assetId: asset.id,
        facts: [
          { key: "asset-type", value: asset.type },
          assetNameFact(asset),
          { key: "file-format", value: asset.content.format ?? null },
        ],
      } as MockEventInput,
      asset.externalId ?? null,
    );
  }

  /**
   * The events the pipeline records when it settles an asset (AssetClassification.ts and
   * AssetErrorAlert.ts): `asset.classified` and the automated `asset.<status>`, or
   * `asset.failed`.
   */
  private recordProcessingEvents(asset: Asset, decision: MockDecision): void {
    if (decision.status === "pending") return;
    const event = { assetId: asset.id, actor: AUTOMATED_ACTOR };
    if (decision.status === "failed") {
      this.pushEvent(
        {
          ...event,
          type: "asset.failed",
          severity: "high",
          facts: [
            assetNameFact(asset),
            { key: "asset-type", value: asset.type },
            { key: "previous-status", value: "processing" },
            {
              key: "failure-reason",
              value: asset.classification.failureReason ?? "processing-error",
            },
          ],
        } as MockEventInput,
        asset.externalId ?? null,
      );
      return;
    }
    const flaggedCategories = decision.report()?.flaggedCategories ?? [];
    // A hash list match can block what the decision allowed.
    const status = asset.classification.moderation.decision ?? decision.status;
    const outcome = decisionEvent(asset, status);
    this.automatedDecisions.set(asset.id, {
      type: "moderated",
      at: asset.classification.completedAt ?? this.now(),
      actor: { ...AUTOMATED_ACTOR, name: null },
      decision: status,
      source: asset.classification.moderation.automated?.source ?? null,
      categories: [...flaggedCategories],
    } as HistoryEntry);
    this.pushEvent(
      {
        ...event,
        type: "asset.classified",
        severity: "low",
        facts: [
          { key: "flagged-categories", value: flaggedCategories },
          { key: "moderation-status", value: status },
          { key: "asset-type", value: asset.type },
          assetNameFact(asset),
        ],
      } as MockEventInput,
      asset.externalId ?? null,
    );
    this.pushEvent(
      {
        ...event,
        type: outcome.type,
        severity: outcome.severity,
        facts: [
          ...outcome.facts,
          { key: "flagged-categories", value: flaggedCategories },
          { key: "asset-type", value: asset.type },
          assetNameFact(asset),
        ],
      } as MockEventInput,
      asset.externalId ?? null,
    );
    // Like AssetDecisionEvents.ts: the closest match, after the decision.
    const match = asset.classification.moderation.raw?.hashMatches?.[0];
    if (match)
      this.pushEvent(
        {
          ...event,
          type: "asset.hash-matched",
          severity: "high",
          facts: [
            { key: "hash-list-id", value: match.hashListId },
            {
              key: "hash-list-name",
              value: this.hashLists.get(match.hashListId)?.name ?? "",
              url: `https://calmlens.com/go/hash-list/${encodeURIComponent(match.hashListId)}`,
            },
            { key: "distance", value: match.distance },
            { key: "match-action", value: match.action },
            { key: "asset-type", value: asset.type },
            assetNameFact(asset),
          ],
        } as MockEventInput,
        asset.externalId ?? null,
      );
  }

  /**
   * Moves an asset to `outcome` like the pipeline would: a decision finishes processing, `purged`
   * deletes the content (with `purgeReason`, `policy` for the pipeline), and finished processing
   * removes content kept only temporarily (`retainContent` off). A decided asset gets
   * its rendered file and preview (with a ThumbHash for its placeholder), which go with its content.
   */
  private async applyOutcome(
    asset: Asset,
    outcome: MockAssetOutcome,
    purgeReason: "policy" | "requested" = "policy",
    report?: ReturnType<MockDecision["report"]>,
  ): Promise<Asset> {
    const now = this.now();
    const decided = outcome !== "pending" && outcome !== "failed";
    const classificationStatus = decided
      ? "completed"
      : outcome === "failed"
        ? "failed"
        : "processing";
    const purge = outcome === "purged" && asset.content.status !== "removed";
    const removeContent =
      purge || (classificationStatus === "completed" && asset.content.status === "temporary");
    if (removeContent) await this.imageStorage.deleteContent(asset.id);
    // Like the API, an asset whose content is held has its rendered file and preview, completed by
    // its decision, and removing content (when processing finishes or by purging) removes them
    // with it, so no placeholder outlives the content. A safety hold withholds them.
    const rendering =
      asset.content.status !== "removed" && !purge && !asset.content.safetyHold
        ? mockRendering(asset, decided)
        : NO_RENDERING;
    return {
      ...asset,
      updatedAt: now,
      ...(removeContent && { context: null }),
      content: removeContent
        ? {
            ...asset.content,
            status: "removed",
            removalReason: purge ? purgeReason : "retention",
            updatedAt: now,
            extractedText: null,
            maskedText: null,
            metadata: null,
            ...NO_RENDERING,
          }
        : { ...asset.content, ...rendering },
      upload: { ...asset.upload, status: "completed", updatedAt: now },
      classification: {
        ...asset.classification,
        status: classificationStatus,
        // Like the API, a failure names its reason; the mock's failures are processing errors.
        failureReason: classificationStatus === "failed" ? "processing-error" : null,
        updatedAt: now,
        completedAt: decided ? now : null,
        moderation: {
          ...asset.classification.moderation,
          decision: decided ? outcome : null,
          ...report,
        },
      },
    };
  }

  /** Adds an `asset.deleted`, `asset.content-removed` or `asset.retried` event, like the API. */
  private recordLifecycleEvent(
    type:
      | "asset.deleted"
      | "asset.content-removed"
      | "asset.retried"
      | "asset.trashed"
      | "asset.restored"
      | "asset.replaced",
    asset: Asset,
    options: {
      batchId?: string;
      actor?: TypedEvent["actor"];
      replacedByAssetId?: string;
    } = {},
  ): void {
    const { batchId, actor = MOCK_API_KEY_ACTOR, replacedByAssetId } = options;
    this.pushEvent(
      {
        type,
        actor,
        severity: "low",
        assetId: asset.id,
        facts: [
          {
            key: "asset-name",
            value: asset.name,
            // A deleted asset has no portal page to link to.
            ...(type === "asset.deleted"
              ? {}
              : { url: `https://calmlens.com/go/asset/${asset.id}` }),
          },
          { key: "asset-type", value: asset.type },
          ...(batchId ? [{ key: "batch-id", value: batchId }] : []),
          ...(replacedByAssetId
            ? [
                {
                  key: "replaced-by-asset-id",
                  value: replacedByAssetId,
                  url: `https://calmlens.com/go/asset/${replacedByAssetId}`,
                },
              ]
            : []),
        ],
      } as MockEventInput,
      asset.externalId ?? null,
    );
  }

  // ---- Project browser theme & uploaders (app clients) --------------------------------

  private projectTheme(): ProjectTheme {
    const settings = this.toProjectSettings().settings;
    return { theme: settings.theme, font: null, humanCheck: settings.humanCheck };
  }

  /**
   * `/uploaders/:id/assets[/:assetId[/part]]`: uploads through the uploader, with its rules
   * applied in the API's order (token, content type, size), and checks of its uploads.
   */
  private async uploaderRoute(
    request: MockRequest,
    uploaderId: string,
    rest: string[],
    session: MockAppSession | undefined,
  ) {
    if (!session) throw fail(API_ERROR_CODES.UPLOADER_NOT_FOUND);
    const isAttachmentUploader = uploaderId === this.attachmentUploaderId;
    const configured = isAttachmentUploader
      ? await this.attachmentUploader(readBearer(request))
      : [...this.configuredUploaders.values()].find(({ id }) => id === uploaderId);
    if (!configured && session.configuredOnly) throw fail(API_ERROR_CODES.UPLOADER_NOT_FOUND);
    const uploader: MockUploader = configured
      ? {
          access: configured.access,
          allowedContentTypes: configured.allowedContentTypes,
          maxSizeInBytes: configured.maxSizeInBytes,
          byType: configured.byType,
          folderId: configured.folderId,
          visibility: configured.visibility,
          revealDecision: configured.revealDecision,
          allowOverwrite: configured.allowOverwrite,
          ...session.uploader,
          ...((configured.processingOptions || session.uploader.processingOptions) && {
            processingOptions: {
              ...configured.processingOptions,
              ...session.uploader.processingOptions,
            },
          }),
        }
      : session.uploader;
    // Like toUploadedAsset in the API: the asset's upload and processing state, and its
    // moderation status only when the uploader reveals decisions.
    const toUploaded = (asset: Asset): UploadedAsset => ({
      id: asset.id,
      name: asset.name,
      uploaderId,
      createdAt: asset.createdAt,
      upload: {
        status: asset.upload.status,
        partsReceived: asset.upload.partsReceived,
        expiresAt: asset.upload.status === "uploading" ? asset.createdAt + UPLOAD_EXPIRY_MS : null,
      },
      classification: {
        status: asset.classification.status,
        failureReason: asset.classification.failureReason,
        ...(uploader.revealDecision !== false && {
          moderation: { decision: asset.classification.moderation.decision },
          ...(asset.classification.faceDetection?.requirement && {
            faceDetection: {
              requirement: asset.classification.faceDetection.requirement,
              unmetReason: asset.classification.faceDetection.unmetReason,
            },
          }),
        }),
      },
    });
    const [assetId, action] = rest;
    if (assetId !== undefined) {
      // Only this client's uploads can be checked or continued.
      if (!session.uploads.has(assetId)) throw fail(API_ERROR_CODES.ASSET_NOT_FOUND);
      const asset = await this.findOwnAsset(assetId);
      if (request.method === "POST" && action === "parts") {
        return toUploaded(await this.uploadPart(assetId, request));
      }
      if (request.method === "GET" && action === "parts") return this.listParts(assetId);
      if (request.method === "GET" && action === undefined) return toUploaded(asset);
      throw new ApiFailure(404, "not-found", "No such route");
    }
    if (request.method !== "POST") throw new ApiFailure(404, "not-found", "No such route");
    if (configured && !configured.enabled) throw fail(API_ERROR_CODES.UPLOADER_DISABLED);
    const settings = configured ? this.toProjectSettings().settings : undefined;
    const fields = this.uploadFields(request);
    const token = request.headers.get("authorization");
    if (uploader.access === "token" && !token) throw fail(API_ERROR_CODES.CLIENT_TOKEN_REQUIRED);
    const rawBearer = token?.replace(/^Bearer\s+/i, "");
    const decodedToken = rawBearer ? decodeClientToken(rawBearer) : undefined;
    if (
      token &&
      (!decodedToken ||
        (isAttachmentUploader && !this.attachmentTokens.has(rawBearer!)) ||
        decodedToken.claims.p !== this.projectId ||
        decodedToken.claims.u?.u !== uploaderId)
    ) {
      throw fail(API_ERROR_CODES.CLIENT_TOKEN_INVALID);
    }
    const claims = decodedToken?.claims;
    if (claims && claims.e <= this.now()) {
      throw fail(API_ERROR_CODES.CLIENT_TOKEN_EXPIRED);
    }
    // Like the API, a token that would outlive the longest a token may last is refused.
    if (claims && claims.e > this.now() + CLIENT_TOKEN_MAX_TTL_SECONDS * 1000 + GRANT_CLOCK_SKEW_MS)
      throw fail(API_ERROR_CODES.CLIENT_TOKEN_INVALID, {
        message: `The client token lasts longer than ${CLIENT_TOKEN_MAX_TTL_SECONDS} seconds, the longest a client token may last. Sign it with a shorter expiresIn.`,
        details: { maxExpiresInSeconds: CLIENT_TOKEN_MAX_TTL_SECONDS },
      });
    // Like the API, a policy signed into a token must be one of the organisation's.
    const tokenPolicyId = claims?.u?.y;
    if (tokenPolicyId !== undefined) this.findPolicy(tokenPolicyId);
    // Single-use tokens (`u.n` present) can only upload one asset; `singleUse: false` omits `u.n`.
    const tokenNonce = claims?.u?.n;
    if (tokenNonce && this.usedUploadTokens.has(tokenNonce))
      throw fail(API_ERROR_CODES.CLIENT_TOKEN_USED);
    // Like the API, a browser upload's external ID is the one its token was signed for.
    const tokenExternalId = claims?.u?.x;
    if (fields.externalId && fields.externalId !== tokenExternalId) {
      throw fail(API_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED, {
        details: { field: "externalId" },
      });
    }
    // Like the API, a browser upload's author is the one its token was signed for.
    const tokenAuthorId = claims?.a?.u;
    if (fields.authorId && fields.authorId !== tokenAuthorId) {
      throw fail(API_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED, { details: { field: "authorId" } });
    }
    // Like the API, browsers add sub-assets to the bundles their server signs into their tokens, and
    // don't make bundles.
    if (fields.type === "bundle")
      throw fail(API_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED, { details: { field: "type" } });
    const tokenParentId = claims?.u?.p;
    if (fields.parentId && fields.parentId !== tokenParentId) {
      throw fail(API_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED, { details: { field: "parentId" } });
    }
    if (fields.policyId && fields.policyId !== tokenPolicyId) {
      throw fail(API_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED, { details: { field: "policyId" } });
    }
    // Like the API, a browser can't set the fields its server sets.
    if (fields.returnExisting)
      throw fail(API_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED, {
        details: { field: "returnExisting" },
      });
    for (const field of ["metadata", "tags", "context", "processingOptions"] as const) {
      if (fields[field] !== undefined && fields[field] !== null) {
        throw fail(API_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED, { details: { field } });
      }
    }
    if (fields.overwrite && !uploader.allowOverwrite) {
      throw fail(API_ERROR_CODES.UPLOADER_FIELD_NOT_ALLOWED, { details: { field: "overwrite" } });
    }
    if (
      uploader.allowedContentTypes &&
      !uploader.allowedContentTypes.some((type) => matchesFileType(type, fields.contentType ?? ""))
    ) {
      throw fail(API_ERROR_CODES.UPLOAD_UNSUPPORTED_TYPE, {
        details: {
          source: "uploader",
          contentType: fields.contentType ?? "",
          allowedContentTypes: uploader.allowedContentTypes,
        },
      });
    }
    const size = fields.part?.totalSizeInBytes ?? fields.bytes?.byteLength;
    checkUploaderSize(uploader, fields.contentType, size);
    // Claimed for this upload, and freed again if it fails, as the API does.
    if (tokenNonce) this.usedUploadTokens.add(tokenNonce);
    const upload: UploadFields = {
      ...fields,
      externalId: tokenExternalId,
      authorId: tokenAuthorId,
      parentId: tokenParentId,
      policyId: tokenPolicyId,
      uploaderId,
      visibility: uploader.visibility ?? "public",
      folderId: uploader.folderId ?? settings?.defaultFolderId ?? undefined,
      processingOptions: {
        ...(uploader.processingOptions?.features && {
          features: uploader.processingOptions.features,
        }),
        retainContent: uploader.processingOptions?.retainContent ?? true,
      },
    };
    const asset = await (tokenParentId
      ? this.asBundleSubAsset(
          { ...fields, externalId: tokenExternalId, policyId: tokenPolicyId },
          upload,
        ).then((subAsset) => this.storeAsset(subAsset, true))
      : this.storeAsset(upload, request.query.get("wait") === "false")
    ).catch((error: unknown) => {
      if (tokenNonce) this.usedUploadTokens.delete(tokenNonce);
      throw error;
    });
    session.uploads.add(asset.id);
    return toUploaded(asset);
  }

  // ---- Events ------------------------------------------------------------------------------

  /**
   * Reads the feed like the API: without `cursor`, no events and a `nextCursor` for "now"; with
   * `cursor`, up to `pageSize` events added since, oldest first. `nextCursor` is never null: it
   * is where to keep polling from.
   */
  private listEvents(query: URLSearchParams) {
    const pageSize = this.integer(query, "pageSize", DEFAULT_PAGE_SIZE);
    // Like the API's query schema: an integer from 1 to 100.
    if (pageSize < 1) throw invalidField("validation/too-small", "pageSize", pageSize);
    if (pageSize > MAX_PAGE_SIZE) throw invalidField("validation/too-big", "pageSize", pageSize);
    // `types` is a comma-separated list of event types and `assetId` an asset ID, as the API takes.
    const typesValue = query.get("types");
    const types = typesValue === null ? [] : typesValue.split(",");
    types.forEach((type, index) => {
      if (!EVENT_TYPE_PATTERN.test(type))
        throw invalidField("validation/invalid-value", `types.${index}`, type);
    });
    const assetId = query.get("assetId");
    if (assetId !== null && !isId(assetId, "asset"))
      throw invalidField("validation/invalid-format", "assetId", assetId);
    // Like the API, a cursor belongs to the filters it was issued with.
    const filter = btoa(JSON.stringify([[...new Set(types)].sort(), assetId]));
    const matches = (event: TypedEvent) =>
      (!types.length || types.includes(event.type)) &&
      (assetId === null || event.resource?.id === assetId);
    const cursor = query.get("cursor");
    const sinceValue = query.get("since");
    if (sinceValue !== null) {
      // Like the API: `since` is a time in epoch milliseconds, sent in place of a cursor.
      const since = this.integer(query, "since", 0);
      if (since < 0) throw invalidField("validation/too-small", "since", since);
      if (cursor) throw invalidField("validation/invalid-value", "since", since);
      const start = this.eventFeed.findIndex((event) => event.createdAt >= since);
      return this.eventsPage(
        start === -1 ? this.eventFeed.length : start,
        pageSize,
        filter,
        matches,
      );
    }
    // The mock's key holds every permission, so no event type is excluded.
    if (!cursor) return this.eventsPage(0, pageSize, filter, matches);
    const match = /^mock_(\d+)~(.*)$/.exec(cursor);
    const position = match && match[2] === filter ? Number(match[1]) : Number.NaN;
    if (!Number.isSafeInteger(position) || position > this.eventFeed.length) {
      throw fail(API_ERROR_CODES.CURSOR_INVALID);
    }
    return this.eventsPage(position, pageSize, filter, matches);
  }

  /** A page of the feed's matching events from `position`, and the cursor after them. */
  private eventsPage(
    position: number,
    pageSize: number,
    filter: string,
    matches: (event: TypedEvent) => boolean,
  ) {
    const items: TypedEvent[] = [];
    let next = position;
    while (next < this.eventFeed.length && items.length < pageSize) {
      const event = this.eventFeed[next++]!;
      if (matches(event)) items.push(event);
    }
    return {
      items,
      nextCursor: `mock_${next}~${filter}`,
      hasMore: this.eventFeed.slice(next).some(matches),
      excludedTypes: [],
    };
  }

  // ---- Folders -----------------------------------------------------------------------------

  /**
   * Lists folders like the API: one keyset page of a parent's children, optionally matching
   * `search`, by name unless `ordering` says otherwise, with the folders above them.
   */
  private async listFolders(query: URLSearchParams, clientClaims?: ClientTokenClaims) {
    const all = await this.databaseStorage.listFolders(this.projectId);
    const rootFolderId = clientClaims?.r?.f ?? null;
    if (rootFolderId && !all.some((f) => f.id === rootFolderId)) {
      throw fail(API_ERROR_CODES.CLIENT_TOKEN_INVALID);
    }
    const subtree = rootFolderId ? new Set(this.subtreeIds(all, rootFolderId)) : undefined;
    const requestedParentId = query.get("parentId");
    if (requestedParentId && subtree && !subtree.has(requestedParentId)) {
      throw fail(API_ERROR_CODES.FOLDER_NOT_FOUND);
    }
    const parentId = requestedParentId ?? (clientClaims ? rootFolderId : null);
    const search = query.get("search")?.trim() || null;
    // The folder list sorts by one field, `name` or `createdAt`.
    const sort = this.sort(query, ["name", "createdAt"], 1);
    const matching = all.filter(
      (folder) =>
        (!subtree || subtree.has(folder.id)) &&
        (folder.parentId ?? null) === parentId &&
        (!search || folder.name.toLowerCase().includes(search.toLowerCase())),
    );
    const page = createPage(
      matching,
      {
        cursor: query.get("cursor") ?? undefined,
        pageSize: this.integer(query, "pageSize", DEFAULT_PAGE_SIZE),
        sort,
      },
      {
        scope: JSON.stringify([clientClaims ? "client" : "api", this.projectId, parentId, search]),
        fail: this.pageFailure,
        defaultSort: [{ field: "name", direction: "asc" }],
      },
    );
    const folders = page.items;
    const ids = new Set([...(parentId ? [parentId] : []), ...folders.map((folder) => folder.id)]);
    const byId = new Map(all.map((folder) => [folder.id, folder]));
    for (const id of ids) {
      const parent = byId.get(id)?.parentId;
      if (parent) ids.add(parent);
    }
    return {
      items: folders,
      ancestors: all.filter(
        (folder) =>
          ids.has(folder.id) &&
          !folders.some((item) => item.id === folder.id) &&
          (!subtree || subtree.has(folder.id)),
      ),
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    };
  }

  private async createFolder(body: Record<string, unknown>): Promise<Folder> {
    const name = checkFolderName(body.name);
    const parentId = (body.parentId as string | null | undefined) ?? null;
    if (parentId) await this.findOwnFolder(parentId);
    await this.assertUniqueFolderName(name, parentId);
    const now = this.now();
    const folder: Folder = {
      id: this.createId("fldr"),
      projectId: this.projectId,
      parentId,
      name,
      createdAt: now,
      updatedAt: now,
    };
    return this.databaseStorage.createFolder(folder);
  }

  private async updateFolder(folderId: string, body: Record<string, unknown>): Promise<Folder> {
    const name = body.name === undefined ? undefined : checkFolderName(body.name);
    const folder = await this.findOwnFolder(folderId);
    if (name !== undefined && name !== folder.name) {
      await this.assertUniqueFolderName(name, folder.parentId ?? null, folderId);
    }
    const updated: Folder = {
      ...folder,
      ...(name !== undefined ? { name } : {}),
      updatedAt: this.now(),
    };
    return this.databaseStorage.updateFolder(updated);
  }

  private async deleteFolder(folderId: string): Promise<undefined> {
    await this.findOwnFolder(folderId);
    const assets = await this.databaseStorage.listAssets(this.projectId);
    const hasAssets = assets.some((asset) => asset.folderId === folderId);
    const folders = await this.databaseStorage.listFolders(this.projectId);
    const hasChildren = folders.some((folder) => folder.parentId === folderId);
    if (hasAssets || hasChildren) {
      throw fail(API_ERROR_CODES.FOLDER_NOT_EMPTY, { details: { hasAssets, hasChildren } });
    }
    await this.databaseStorage.deleteFolder(folderId);
    return undefined;
  }

  private async moveFolder(folderId: string, body: Record<string, unknown>): Promise<Folder> {
    const folder = await this.findOwnFolder(folderId);
    const targetParentId = (body.parentId as string | null | undefined) ?? null;
    if (targetParentId) {
      let candidate: Folder | undefined = await this.findOwnFolder(targetParentId);
      const visited = new Set<string>();
      while (candidate) {
        if (candidate.id === folderId || visited.has(candidate.id)) {
          throw fail(API_ERROR_CODES.FOLDER_PARENT_CYCLE);
        }
        visited.add(candidate.id);
        candidate = candidate.parentId ? await this.resolveFolder(candidate.parentId) : undefined;
      }
    }
    if (targetParentId !== folder.parentId) {
      await this.assertUniqueFolderName(folder.name, targetParentId, folderId);
    }
    const updated: Folder = { ...folder, parentId: targetParentId, updatedAt: this.now() };
    return this.databaseStorage.updateFolder(updated);
  }

  /** The folder at a path from the root, made with those above it when `createIfMissing` says so. */
  private async findFolderPath(folder: { path: string; createIfMissing?: boolean }) {
    let folderId: string | undefined;
    for (const part of folder.path.split("/")) {
      const name = part.trim();
      const folders = await this.databaseStorage.listFolders(this.projectId);
      const existing = folders.find(
        (candidate) =>
          (candidate.parentId ?? null) === (folderId ?? null) && candidate.name === name,
      );
      if (!existing && !folder.createIfMissing) throw fail(API_ERROR_CODES.FOLDER_NOT_FOUND);
      folderId = (existing ?? (await this.createFolder({ name, parentId: folderId ?? null }))).id;
    }
    return folderId;
  }

  private async resolveFolder(folderId: string): Promise<Folder | undefined> {
    const folder = await this.databaseStorage.getFolder(folderId);
    return folder && folder.projectId === this.projectId ? folder : undefined;
  }

  private async findOwnFolder(folderId: string): Promise<Folder> {
    const folder = await this.resolveFolder(folderId);
    if (!folder) throw fail(API_ERROR_CODES.FOLDER_NOT_FOUND);
    return folder;
  }

  private async assertUniqueFolderName(
    name: string,
    parentId: string | null,
    excludeFolderId?: string,
  ): Promise<void> {
    const folders = await this.databaseStorage.listFolders(this.projectId);
    const duplicate = folders.find(
      (folder) =>
        folder.id !== excludeFolderId &&
        (folder.parentId ?? null) === parentId &&
        folder.name === name,
    );
    if (duplicate) {
      throw fail(API_ERROR_CODES.FOLDER_DUPLICATE_NAME, {
        message: `A folder named "${name}" already exists in this location.`,
      });
    }
  }

  // ---- Configuration: uploaders, project settings, metadata fields ----------------------

  private readonly configuredUploaders = new Map<string, Uploader>();
  private settingsRevision = 1;
  private projectSettingsValues: Record<string, unknown> = {};
  private metadataFieldList: Record<string, unknown>[] = [];

  private listUploaders(query: URLSearchParams): UploaderPage {
    const uploaders = [...this.configuredUploaders.values()];
    return createPage(uploaders, this.pageQuery(query), {
      scope: `uploaders:${this.projectId}`,
      fail: this.pageFailure,
      defaultSort: [{ field: "createdAt", direction: "asc" }],
    });
  }

  private findUploaderById(uploaderId: string): Uploader {
    const uploader = [...this.configuredUploaders.values()].find(({ id }) => id === uploaderId);
    if (!uploader) throw fail(API_ERROR_CODES.UPLOADER_NOT_FOUND);
    return uploader;
  }

  private parseUploaderDefinition(
    definition: Record<string, unknown>,
    path: string,
    { allowRevision }: { allowRevision: boolean },
  ) {
    if (!definition || typeof definition !== "object" || Array.isArray(definition))
      throw invalidField("validation/invalid-type", path, definition);
    const allowedKeys = [
      ...(allowRevision ? ["revision"] : []),
      "key",
      "name",
      "access",
      "enabled",
      "allowedContentTypes",
      "maxSizeInBytes",
      "byType",
      "folderId",
      "policyId",
      "visibility",
      "processingOptions",
      "revealDecision",
      "allowOverwrite",
      "dailyUploadLimit",
    ];
    rejectUnknownKeys(definition, path, allowedKeys);
    const fieldPath = (name: string) => (path ? `${path}.${name}` : name);
    checkProcessingOptions(definition.processingOptions, fieldPath("processingOptions"));
    if (typeof definition.key !== "string")
      throw invalidField("validation/invalid-type", fieldPath("key"), definition.key);
    if (!definition.key)
      throw invalidField("validation/too-small", fieldPath("key"), definition.key);
    if (typeof definition.name !== "string")
      throw invalidField("validation/invalid-type", fieldPath("name"), definition.name);
    if (!definition.name.trim())
      throw invalidField("validation/invalid-value", fieldPath("name"), definition.name);
    if (definition.name.trim().length >= SANE_NAME_LIMIT)
      throw invalidField(
        "validation/invalid-value",
        fieldPath("name"),
        definition.name,
        undefined,
        "too-long",
      );
    const list = (value: unknown) =>
      Array.isArray(value) && value.length ? [...new Set(value as string[])] : null;
    const values = {
      key: definition.key,
      name: definition.name,
      access: (definition.access ?? "token") as Uploader["access"],
      enabled: (definition.enabled ?? true) as boolean,
      allowedContentTypes: list(definition.allowedContentTypes),
      maxSizeInBytes: (definition.maxSizeInBytes ?? null) as number | null,
      byType: uploaderByType(definition.byType as Uploader["byType"]),
      folderId: (definition.folderId ?? null) as string | null,
      policyId: (definition.policyId ?? null) as string | null,
      visibility: (definition.visibility ?? "private") as Uploader["visibility"],
      processingOptions: (definition.processingOptions ?? null) as Uploader["processingOptions"],
      revealDecision: (definition.revealDecision ?? false) as boolean,
      allowOverwrite: (definition.allowOverwrite ?? false) as boolean,
      dailyUploadLimit: (definition.dailyUploadLimit ?? null) as number | null,
    };
    if (values.access === "anyone" && !values.dailyUploadLimit)
      throw fail(API_ERROR_CODES.UPLOADER_DAILY_LIMIT_REQUIRED);
    return values;
  }

  private createUploader(body: Record<string, unknown>): Uploader {
    const values = this.parseUploaderDefinition(body, "", { allowRevision: false });
    if (this.configuredUploaders.has(values.key)) {
      throw fail(API_ERROR_CODES.UPLOADER_KEY_TAKEN, { details: { key: values.key } });
    }
    const now = this.now();
    const uploader: Uploader = {
      id: this.createId("upl"),
      projectId: this.projectId,
      createdByUserId: null,
      ...values,
      revision: 1,
      createdAt: now,
      updatedAt: now,
    };
    this.configuredUploaders.set(uploader.key, uploader);
    return uploader;
  }

  private updateUploader(uploaderId: string, body: Record<string, unknown>): Uploader {
    const existing = this.findUploaderById(uploaderId);
    rejectUnknownKeys(body, "", [
      "revision",
      "name",
      "access",
      "enabled",
      "allowedContentTypes",
      "maxSizeInBytes",
      "byType",
      "folderId",
      "policyId",
      "visibility",
      "processingOptions",
      "revealDecision",
      "allowOverwrite",
      "dailyUploadLimit",
    ]);
    if (body.revision !== undefined && body.revision !== existing.revision) {
      throw fail(API_ERROR_CODES.UPLOADER_REVISION_CONFLICT, {
        details: { key: existing.key, revision: existing.revision },
      });
    }
    const merged = {
      ...existing,
      ...(body.name !== undefined && { name: body.name }),
      ...(body.access !== undefined && { access: body.access }),
      ...(body.enabled !== undefined && { enabled: body.enabled }),
      ...(body.allowedContentTypes !== undefined && {
        allowedContentTypes:
          Array.isArray(body.allowedContentTypes) && body.allowedContentTypes.length
            ? [...new Set(body.allowedContentTypes as string[])]
            : null,
      }),
      ...(body.maxSizeInBytes !== undefined && { maxSizeInBytes: body.maxSizeInBytes }),
      ...(body.byType !== undefined && { byType: body.byType }),
      ...(body.folderId !== undefined && { folderId: body.folderId }),
      ...(body.policyId !== undefined && { policyId: body.policyId }),
      ...(body.visibility !== undefined && { visibility: body.visibility }),
      ...(body.processingOptions !== undefined && { processingOptions: body.processingOptions }),
      ...(body.revealDecision !== undefined && { revealDecision: body.revealDecision }),
      ...(body.allowOverwrite !== undefined && { allowOverwrite: body.allowOverwrite }),
      ...(body.dailyUploadLimit !== undefined && { dailyUploadLimit: body.dailyUploadLimit }),
    };
    const values = this.parseUploaderDefinition(
      {
        key: existing.key,
        name: merged.name,
        access: merged.access,
        enabled: merged.enabled,
        allowedContentTypes: merged.allowedContentTypes,
        maxSizeInBytes: merged.maxSizeInBytes,
        byType: merged.byType,
        folderId: merged.folderId,
        policyId: merged.policyId,
        visibility: merged.visibility,
        processingOptions: merged.processingOptions,
        revealDecision: merged.revealDecision,
        allowOverwrite: merged.allowOverwrite,
        dailyUploadLimit: merged.dailyUploadLimit,
      },
      "",
      { allowRevision: false },
    );
    const unchanged = Object.entries(values).every(
      ([key, value]) =>
        stringifyJsonCanonical(value) ===
        stringifyJsonCanonical(existing[key as keyof Uploader] ?? null),
    );
    if (unchanged) return existing;
    const uploader: Uploader = {
      ...existing,
      ...values,
      revision: existing.revision + 1,
      updatedAt: this.now(),
    };
    this.configuredUploaders.set(uploader.key, uploader);
    return uploader;
  }

  /** Like the API: every uploader's revision and settings are checked before any is saved. */
  private ensureUploaders(body: Record<string, unknown>) {
    if (!Array.isArray(body.uploaders))
      throw invalidField("validation/invalid-type", "uploaders", body.uploaders);
    const definitions = body.uploaders as Record<string, any>[];
    if (definitions.length === 0)
      throw invalidField("validation/too-small", "uploaders", definitions);
    const plans = definitions.map((definition, index) => {
      const path = `uploaders.${index}`;
      const values = this.parseUploaderDefinition(definition, path, { allowRevision: true });
      const existing = this.configuredUploaders.get(values.key);
      if (definition.revision !== undefined && definition.revision !== (existing?.revision ?? 0))
        throw fail(API_ERROR_CODES.UPLOADER_REVISION_CONFLICT, {
          details: { key: values.key, revision: existing?.revision ?? 0 },
        });
      return { existing, values };
    });
    return {
      uploaders: plans.map(({ existing, values }) => {
        if (existing) {
          const unchanged = Object.entries(values).every(
            ([key, value]) =>
              stringifyJsonCanonical(value) ===
              stringifyJsonCanonical(existing[key as keyof Uploader] ?? null),
          );
          if (unchanged) return existing;
        }
        const now = this.now();
        const uploader = {
          id: existing?.id ?? this.createId("upl"),
          projectId: this.projectId,
          createdByUserId: null,
          ...values,
          revision: (existing?.revision ?? 0) + 1,
          createdAt: existing?.createdAt ?? now,
          updatedAt: now,
        } as Uploader;
        this.configuredUploaders.set(uploader.key, uploader);
        return uploader;
      }),
    };
  }

  private deleteUploader(uploaderId: string) {
    const uploader = this.findUploaderById(uploaderId);
    this.configuredUploaders.delete(uploader.key);
    return {};
  }

  private toProjectSettings(): ProjectSettingsResource {
    return {
      projectId: this.projectId,
      revision: this.settingsRevision,
      avatarUploaderId: null,
      attachmentUploaderId: this.attachmentUploaderId,
      settings: {
        retainContent: true,
        trashRetentionDays: 30,
        blockUnmoderatedAssets: true,
        storeSensitiveMetadata: false,
        streamingEnabled: false,
        streamingMaxResolution: "2160p",
        autoTaggingEnabled: false,
        aiMediaSearchEnabled: false,
        remoteUrlRule: null,
        origins: [],
        defaultFolderId: null,
        humanCheck: "invisible",
        nativeApps: false,
        allowUploadsFromAnyOrigin: false,
        ...this.projectSettingsValues,
        discussions: resolveDiscussionSettings(
          this.projectSettingsValues.discussions as Partial<DiscussionSettings> | undefined,
        ),
        theme: resolveSiteTheme(this.projectSettingsValues.theme as Partial<SiteTheme> | undefined),
        humanReview: {
          allowedSamplePercent: 0,
          restrictedSamplePercent: 0,
          uncertaintyMarginPercent: 0,
          reviewMissingEvidence: false,
          ...(this.projectSettingsValues.humanReview as object | undefined),
        },
        // Like the API, which merges a patch with the settings' defaults: what is stored changes
        // the defaults member by member.
        authorRules: applyMergePatch(
          DEFAULT_AUTHOR_RULES,
          this.projectSettingsValues.authorRules ?? {},
        ),
        authorSignals: applyMergePatch(
          DEFAULT_AUTHOR_SIGNALS,
          this.projectSettingsValues.authorSignals ?? {},
        ),
      } as ProjectSettingsResource["settings"],
    };
  }

  private checkSettingsRevision(revision: unknown) {
    if (revision !== undefined && revision !== null && Number(revision) !== this.settingsRevision)
      throw fail(API_ERROR_CODES.PROJECT_SETTINGS_REVISION_CONFLICT);
  }

  /** Replaces the settings: those left out return to their defaults. */
  private async replaceProjectSettings(
    body: Record<string, unknown>,
  ): Promise<ProjectSettingsResource> {
    this.checkSettingsRevision(body.revision);
    const settings = checkObject(body.settings, "settings");
    const checkedOrigins =
      settings.origins !== undefined
        ? checkProjectOrigins(settings.origins, "settings.origins")
        : undefined;
    if (settings.defaultFolderId !== undefined) {
      await this.checkProjectFolderId(settings.defaultFolderId, "settings.defaultFolderId");
    }
    if (settings.humanCheck !== undefined) {
      checkEnum(settings.humanCheck, "settings.humanCheck", HUMAN_CHECK_MODES);
    }
    if (settings.nativeApps !== undefined) {
      checkNativeApps(settings.nativeApps, "settings.nativeApps");
    }
    if (settings.allowUploadsFromAnyOrigin !== undefined) {
      checkNativeApps(settings.allowUploadsFromAnyOrigin, "settings.allowUploadsFromAnyOrigin");
    }
    const checkedDiscussions =
      settings.discussions !== undefined
        ? checkDiscussionSettings(settings.discussions, "settings.discussions")
        : undefined;
    const checkedTheme =
      settings.theme !== undefined ? checkSiteTheme(settings.theme, "settings.theme") : undefined;

    const before = stringifyJsonCanonical(this.toProjectSettings().settings);
    const previous = this.projectSettingsValues;
    this.projectSettingsValues = {
      ...settings,
      ...(checkedOrigins && { origins: checkedOrigins }),
      ...(checkedDiscussions && {
        discussions: resolveDiscussionSettings(checkedDiscussions),
      }),
      ...(checkedTheme && { theme: resolveSiteTheme(checkedTheme) }),
    };
    if (stringifyJsonCanonical(this.toProjectSettings().settings) === before) {
      this.projectSettingsValues = previous;
    } else {
      this.settingsRevision += 1;
      // Like the API, the attachments' uploader is made when they are first turned on, and stays.
      if (this.toProjectSettings().settings.discussions.attachments)
        this.attachmentUploaderId ??= this.createId("upl");
    }
    return this.toProjectSettings();
  }

  /**
   * Changes the settings `body.settings` sends, as a JSON Merge Patch, keeping the rest: `null`
   * returns a setting to its default.
   */
  private async updateProjectSettings(
    body: Record<string, unknown>,
  ): Promise<ProjectSettingsResource> {
    this.checkSettingsRevision(body.revision);
    const settings = checkObject(body.settings, "settings");
    if (settings.origins !== undefined && settings.origins !== null) {
      checkProjectOrigins(settings.origins, "settings.origins");
    }
    if (settings.defaultFolderId !== undefined) {
      await this.checkProjectFolderId(settings.defaultFolderId, "settings.defaultFolderId");
    }
    if (settings.humanCheck !== undefined && settings.humanCheck !== null) {
      checkEnum(settings.humanCheck, "settings.humanCheck", HUMAN_CHECK_MODES);
    }
    if (settings.nativeApps !== undefined && settings.nativeApps !== null) {
      checkNativeApps(settings.nativeApps, "settings.nativeApps");
    }
    if (
      settings.allowUploadsFromAnyOrigin !== undefined &&
      settings.allowUploadsFromAnyOrigin !== null
    ) {
      checkNativeApps(settings.allowUploadsFromAnyOrigin, "settings.allowUploadsFromAnyOrigin");
    }
    if (settings.discussions !== undefined && settings.discussions !== null) {
      checkDiscussionSettings(settings.discussions, "settings.discussions");
    }
    if (settings.theme !== undefined && settings.theme !== null) {
      checkSiteTheme(settings.theme, "settings.theme");
    }
    const merged = normalizePatchedProjectSettings(
      applyMergePatch(this.toProjectSettings().settings, settings),
    ) as Record<string, unknown>;
    return this.replaceProjectSettings({
      ...body,
      settings: merged,
    });
  }

  private async toProjectUsage(query: URLSearchParams): Promise<ProjectUsage> {
    const rawPeriod = query.get("period");
    const periodKind: "month" | "year" =
      rawPeriod === null ? "month" : (rawPeriod as "month" | "year");
    if (rawPeriod !== null) {
      checkEnum(rawPeriod, "period", ["month", "year"]);
    }
    const now = this.now();
    const current = new Date(now);
    const start =
      periodKind === "year"
        ? Date.UTC(current.getUTCFullYear() - 1, current.getUTCMonth(), current.getUTCDate())
        : Date.UTC(current.getUTCFullYear(), current.getUTCMonth(), 1);
    const end =
      periodKind === "month"
        ? Date.UTC(current.getUTCFullYear(), current.getUTCMonth() + 1, 1) - 1
        : now;
    const today = current.toISOString().slice(0, 10);
    const assets = await this.databaseStorage.listAssets(this.projectId);
    const imageCount = assets.filter((asset) => asset.type === "image").length;
    const textCount = assets.filter((asset) => asset.type === "text").length;
    const meter = (
      name: ProjectUsage["meters"][number]["meter"],
      quantity: number,
    ): ProjectUsage["meters"][number] => ({
      meter: name,
      quantity,
      daily: quantity > 0 ? [{ date: today, quantity }] : [],
    });
    return {
      projectId: this.projectId,
      period: { kind: periodKind, start, end },
      updatedAt: now,
      meters: [
        meter("asset_search", 0),
        meter("asset_media_search_indexing", 0),
        meter("asset_storage_mb_hours", 0),
        meter("asset_read", 0),
        meter("image_transformed", 0),
        meter("website_ingestion", 0),
        meter("text_classification_tokens", textCount),
        meter("image_classification", imageCount),
        meter("ocr_classification", 0),
        meter("stream_encoding_minutes", 0),
      ],
    };
  }

  private normalizeMetadataField(
    raw: Record<string, unknown>,
    path = "",
  ): MetadataFieldsResource["fields"][number] {
    const fieldPath = (name: string) => (path ? `${path}.${name}` : name);
    const id = checkString(raw.id, fieldPath("id"), 1, 128);
    if (!/^[a-zA-Z][a-zA-Z0-9._-]*$/.test(id)) {
      throw invalidField("validation/invalid-format", fieldPath("id"), id);
    }
    const title = checkString(raw.title, fieldPath("title"), 1, 100);
    const description =
      raw.description === undefined || raw.description === null
        ? undefined
        : checkString(raw.description, fieldPath("description"), 0, 500);
    checkEnum(raw.type, fieldPath("type"), [
      "string",
      "number",
      "boolean",
      "date",
      "url",
      "select",
    ]);
    const allowedValues =
      raw.allowedValues === undefined
        ? undefined
        : checkAllowedValues(raw.allowedValues, fieldPath("allowedValues"));
    const icon = (raw.icon ?? "tag") as MetadataFieldsResource["fields"][number]["icon"];
    checkEnum(icon, fieldPath("icon"), [
      "tag",
      "hash",
      "user",
      "folder",
      "layers",
      "photo",
      "link",
    ]);
    const color = (raw.color ?? "#64748b") as string;
    if (typeof color !== "string") {
      throw invalidField("validation/invalid-type", fieldPath("color"), color);
    }
    if (!/^#[0-9a-fA-F]{6}$/.test(color)) {
      throw invalidField("validation/invalid-format", fieldPath("color"), color);
    }
    // Only a `select` field lists its allowed values, and it must.
    if ((raw.type === "select") !== Boolean(allowedValues))
      throw invalidField("validation/invalid-value", fieldPath("allowedValues"), allowedValues);
    return {
      id,
      title,
      ...(description !== undefined && { description }),
      type: raw.type as MetadataFieldsResource["fields"][number]["type"],
      ...(allowedValues && { allowedValues }),
      icon: icon as MetadataFieldsResource["fields"][number]["icon"],
      color,
    };
  }

  private toMetadataFields(): MetadataFieldsResource {
    return {
      projectId: this.projectId,
      revision: this.settingsRevision,
      fields: this.metadataFieldList as MetadataFieldsResource["fields"],
    };
  }

  private getMetadataField(fieldId: string): MetadataFieldsResource["fields"][number] {
    const field = this.metadataFieldList.find(({ id }) => id === fieldId);
    if (!field) throw fail(API_ERROR_CODES.METADATA_FIELD_NOT_FOUND, { details: { fieldId } });
    return field as MetadataFieldsResource["fields"][number];
  }

  private createMetadataField(
    body: Record<string, unknown>,
  ): MetadataFieldsResource["fields"][number] {
    rejectUnknownKeys(body, "", [
      "revision",
      "id",
      "title",
      "description",
      "type",
      "allowedValues",
      "icon",
      "color",
    ]);
    this.checkSettingsRevision(body.revision);
    const created = this.normalizeMetadataField(body);
    if (this.metadataFieldList.some(({ id }) => id === created.id)) {
      throw fail(API_ERROR_CODES.METADATA_FIELD_ALREADY_EXISTS, {
        details: { fieldId: created.id },
      });
    }
    this.metadataFieldList = [...this.metadataFieldList, created];
    this.settingsRevision += 1;
    return created;
  }

  private updateMetadataField(
    fieldId: string,
    body: Record<string, unknown>,
  ): MetadataFieldsResource["fields"][number] {
    rejectUnknownKeys(body, "", [
      "revision",
      "title",
      "description",
      "type",
      "allowedValues",
      "icon",
      "color",
    ]);
    const index = this.metadataFieldList.findIndex(({ id }) => id === fieldId);
    if (index < 0) throw fail(API_ERROR_CODES.METADATA_FIELD_NOT_FOUND, { details: { fieldId } });
    this.checkSettingsRevision(body.revision);
    const existing = this.metadataFieldList[index]!;
    const merged = this.normalizeMetadataField({
      ...existing,
      ...(body.title !== undefined && { title: body.title }),
      ...(body.type !== undefined && { type: body.type }),
      // A field that stops being a `select` loses its list.
      ...((body.type ?? existing.type) !== "select" && { allowedValues: undefined }),
      ...(body.allowedValues !== undefined && { allowedValues: body.allowedValues }),
      ...(body.icon !== undefined && { icon: body.icon }),
      ...(body.color !== undefined && { color: body.color }),
      description:
        body.description === null ? undefined : (body.description ?? existing.description),
    });
    if (stringifyJsonCanonical(merged) !== stringifyJsonCanonical(existing)) {
      this.metadataFieldList = this.metadataFieldList.map((entry, idx) =>
        idx === index ? merged : entry,
      );
      this.settingsRevision += 1;
    }
    return merged;
  }

  /** Creates or replaces fields by ID, keeping the others in order. */
  private ensureMetadataFields(body: Record<string, unknown>): MetadataFieldsResource {
    this.checkSettingsRevision(body.revision);
    if (!Array.isArray(body.fields))
      throw invalidField("validation/invalid-type", "fields", body.fields);
    const rawFields = body.fields as Record<string, unknown>[];
    if (rawFields.length === 0) throw invalidField("validation/too-small", "fields", rawFields);
    const fields = rawFields.map((field, index) =>
      this.normalizeMetadataField(field, `fields.${index}`),
    );
    const byId = new Map(fields.map((field) => [field.id, field]));
    const merged = [
      ...this.metadataFieldList.map((field) => byId.get(field.id as string) ?? field),
      ...fields.filter((field) => !this.metadataFieldList.some(({ id }) => id === field.id)),
    ];
    if (stringifyJsonCanonical(merged) !== stringifyJsonCanonical(this.metadataFieldList)) {
      this.metadataFieldList = merged;
      this.settingsRevision += 1;
    }
    return this.toMetadataFields();
  }

  private deleteMetadataField(fieldId: string, query: URLSearchParams): MetadataFieldsResource {
    const revision = coercedInteger(query.get("revision") ?? undefined, "revision", {
      positive: true,
    });
    if (!this.metadataFieldList.some(({ id }) => id === fieldId))
      throw fail(API_ERROR_CODES.METADATA_FIELD_NOT_FOUND, { details: { fieldId } });
    this.checkSettingsRevision(revision);
    this.metadataFieldList = this.metadataFieldList.filter(({ id }) => id !== fieldId);
    this.settingsRevision += 1;
    return this.toMetadataFields();
  }

  // ---- Lenses ------------------------------------------------------------------------------

  /**
   * The refusal for a URL's own transform options, as the CDN gives it: a signature, when given,
   * must be the API key's for the URL as written; otherwise options beyond the project's unsigned
   * transforms (its widths and heights, `dpr` 1 to 3 and `format`) need one, unless the request
   * carries the project's API key. Options no signature could make valid are refused as invalid.
   */
  private async checkTransformAuthorized(
    request: MockRequest,
    options: Record<string, unknown> | undefined,
    hasApiKey: boolean,
  ): Promise<Response | undefined> {
    if (!options || Object.keys(options).length === 0) return;
    const { url } = request;
    const signature = new URL(url).searchParams.get(TRANSFORM_SIGNATURE_PARAM);
    if (signature !== null) {
      const [assetSegment = "", resource = "", ...selector] = request.rawSegments.slice(2);
      const expected = await signTransform(
        { projectId: this.projectId, assetSegment, resource, selector: selector.join("/") },
        this.apiKey,
      );
      if (signature === expected) return;
      return this.jsonResponse(
        403,
        { code: "transform/signature-invalid", message: "The transform signature is invalid" },
        url,
      );
    }
    if (hasApiKey) return;
    const allowed = Object.entries(options).every(([key, value]) => {
      if (key === "dpr") return value === 1 || value === 2 || value === 3;
      return key === "format" && typeof value === "string";
    });
    if (allowed) return;
    const { unknownKeys, invalidKeys } = checkTransformOptions(options);
    if (unknownKeys.length || invalidKeys.length)
      return this.jsonResponse(
        400,
        {
          code: "transform-options/invalid",
          message: `Invalid transform options: ${[...unknownKeys, ...invalidKeys].join(", ")}`,
        },
        url,
      );
    return this.jsonResponse(
      403,
      {
        code: "transform/signature-required",
        message:
          "Direct transform options other than `dpr` and `format` require a signed URL. Sign the URL on your server with one of the project's API keys, or use a lens.",
      },
      url,
    );
  }

  /** Saves each lens in order, like the API: new ones, or a changed definition. */
  private ensureLenses(body: Record<string, unknown>) {
    if (!Array.isArray(body.lenses))
      throw invalidField("validation/invalid-type", "lenses", body.lenses);
    const lenses = body.lenses as LensDefinition[];
    if (lenses.length === 0) throw invalidField("validation/too-small", "lenses", lenses);
    lenses.forEach((lens, index) => {
      checkLensTransform(lens.transform, `lenses.${index}.transform`);
    });
    return { lenses: lenses.map((lens) => this.ensureLens(lens)) };
  }

  private ensureLens(options: LensDefinition): Lens {
    const existing = this.lenses.get(options.identifier);
    if (!existing) return this.saveNewLens(options);
    // Left out, the lens keeps the setting it has.
    const renderOnUpload = options.renderOnUpload ?? existing.renderOnUpload;
    const hasMatchingDefinition =
      existing.name === options.name &&
      (existing.description ?? null) === (options.description ?? null) &&
      existing.type === options.type &&
      existing.active === (options.active ?? true) &&
      existing.renderOnUpload === renderOnUpload &&
      stringifyJsonCanonical(existing.transform ?? null) ===
        stringifyJsonCanonical(options.transform ?? null);
    if (hasMatchingDefinition) return existing;
    const lens = {
      ...existing,
      ...options,
      active: options.active ?? true,
      renderOnUpload,
      updatedAt: this.now(),
    };
    this.lenses.set(lens.identifier, lens);
    return lens;
  }

  private saveNewLens(options: LensDefinition): Lens {
    if (BUILT_IN_LENSES.has(options.identifier))
      throw fail(API_ERROR_CODES.LENS_IDENTIFIER_RESERVED, {
        details: { identifier: options.identifier },
      });
    const now = this.now();
    const lens: Lens = {
      id: this.createId("lens"),
      projectId: this.projectId,
      ...options,
      active: options.active ?? true,
      renderOnUpload: options.renderOnUpload ?? false,
      createdAt: now,
      updatedAt: now,
    };
    this.lenses.set(lens.identifier, lens);
    return lens;
  }

  /** A page of the project's lenses, newest first unless `sort` says otherwise. */
  private listLenses(query: URLSearchParams): LensPage {
    return createPage([...this.lenses.values()], this.pageQuery(query), {
      scope: `lenses:${this.projectId}`,
      fail: this.pageFailure,
    });
  }

  private createLens(body: Record<string, unknown>): Lens {
    const definition = body as LensDefinition;
    if (typeof definition.identifier !== "string")
      throw invalidField("validation/invalid-type", "identifier", definition.identifier);
    if (!definition.identifier)
      throw invalidField("validation/too-small", "identifier", definition.identifier);
    checkLensTransform(definition.transform, "transform");
    if (this.lenses.has(definition.identifier))
      throw fail(API_ERROR_CODES.LENS_IDENTIFIER_TAKEN, {
        details: { identifier: definition.identifier },
      });
    return this.saveNewLens(definition);
  }

  private findLens(lensId: string): Lens {
    const lens = [...this.lenses.values()].find((candidate) => candidate.id === lensId);
    if (!lens) throw fail(API_ERROR_CODES.LENS_NOT_FOUND);
    return lens;
  }

  private updateLens(lensId: string, body: Record<string, unknown>): Lens {
    const lens = this.findLens(lensId);
    const { identifier: _identifier, ...changes } = body as Partial<LensDefinition>;
    checkLensTransform(changes.transform, "transform");
    return this.ensureLens({ ...lens, ...changes });
  }

  private deleteLens(lensId: string): Record<string, never> {
    this.lenses.delete(this.findLens(lensId).identifier);
    return {};
  }

  // ---- CDN ---------------------------------------------------------------------------------

  /**
   * Serves an asset's resources like the CDN (`/assets/:projectId/:asset/:resource`): `200` with
   * `Content-Type`, `Content-Length`, `Cache-Control`, `Cache-Tag`, the CDN's protection headers
   * and, for still images, `ETag` and `Expires`; or a JSON error body with `400`, `403` or `404`.
   * `original` is the upload; `rendered` the image, PDF, video or audio file `content.rendered`
   * describes; `preview` the still `content.preview` describes; and `placeholder` its ThumbHash as a
   * PNG. The mock converts nothing: an upload stands in for its rendered file, an image for its own
   * preview, and the placeholder PNG for a screenshot, page, poster or waveform.
   */
  private async serveCdn(request: MockRequest): Promise<Response> {
    const { url, segments, query } = request;
    const [root, projectId, , resource] = segments;
    const assetSegment = request.rawSegments[2] ?? "";
    const selectorPath = request.rawSegments.slice(4);
    const notFound = () =>
      this.jsonResponse(404, { code: "asset/not-found", message: "Asset not found" }, url);
    const noRenderedVersion = () =>
      this.jsonResponse(
        404,
        { code: "asset/no-rendered-version", message: "This asset has no such resource" },
        url,
      );
    const invalidTransform = () =>
      this.jsonResponse(
        400,
        { code: "transform/invalid", message: "Invalid transform selector" },
        url,
      );
    // Like the CDN (serveAssetResource.ts), everything beneath `/hls/` is the HLS stream's
    // playlists and segments, which take no lens or transform; otherwise the selector after the
    // resource is read (AssetTransformParser.ts), and the original and the embed page take none.
    const isHls = resource === "hls";
    let selector: ReturnType<typeof parseTransformSelector>;
    try {
      selector = parseTransformSelector(isHls ? "" : selectorPath.join("/"));
    } catch {
      return invalidTransform();
    }
    const hasSelector = Boolean(selector.lens || selector.options);
    if (
      (resource === "original" ||
        resource === "embed" ||
        resource === "info" ||
        resource === "captions.vtt") &&
      hasSelector
    ) {
      return invalidTransform();
    }
    if (root !== "assets" || projectId !== this.projectId || !assetSegment) return notFound();
    const assets = await this.databaseStorage.listAssets(this.projectId);
    // Like the CDN (CdnUtils.ts), the asset is `ext:` and its URL-encoded external ID, a grant
    // (`sig_…`) or its ID.
    let grant: Exclude<Awaited<ReturnType<typeof readApiKeyGrant>>, "lifetime">;
    let asset: Asset | undefined;
    if (assetSegment.startsWith(ASSET_GRANT_TOKEN_PREFIX)) {
      const read = await readApiKeyGrant(assetSegment, this.apiKey, projectId, this.now());
      if (read === "lifetime") {
        return this.jsonResponse(
          403,
          {
            code: API_ERROR_CODES.SIGNED_URL_INVALID,
            message: `The signed URL lasts longer than ${SIGNED_ASSET_URL_MAX_TTL_SECONDS} seconds (24 hours), the longest a signed URL may last. Sign it with a shorter expiresIn.`,
            details: { maxExpiresInSeconds: SIGNED_ASSET_URL_MAX_TTL_SECONDS },
          },
          url,
        );
      }
      grant = read;
      if (!grant) {
        return this.jsonResponse(
          403,
          { code: "signed-url/invalid", message: "The signed asset URL's grant is invalid" },
          url,
        );
      }
      if (grant.expiresAt <= this.now()) {
        return this.jsonResponse(
          403,
          { code: "signed-url/expired", message: "The signed URL has expired" },
          url,
        );
      }
      const granted = grant.asset;
      asset = assets.find((candidate) =>
        "assetId" in granted
          ? candidate.id === granted.assetId
          : holdsExternalId(candidate, granted.externalId),
      );
    } else if (assetSegment.startsWith("ext:")) {
      let externalId: string | undefined;
      try {
        externalId = decodeURIComponent(assetSegment.slice("ext:".length));
      } catch {}
      asset = externalId
        ? assets.find((candidate) => holdsExternalId(candidate, externalId))
        : undefined;
    } else {
      const assetId = decodeSegment(assetSegment);
      asset = assets.find((candidate) => candidate.id === assetId);
    }
    // Like the CDN, a trashed asset isn't delivered, as if it were deleted, until it is restored.
    if (!asset || asset.trashedAt) return notFound();
    // Like the CDN (assertGrantSignerMayShare), a grant works only while its key may share the
    // asset's folder. The mock's default key has no grants and may share every asset, as a server
    // integration's key can.
    if (
      grant &&
      !this.attachmentGrants.has(assetSegment) &&
      this.grants.length > 0 &&
      !permits(
        this.grants,
        "assets:share",
        asset.folderId ?? null,
        await this.databaseStorage.listFolders(this.projectId),
      )
    ) {
      return this.jsonResponse(
        403,
        {
          code: "signed-url/signer-cannot-share",
          message: "The API key that signed this URL can't share the asset",
        },
        url,
      );
    }
    // Like the CDN (isGrantScopeCovering): the original only with an original grant, a transform
    // grant only with matching normalized transform options on that resource, and under a lens's
    // grant only that lens's rendered and preview images, without overlays of the URL's own.
    if (grant && !(await grantCovers(grant.scope, resource, selectorPath.join("/"), selector))) {
      return this.jsonResponse(
        403,
        {
          code: "signed-url/not-granted",
          message: "This signed asset URL doesn't grant this resource",
        },
        url,
      );
    }
    const hasApiKey = request.headers.get("x-api-key") === this.apiKey;
    // Like the CDN, a lens must be one of the project's or a built-in one.
    if (selector.lens && !this.lenses.has(selector.lens) && !BUILT_IN_LENSES.has(selector.lens)) {
      return this.jsonResponse(
        404,
        { code: "lens/not-found", message: "Lens could not be applied" },
        url,
      );
    }
    // Like the CDN (TransformAuthorization.ts), the URL's own options need a valid signature, the
    // project's API key or to stay within the project's unsigned transforms.
    const transformRefusal = await this.checkTransformAuthorized(
      request,
      selector.options,
      hasApiKey,
    );
    if (transformRefusal) return transformRefusal;
    const notAvailable = () =>
      this.jsonResponse(
        403,
        { code: "asset/not-available", message: "Asset is not available" },
        url,
      );
    const grants = hasApiKey ? this.grants : [];
    const folders = await this.databaseStorage.listFolders(this.projectId);
    const canDownload = () => permits(grants, "assets:download", asset.folderId ?? null, folders);
    const status = asset.classification.moderation.decision;
    const isHead = request.method === "HEAD";
    const { rendered, preview } = asset.content;
    // Like the CDN (isAssetContentNotKept), removed content answers everyone as an unknown asset
    // does, before any access check and on every resource but /info, which reports it unavailable.
    if (resource !== "info" && asset.content.status === "removed") return notFound();
    // Like the CDN, a private asset answers anyone without a grant or the project's API key as an
    // unknown asset does, whatever its state.
    if (asset.visibility !== "public" && !grant && !hasApiKey && resource !== "info") {
      return notFound();
    }
    if (resource === "info") return this.serveInfo(request, asset, Boolean(grant) || canDownload());
    // Like the CDN, a safety hold refuses every resource.
    if (asset.content.safetyHold) return notAvailable();

    if (resource === "placeholder") {
      // Like the CDN (uzeServeAssetPlaceholder), a public asset's placeholder stands in for it
      // whatever its decision, a block included; a private one needs a grant or download access.
      if (asset.visibility !== "public" && !grant && !canDownload()) return notFound();
      const thumbhash = preview?.thumbhash;
      if (!thumbhash || status === "purged") return notAvailable();
      return this.cdnResponse(isHead, mockPlaceholderPng(thumbhash), url, {
        "Content-Type": "image/png",
        "Cache-Control": asset.visibility !== "public" ? "private, no-store" : "public, no-cache",
        "Cache-Tag": `asset-${asset.id}`,
        ETag: `"${thumbhash}"`,
      });
    }

    // Like the CDN, delivery checks come first and refuse everyone: content still uploading,
    // blocked or purged, failed processing, and an original with no bytes.
    const storedContent = await this.imageStorage.getContent(asset.id);
    if (
      asset.upload.status === "uploading" ||
      status === "purged" ||
      status === "blocked" ||
      asset.classification.status === "failed" ||
      (resource === "original" && !storedContent)
    ) {
      return notAvailable();
    }
    // Then the viewer: content still being moderated, regional outcomes for the viewer's region,
    // and age-restricted content, which needs `viewerClaims.ageConfirmed` whatever the key. Then
    // access: private assets need an API key with `assets:download` for the asset's folder.
    const claims = readViewerClaims(request);
    if (!claims) return this.jsonResponse(400, { code: "viewer-claims/invalid" }, url);
    const gate = this.viewerAvailability(asset, claims);
    if (gate.availability === "unavailable")
      return gate.code === "asset/not-available"
        ? notAvailable()
        : this.jsonResponse(403, { code: gate.code }, url);
    if (gate.availability === "age-restricted")
      return this.jsonResponse(403, { code: "viewer/age-confirmation-required" }, url);
    const isPrivate = asset.visibility !== "public";
    if (isPrivate && !grant && !canDownload()) {
      return this.jsonResponse(
        403,
        {
          code: "auth/permission-denied",
          message: "This API key needs assets:download permission for this asset’s folder.",
        },
        url,
      );
    }

    // The embed page shows any asset that may be delivered, as its viewer for the asset's type or a
    // notice that the type has none.
    if (resource === "embed") {
      return this.cdnResponse(isHead, new TextEncoder().encode(MOCK_EMBED_HTML), url, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "private, no-store",
        "Cache-Tag": `asset-${asset.id}`,
        "X-Content-Type-Options": "nosniff",
      });
    }

    // Then whether the asset has the resource, and whether it is a still image that takes a lens
    // or transform: the preview always is, the rendered file only when it is an image.
    const hasPlaintextRendered = asset.type === "plaintext-document" && Boolean(storedContent);
    if (
      (resource === "rendered" && !rendered && !hasPlaintextRendered) ||
      (resource === "preview" && !preview)
    ) {
      return noRenderedVersion();
    }
    // The mock never prepares a stream, so it has no playlists or segments to serve.
    if (isHls && asset.content.hls?.status !== "ready") return noRenderedVersion();
    // Nor does it transcribe speech, so it has no captions (`captions.vtt`).
    if (resource === "captions.vtt" && !asset.content.captions) return noRenderedVersion();
    const stillImage =
      resource === "preview" || (resource === "rendered" && rendered?.kind === "image");
    if (!stillImage && hasSelector) return invalidTransform();

    // Then the options, checked against the transform schema once the asset may be served.
    if (selector.options) {
      const { unknownKeys, invalidKeys } = checkTransformOptions(selector.options);
      if (unknownKeys.length || invalidKeys.length) {
        return this.jsonResponse(
          400,
          {
            code: "transform-options/invalid",
            message: `Invalid transform options: ${[...unknownKeys, ...invalidKeys].join(", ")}`,
          },
          url,
        );
      }
    }

    // The bytes: the upload, which stands in for its own rendered file and an image's preview,
    // or the placeholder PNG for a still the mock doesn't make.
    const servesUpload =
      resource === "original" ||
      (resource === "rendered" && rendered?.kind !== "image") ||
      asset.type === "image";
    let bytes: Uint8Array<ArrayBuffer>;
    let contentType: string;
    if (servesUpload) {
      if (!storedContent) return notAvailable();
      const parts = [...storedContent.parts.entries()]
        .sort(([left], [right]) => left - right)
        .map(([, value]) => value);
      bytes = new Uint8Array(parts.reduce((sum, value) => sum + value.byteLength, 0));
      let offset = 0;
      for (const part of parts) {
        bytes.set(part, offset);
        offset += part.byteLength;
      }
      contentType =
        resource === "rendered" && rendered
          ? rendered.format
          : resource === "rendered" && asset.type === "plaintext-document"
            ? "text/plain; charset=utf-8"
            : (storedContent.type ?? "application/octet-stream");
    } else {
      bytes = mockPlaceholderPng(preview?.thumbhash ?? MOCK_THUMBHASH);
      contentType = "image/png";
    }
    const imageResponse = stillImage || (resource === "original" && asset.type === "image");
    const maxAge = grant
      ? Math.max(0, Math.min(86_400, Math.floor((grant.expiresAt - this.now()) / 1000)))
      : 86_400;
    const cacheControl =
      query.has("viewerClaims") || request.headers.has("X-CalmLens-Viewer-Claims")
        ? "private, no-store"
        : isPrivate && !grant
          ? "private, no-cache"
          : `${isPrivate ? "private" : "public"}, max-age=${maxAge}, must-revalidate`;
    return this.cdnResponse(isHead, bytes, url, {
      "Content-Type": contentType,
      "Cache-Control": cacheControl,
      "Cache-Tag": `asset-${asset.id}`,
      ...(imageResponse ? { ETag: `"${asset.id}"` } : {}),
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox; default-src 'none'",
      ...(isActiveContentType(contentType) ? { "Content-Disposition": "attachment" } : {}),
    });
  }

  /**
   * Whether the viewer the claims describe may see an asset that no unconditional check refused,
   * as the CDN decides (AssetAvailability.ts, decideAssetAvailability): while the project blocks
   * unmoderated assets, one still queued or processing is unavailable. Then the strictest of the
   * decision's regional outcomes that is stricter than its own status applies for the viewer's
   * country: blocked or purged is unavailable and age-restricted needs `ageConfirmed`. An asset with such an
   * outcome needs the viewer's region, which the CDN reads from the connection when the claims
   * leave it out; the mock has no connection, so it needs the claim.
   */
  private viewerAvailability(
    asset: Asset,
    claims: MockViewerClaims,
  ):
    | { availability: "unavailable"; code: "asset/not-available" | "viewer/region-required" }
    | { availability: "age-restricted" | "available" } {
    const settings = this.toProjectSettings().settings;
    const processing =
      asset.classification.status === "queued" || asset.classification.status === "processing";
    if (settings.blockUnmoderatedAssets && processing)
      return { availability: "unavailable", code: "asset/not-available" };
    if (asset.classification.faceDetection?.requirement === "not-met")
      return { availability: "unavailable", code: "asset/not-available" };
    const status = asset.classification.moderation.decision;
    const base = REGIONAL_STATUS_RANK[status as keyof typeof REGIONAL_STATUS_RANK] ?? 0;
    const stricter = (asset.classification.moderation.regions ?? []).filter(
      (entry) => REGIONAL_STATUS_RANK[entry.status] > base,
    );
    let delivered = status;
    if (stricter.length) {
      const region = claims.region;
      if (typeof region !== "string" || !region)
        return { availability: "unavailable", code: "viewer/region-required" };
      const applied = stricter
        .filter((entry) => entry.region === region)
        .sort((a, b) => REGIONAL_STATUS_RANK[b.status] - REGIONAL_STATUS_RANK[a.status])[0];
      if (applied?.status === "blocked" || applied?.status === "purged")
        return { availability: "unavailable", code: "asset/not-available" };
      if (applied?.status === "age-restricted") delivered = "age-restricted";
    }
    return delivered === "age-restricted" && claims.ageConfirmed !== true
      ? { availability: "age-restricted" }
      : { availability: "available" };
  }

  /**
   * The display info at `/info`, like the CDN's (AssetInfo.ts): the allowlisted fields and whether
   * the viewer the claims describe can see the content, decided as the other resources decide it.
   * A private asset's needs a grant or an API key with `assets:download`.
   */
  private serveInfo(request: MockRequest, asset: Asset, authorised: boolean): Response {
    const { url } = request;
    const isPrivate = asset.visibility !== "public";
    if (isPrivate && !authorised) {
      return this.jsonResponse(404, { code: "asset/not-found", message: "Asset not found" }, url);
    }
    const claims = readViewerClaims(request);
    if (!claims) return this.jsonResponse(400, { code: "viewer-claims/invalid" }, url);
    const status = asset.classification.moderation.decision;
    const restrictedInfo = isPrivate || status === "blocked" || status === "purged";
    if (restrictedInfo && !authorised)
      return this.jsonResponse(403, { code: "asset/not-available" }, url);
    const availability =
      asset.content.safetyHold ||
      asset.upload.status === "uploading" ||
      status === "blocked" ||
      status === "purged" ||
      asset.classification.status === "failed" ||
      asset.content.status === "removed"
        ? "unavailable"
        : this.viewerAvailability(asset, claims).availability;
    // One whose moderation failed waits for nothing.
    const moderationPending =
      availability === "unavailable" &&
      asset.upload.status !== "uploading" &&
      !asset.content.safetyHold &&
      (asset.classification.status === "queued" || asset.classification.status === "processing") &&
      this.toProjectSettings().settings.blockUnmoderatedAssets;
    const { content } = asset;
    const info = {
      id: asset.id,
      projectId: asset.projectId,
      type: asset.type,
      externalUrl: asset.externalUrl ?? null,
      content: {
        format: content.format,
        width: content.width,
        height: content.height,
        durationSeconds: content.durationSeconds,
        pageCount: content.pageCount,
        rendered: content.rendered,
        preview: content.preview,
        hls: content.hls,
        captions: content.captions,
      },
      availability,
      moderationPending,
    };
    const bytes = new TextEncoder().encode(JSON.stringify(info));
    return this.cdnResponse(request.method === "HEAD", bytes, url, {
      "Content-Type": "application/json",
      "Cache-Control": restrictedInfo ? "private, no-store" : "public, no-cache",
      "Cache-Tag": `asset-${asset.id}`,
    });
  }

  private cdnResponse(
    isHead: boolean,
    bytes: Uint8Array<ArrayBuffer>,
    url: string,
    headers: Record<string, string>,
  ): Response {
    return this.response(200, isHead ? null : bytes, url, {
      ...headers,
      "Content-Length": String(bytes.byteLength),
      "X-Mock-CalmLens-CDN-URL": url,
    });
  }
}

/** The SHA-256 of `bytes` in lowercase hex. */
async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>),
  );
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** How many bits two 64-character hex hashes differ by. */
function hashDistance(a: string, b: string): number {
  let distance = 0;
  for (let i = 0; i < 64; i += 8) {
    let bits =
      (Number.parseInt(a.slice(i, i + 8), 16) ^ Number.parseInt(b.slice(i, i + 8), 16)) >>> 0;
    while (bits) {
      bits &= bits - 1;
      distance++;
    }
  }
  return distance;
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((byte, i) => byte === b[i]);
}
