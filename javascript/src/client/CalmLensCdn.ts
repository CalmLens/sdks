import type { AssetInfo } from "../contract/AssetInfo.js";
import {
  assetGrantTransformHash,
  signAssetGrant,
  signedTransformSelector,
  signTransform,
  TRANSFORM_SIGNATURE_PARAM,
} from "../contract/AssetUrlSigning.js";
import type { ASSET_RESOURCE_PATHS as SHARED_ASSET_RESOURCE_PATHS } from "../contract/CdnUtils.js";
import { CalmLensError, invalidArgument, SDK_ERROR_CODES } from "./CalmLensError";
import { readBody, toHttpError } from "./CalmLensTransport";
import type {
  CdnAssetLocation,
  CdnAssetUrlOptions,
  CdnResource,
  GetAssetInfoOptions,
  SignAssetUrlOptions,
  SignedAssetUrl,
  ViewerClaims,
} from "./CalmLensTypes";
import { encodePathSegment, transformSelector } from "./CalmLensUtils";
import { parseViewerClaims } from "./CalmLensViewerClaims";

// The CDN's paths (shared/CdnUtils), kept here so the SDK loads none of the shared runtime; the
// types keep them in step, and every SDK's surface test checks each resource's path.
export const ASSET_RESOURCE_PATHS = {
  original: "original",
  rendered: "rendered",
  preview: "preview",
  placeholder: "placeholder",
  hls: "hls/index.m3u8",
  dash: "dash/manifest.mpd",
  captions: "captions.vtt",
  embed: "embed",
  info: "info",
} as const satisfies typeof SHARED_ASSET_RESOURCE_PATHS;

/** The prefix of an asset URL segment that names the asset by its external ID. */
const EXTERNAL_ID_SEGMENT_PREFIX = "ext:";

/** Every CDN resource beneath an asset URL, as `getAssetUrl` and `signAssetUrl` accept them. */
export const CDN_RESOURCES = Object.keys(ASSET_RESOURCE_PATHS) as CdnResource[];

/** A signed URL's lifetime when `expiresIn` is omitted: 15 minutes. */
export const DEFAULT_SIGNED_URL_EXPIRES_IN = 60 * 15;

/**
 * The asset segment of a CDN URL: the asset ID, or `ext:` and the URL-encoded external ID. Exactly
 * one of them must be given.
 */
export const getAssetSegment = (options: { assetId?: unknown; externalId?: unknown }): string => {
  const { assetId, externalId } = options;
  if ((assetId === undefined) === (externalId === undefined)) {
    throw invalidArgument("Pass either assetId or externalId");
  }
  if (assetId !== undefined) return encodePathSegment(assetId, "Asset ID");
  if (typeof externalId !== "string" || !externalId) {
    throw invalidArgument("External ID is required");
  }
  return `${EXTERNAL_ID_SEGMENT_PREFIX}${encodeURIComponent(externalId)}`;
};

/**
 * The viewer claims a URL carries: the region, and `ageConfirmed` only when true. Unconfirmed age
 * and no region are the CDN's defaults, left out so default URLs stay cacheable.
 */
export const toUrlViewerClaims = (claims: unknown): ViewerClaims | undefined => {
  if (claims === undefined) return undefined;
  const parsed = parseViewerClaims(claims);
  if (!parsed) {
    throw invalidArgument(
      "viewerClaims must be an object with an optional region string and boolean ageConfirmed",
    );
  }
  const { region, ageConfirmed } = parsed;
  if (!region && ageConfirmed !== true) return undefined;
  return { ...(region ? { region } : {}), ...(ageConfirmed === true ? { ageConfirmed } : {}) };
};

/** The `?viewerClaims=` query of a URL with these claims, or an empty string for the defaults. */
export const viewerClaimsQuery = (claims: unknown): string => {
  const sent = toUrlViewerClaims(claims);
  return sent ? `?${new URLSearchParams({ viewerClaims: JSON.stringify(sent) })}` : "";
};

/** Strips an optional leading `@` on a lens identifier and rejects empty or bare `"@"`. */
const normalizeLens = (lens: unknown): string => {
  if (typeof lens !== "string") throw invalidArgument("Lens is required");
  const stripped = lens.startsWith("@") ? lens.slice(1) : lens;
  if (!stripped) throw invalidArgument("Lens is required");
  return stripped;
};

/**
 * Appends a resource (`rendered` unless one is given), its `@lens` and transform selector, and the
 * viewer claims to an asset URL (public or signed).
 */
