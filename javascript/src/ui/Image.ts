// What `CalmLensImage` renders, in every binding: a responsive `<img>` built from the asset URL
// alone, with no `/info` request first, so it renders on the server and loads as early as a plain
// image. Framework-free and DOM-free.

import { appendAssetLocation, assetUrlOf, toUrlViewerClaims } from "../client/CalmLensCdn";
import type { CdnTransform, ViewerClaims } from "../client/CalmLensTypes";
import { serializeTransform, transformSelector } from "../client/CalmLensUtils";
import { placeholderHashToDataURL } from "../contract/PlaceholderHashDecode.js";
import { BUILT_IN_WIDTH_LENSES, DEFAULT_IMAGE_WIDTHS, hasExplicitSize } from "./Asset";

/** The options every binding's `CalmLensImage` reads. */
export interface ImageOptions {
  /** The asset URL: public (`cdn.getAssetUrl`) or signed (`cdn.signAssetUrl`). */
  src: string;
  /** The image's text alternative; `""` for a decorative image. */
  alt: string;
  /**
   * Widths to offer in `srcset`, so browsers fetch the smallest that fits `sizes`. Defaults to
   * the built-in lenses (`sm` through `2xl`, 640 to 1536 pixels), up to `width` when it's given.
   */
  widths?: number[];
  /**
   * The `sizes` attribute, such as `(min-width: 768px) 50vw, 100vw`. Defaults to `auto, 100vw`
   * for a lazy image, which browsers that support it read as the image's laid-out width.
   */
  sizes?: string;
  /** A named lens, such as `avatar`, applied to every width. */
  lens?: string;
  /** A transform applied after the lens to every width, such as `{ format: "auto" }`. */
  transform?: CdnTransform;
  /** The image's intrinsic width, which reserves its space while it loads. */
  width?: number;
  /** The image's intrinsic height, which reserves its space while it loads. */
  height?: number;
  /**
   * Loads the image at once rather than when it nears the viewport, for an image above the fold.
   * Defaults to `false`.
   */
  eager?: boolean;
  /** The image's fetch priority; `high` for the page's largest image. */
  fetchPriority?: "high" | "low" | "auto";
  /**
   * What shows while the image loads: `blur` (the default), the asset's blurred placeholder from
   * the CDN; a ThumbHash or a URL of your own; or `none`.
   */
  placeholder?: "blur" | "none" | (string & {});
  /** The viewer's region and age confirmation, added to every request. */
  viewerClaims?: ViewerClaims;
}

/** The `<img>` attributes `CalmLensImage` renders. */
export interface ImageView {
  src: string;
  srcSet?: string;
  sizes?: string;
  width?: number;
  height?: number;
  loading?: "lazy";
  decoding: "async";
  fetchPriority?: "high" | "low" | "auto";
  /** Shown behind the image until it loads, as the `--calmlens-placeholder` custom property. */
  placeholderUrl?: string;
}

/** The custom property each binding sets for the placeholder, which the stylesheet reads. */
export const IMAGE_PLACEHOLDER_PROPERTY = "--calmlens-placeholder";

const withWidth = (base: CdnTransform | undefined, width: number): CdnTransform => {
  if (base === undefined || typeof base !== "string") return { ...base, width };
  return [transformSelector(base), serializeTransform({ width })].filter(Boolean).join(",");
};

const placeholderOf = (
  placeholder: string,
  base: string,
  claims: ViewerClaims | undefined,
): string | undefined => {
  if (placeholder === "none") return undefined;
  if (placeholder === "blur") {
    // The placeholder is public whatever the asset's age rating; only its region matters.
    return appendAssetLocation(base, {
      resource: "placeholder",
      viewerClaims: claims?.region ? { region: claims.region } : undefined,
    });
  }
  if (/^(?:https?:|data:|blob:|\/)/.test(placeholder)) return placeholder;
  try {
    return placeholderHashToDataURL(placeholder);
  } catch {
    return undefined;
  }
};

/** The viewer claims an asset URL carries in its query, if any. */
const claimsOf = (src: string): ViewerClaims | undefined => {
  const raw = new URLSearchParams(src.split("?", 2)[1] ?? "").get("viewerClaims");
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as ViewerClaims;
  } catch {
    return undefined;
  }
};

/**
 * The responsive image for an asset URL: one URL per width through the CDN's transforms, the
 * largest as `src` for browsers without `srcset`, lazy loading and the placeholder.
 */
export const getImageView = (options: ImageOptions): ImageView => {
  const base = assetUrlOf(options.src);
  let claims: ViewerClaims | undefined;
  try {
    claims = toUrlViewerClaims(options.viewerClaims ?? claimsOf(options.src));
  } catch {}
  const build = (width?: number) => {
    const builtInLens =
      !options.lens && width !== undefined ? BUILT_IN_WIDTH_LENSES[width] : undefined;
    return appendAssetLocation(base, {
      lens: builtInLens ?? options.lens,
      transform: builtInLens
        ? options.transform
        : width === undefined
          ? options.transform
          : withWidth(options.transform, width),
      viewerClaims: claims,
    });
  };
  const maxWidth = options.width && options.width > 0 ? options.width : undefined;
  const suppressDefaultWidths =
    options.widths === undefined && (Boolean(options.lens) || hasExplicitSize(options.transform));
  let widths = suppressDefaultWidths
    ? []
    : [...new Set(options.widths ?? DEFAULT_IMAGE_WIDTHS)]
        .filter((width) => Number.isSafeInteger(width) && width > 0)
        .sort((a, b) => a - b);
  // The image at its own width, offered last: built without a width so it serves the full asset
  // without a signature.
  let ownWidth: number | undefined;
  if (!options.widths && !suppressDefaultWidths && maxWidth) {
    // Never ask for more pixels than the image has.
    widths = widths.filter((width) => width < maxWidth);
    ownWidth = maxWidth;
  }
  const srcSet = [
    ...widths.map((width) => `${build(width)} ${width}w`),
    ...(ownWidth ? [`${build()} ${ownWidth}w`] : []),
  ].join(", ");
  return {
    src: ownWidth || !widths.length ? build() : build(widths.at(-1)),
    srcSet: srcSet || undefined,
    sizes: srcSet ? (options.sizes ?? (options.eager ? "100vw" : "auto, 100vw")) : undefined,
    width: maxWidth,
    height: options.height && options.height > 0 ? options.height : undefined,
    loading: options.eager ? undefined : "lazy",
    decoding: "async",
    fetchPriority: options.fetchPriority,
    placeholderUrl: placeholderOf(options.placeholder ?? "blur", base, claims),
  };
};

/** The CSS value of `IMAGE_PLACEHOLDER_PROPERTY` for a placeholder URL. */
export const placeholderCssValue = (url: string): string => `url(${JSON.stringify(url)})`;