export const appendAssetLocation = (assetUrl: string, location: CdnAssetLocation): string => {
  const { resource = "rendered", lens, transform, viewerClaims } = location;
  // A resource this SDK doesn't know is sent as its own path segment: the CDN decides.
  const resourcePath = Object.hasOwn(ASSET_RESOURCE_PATHS, resource)
    ? ASSET_RESOURCE_PATHS[resource as CdnResource]
    : encodePathSegment(resource, "resource");
  const normalizedLens = lens !== undefined ? normalizeLens(lens) : undefined;
  const selector = transformSelector(transform);
  const lensSegment =
    normalizedLens !== undefined ? `@${encodePathSegment(normalizedLens, "Lens")}` : undefined;
  // A lens's stream has files of its own, so its name comes before the playlist or manifest.
  const streamed = lensSegment !== undefined && (resource === "hls" || resource === "dash");
  const parts = [
    ...(lensSegment !== undefined && !streamed ? [lensSegment] : []),
    // Structured options are already path-safe: unreserved characters, escapes, `=`, `,`, `.`.
    ...(selector ? [typeof transform === "string" ? encodeURI(selector) : selector] : []),
  ];
  const path = `${assetUrl}/${streamed ? resourcePath.replace("/", `/${lensSegment}/`) : resourcePath}`;
  return `${parts.length ? `${path}/${parts.join(",")}` : path}${viewerClaimsQuery(viewerClaims)}`;
};

/** An asset's public resource URL beneath a CDN base URL, with any selector and claims. */
export const buildAssetUrl = (
  cdnBaseUrl: string,
  projectId: unknown,
  options: CdnAssetUrlOptions,
): string => {
  const { assetId, externalId, resource, lens, transform, viewerClaims } = options;
  const base = `${cdnBaseUrl.replace(/\/+$/, "")}/assets/${encodePathSegment(
    projectId,
    "Project ID",
  )}/${getAssetSegment({ assetId, externalId })}`;
  return appendAssetLocation(base, { resource, lens, transform, viewerClaims });
};

/**
 * Signs the transform of a CDN URL built by this SDK with `apiKey`, locally: appends the `s`
 * signature that lets the CDN serve options beyond the project's unsigned transforms. It covers
 * the asset, resource, lens and options except format and dpr (1, 2 or 3). It lasts while
 * the key is active. A URL without a selector is returned as it is.
 */
export const signTransformedUrl = async (
  url: string,
  projectId: unknown,
  apiKey: string,
): Promise<string> => {
  const [path = "", query] = url.split("?", 2);
  const prefix = `/assets/${encodePathSegment(projectId, "Project ID")}/`;
  const at = path.indexOf(prefix);
  if (at < 0) return url;
  const [assetSegment = "", resource = "", ...selector] = path.slice(at + prefix.length).split("/");
  if (!selector.length) return url;
  const signature = await signTransform(
    { projectId: String(projectId), assetSegment, resource, selector: selector.join("/") },
    apiKey,
  );
  const params = new URLSearchParams(query);
  params.set(TRANSFORM_SIGNATURE_PARAM, signature);
  return `${path}?${params}`;
};

/**
 * Signs an asset URL with `apiKey`, locally, as `cdn.signAssetUrl` does: a grant to one asset of
 * `projectId`, by ID or external ID, until it expires, for the original only when signed for
 * `original`. With a `lens`, the grant serves only that lens's `rendered` and `preview` files and
 * its stream, with its overlays drawn: not the clean image, another lens or the original. With a `transform`
 * (and no `lens`) that has options beyond `format` and `dpr`, the grant also binds that resource
 * and those normalized transform options (`t:<hash>`). The CDN checks it against the key, which
 * must still be active and allowed to share the asset. A transform is signed apart, as
 * `signTransformedUrl` signs it. `calmlens/testing` exports it as `signAssetUrl`, whose fixed
 * `now` (milliseconds since the epoch) gives the same URL every time, for comparing with known
 * URLs in tests.
 */
export const signAssetUrlWithApiKey = async (
  apiKey: string,
  { cdnBaseUrl, projectId }: { cdnBaseUrl: string; projectId: unknown },
  options: SignAssetUrlOptions,
  { now = Date.now() }: { now?: number } = {},
): Promise<SignedAssetUrl> => {
  if (!options || typeof options !== "object") throw invalidArgument("Options are required");
  const { assetId, externalId, expiresIn = DEFAULT_SIGNED_URL_EXPIRES_IN, ...location } = options;
  if (!Number.isInteger(expiresIn) || expiresIn < 1) {
    throw invalidArgument("expiresIn must be a whole number of seconds, at least 1");
  }
  getAssetSegment({ assetId, externalId });
  const resource = location.resource ?? "rendered";
  const normalizedLens = location.lens !== undefined ? normalizeLens(location.lens) : undefined;
  if (normalizedLens !== undefined && !["rendered", "preview", "hls", "dash"].includes(resource)) {
    throw invalidArgument(
      "A URL signed for a lens serves only its rendered or preview file, or its stream",
    );
  }
  const project = encodePathSegment(projectId, "Project ID");
  const resourcePath = appendAssetLocation("", location);
  const [resourcePathWithoutQuery = ""] = resourcePath.split("?", 1);
  const [, , ...selectorSegments] = resourcePathWithoutQuery.split("/");
  const selector = selectorSegments.join("/");
  // The grant lasts to the second, rounded up, as the CDN reads it.
  const expiresAt = Math.ceil((now + expiresIn * 1000) / 1000) * 1000;
  const scope =
    normalizedLens !== undefined
      ? { lens: normalizedLens }
      : resource === "original"
        ? "original"
        : location.transform !== undefined && selector && signedTransformSelector(selector) !== ""
          ? { transform: await assetGrantTransformHash(resource, selector) }
          : "all";
  const token = await signAssetGrant(
    {
      projectId: String(projectId),
      asset:
        assetId !== undefined ? { assetId: String(assetId) } : { externalId: String(externalId) },
      scope,
      expiresAt,
    },
    apiKey,
  );
  const url = `${cdnBaseUrl.replace(/\/+$/, "")}/assets/${project}/${token}${resourcePath}`;
  return {
    url: location.transform === undefined ? url : await signTransformedUrl(url, projectId, apiKey),
    expiresAt,
  };
};

/**
 * The asset URL of `url`, without its query: an asset URL (`…/assets/{projectId}/{asset}`) as it
 * is, and a resource URL beneath one, such as a URL signed for `original` or a rendered image's
 * lens URL, cut back to the asset URL its resources are paths beneath.
 */
export const assetUrlOf = (url: string): string => {
  const path = (url.split("?", 1)[0] ?? "").replace(/\/+$/, "");
  const parts = path.split("/");
  const assets = parts.lastIndexOf("assets");
  return assets >= 3 && parts.length > assets + 3 ? parts.slice(0, assets + 3).join("/") : path;
};

/** An asset URL without its query: the viewer claims it carried, if any, are returned apart. */
const splitAssetUrl = (url: string): { base: string; claims?: unknown } => {
  const query = url.split("?", 2)[1];
  const base = assetUrlOf(url);
  const raw = query ? new URLSearchParams(query).get("viewerClaims") : null;
  if (raw === null) return { base };
  try {
    return { base, claims: JSON.parse(raw) };
  } catch {
    throw invalidArgument("The asset URL's viewerClaims are not JSON");
  }
};

const isAssetInfo = (value: unknown): value is AssetInfo => {
  if (!value || typeof value !== "object") return false;
  const info = value as Record<string, unknown>;
  return (
    typeof info.id === "string" &&
    typeof info.projectId === "string" &&
    typeof info.type === "string" &&
    !!info.content &&
    typeof info.content === "object" &&
    (info.availability === "available" ||
      info.availability === "age-restricted" ||
      info.availability === "unavailable")
  );
};

/**
 * The display info of an asset URL (public or signed): `{url}/info`, an allowlist of the asset's
 * public fields and whether this viewer can see it now (`availability`). Viewer claims come from
 * `viewerClaims`, else from the URL. A refusal throws `CalmLensError` with the CDN's code, such as
 * `signed-url/expired` or `asset/not-found`.
 */
export const getAssetInfo = async (
  url: string,
  options: GetAssetInfoOptions = {},
): Promise<AssetInfo> => {
  if (typeof url !== "string" || !URL.canParse(url)) {
    throw invalidArgument("url must be an absolute asset URL");
  }
  const { base, claims } = splitAssetUrl(url);
  const infoUrl = `${base}/info${viewerClaimsQuery(options.viewerClaims ?? claims)}`;
  const fetcher = options.fetch ?? globalThis.fetch;
  let response: Response;
  try {
    response = await fetcher(infoUrl, {
      headers: { Accept: "application/json" },
      signal: options.signal,
    });
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    throw new CalmLensError(SDK_ERROR_CODES.TRANSPORT_ERROR, {
      message: "The asset's info could not be fetched",
      cause,
    });
  }
  const bytes = await readBody(response, 32 * 1024 * 1024);
  if (!response.ok) throw toHttpError(response, bytes);
  let data: unknown;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {}
  if (!isAssetInfo(data)) {
    throw new CalmLensError(SDK_ERROR_CODES.INVALID_RESPONSE, {
      message: "The CDN returned no asset info",
      status: response.status,
    });
  }
  return data;
};
