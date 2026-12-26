// The transforms a browser can make of a file itself, so an image uploaded from this page shows as it
// will be before CalmLens has made it: sizes, crops, turns and flips, laid out exactly as CalmLens
// does (packages/image-processor/rust/src/transform.rs). Anything else shows its blur meanwhile.

import type { CdnTransform } from "../client/CalmLensTypes";
import { BUILT_IN_WIDTH_LENSES } from "./BuiltInWidthLenses";

interface GravityPoint {
  mode?: string;
  x?: number;
  y?: number;
}

/** Options that are all known to be ones a browser can apply. */
export interface LocalTransform {
  width?: number;
  height?: number;
  aspectRatio?: string | number;
  dpr?: number;
  fit?: string;
  gravity?: string | GravityPoint;
  rotate?: number;
  flip?: string;
  format?: string;
}

const FITS = ["scale-down", "contain", "squeeze", "cover", "crop", "aspect-crop", "scale-up"];
const CROPS = ["cover", "crop", "aspect-crop"];
const SIDES = ["left", "right", "top", "bottom", "center"];
/** They change the bytes, not what is seen. */
const UNSEEN = ["quality", "compression", "anim", "zoom"];
/** The most pixels drawn. A larger image only takes longer to show. */
const MAX_DRAWN_PIXELS = 4_000_000;

const isSize = (value: unknown) => typeof value === "number" && value >= 1;

const isKnown = (options: Record<string, unknown>, key: string): boolean => {
  const value = options[key];
  switch (key) {
    case "width":
    case "height":
    case "dpr":
      return isSize(value);
    case "aspectRatio":
      return ratioOf(String(value)) !== undefined;
    case "fit":
      return FITS.includes(value as string);
    case "gravity":
      if (typeof value === "string") return SIDES.includes(value);
      return typeof value === "object" && value !== null && !("zoom" in value);
    case "rotate":
      return typeof value === "number" && value % 90 === 0;
    case "flip":
      return ["h", "v", "hv"].includes(value as string);
    case "format":
      return ["auto", "jpg", "png", "webp", "avif"].includes(value as string);
    default:
      return UNSEEN.includes(key);
  }
};

/** Reads `fit=cover,width=640`. One with nested options has some that a browser can't apply. */
const parse = (transform: string): Record<string, unknown> =>
  Object.fromEntries(
    transform.split(",").map((option) => {
      const [key, value] = option.split("=", 2);
      if (value === undefined) return [key, true];
      return [key, /^-?\d+(?:\.\d+)?$/.test(value) ? Number(value) : decodeURIComponent(value)];
    }),
  );

/** What to apply to the file, or `undefined` if it takes CalmLens. */
export const localTransformOf = (
  lens: string | undefined,
  transform: CdnTransform | undefined,
): LocalTransform | undefined => {
  try {
    const options = {
      ...(typeof transform === "string" ? parse(transform) : transform),
    } as Record<string, unknown>;
    for (const key of Object.keys(options)) {
      if (options[key] === undefined) delete options[key];
      else if (!isKnown(options, key)) return undefined;
    }
    if (lens) {
      const width = Object.keys(BUILT_IN_WIDTH_LENSES).find(
        (width) => BUILT_IN_WIDTH_LENSES[Number(width)] === lens,
      );
      // What other lenses do is only known to the project
      if (!width || Object.keys(options).length) return undefined;
      return { width: Number(width), fit: "scale-down" };
    }
    const { width, height, dpr, aspectRatio, fit, gravity, rotate, flip, format } =
      options as LocalTransform;
    // Only what changes the picture, so one that nothing changes is the file itself
    const seen: LocalTransform = {
      ...((width || height || aspectRatio) && { width, height, dpr, aspectRatio, fit, gravity }),
      ...(rotate && rotate % 360 && { rotate }),
      ...(flip && { flip }),
      ...(format === "jpg" && { format }),
    };
    return JSON.parse(JSON.stringify(seen)) as LocalTransform;
  } catch {
    return undefined;
  }
};

const ratioOf = (text: string): number | undefined => {
  const match = /^(\d+(?:\.\d+)?)(?::(\d+(?:\.\d+)?))?$/.exec(text);
  const ratio = match ? Number(match[1]) / Number(match[2] ?? 1) : 0;
  return ratio >= 0.01 && ratio <= 100 ? ratio : undefined;
};

interface Size {
  width: number;
  height: number;
}

const fitted = (size: Size, box: Size, enlarge: boolean, cover = false): Size => {
  const x = box.width / size.width;
  const y = box.height / size.height;
  const fit = cover ? Math.max(x, y) : Math.min(x, y);
  const scale = enlarge ? fit : Math.min(1, fit);
  return {
    width: Math.max(1, Math.round(size.width * scale)),
    height: Math.max(1, Math.round(size.height * scale)),
  };
};

/**
 * The size an image already turned is drawn at, and the part of that which is kept: what CalmLens
 * makes of an image this size.
 */
export const layOutTransform = (
  source: Size,
  options: LocalTransform,
): { drawn: Size; kept: Size & { x: number; y: number } } => {
  const { dpr = 1, gravity } = options;
  let { width, height, fit } = options;
  const ratio =
    options.aspectRatio === undefined ? undefined : ratioOf(String(options.aspectRatio));
  if (ratio && !(width && height)) {
    if (width) height = Math.max(1, Math.round(width / ratio));
    else if (height) width = Math.max(1, Math.round(height * ratio));
    else {
      // The largest crop of that shape
      ({ width, height } = fitted({ width: ratio * 10_000, height: 10_000 }, source, true));
      width /= dpr;
      height /= dpr;
      fit = "aspect-crop";
    }
    fit ??= "aspect-crop";
  }
  if (!width && !height) return { drawn: source, kept: { ...source, x: 0, y: 0 } };
  const scaled = (side: number) => Math.max(1, Math.round(side * dpr));
  let box: Size = {
    width: width ? scaled(width) : 0,
    height: height ? scaled(height) : 0,
  };
  if (!width) box.width = Math.ceil((source.width * box.height) / source.height);
  if (!height) box.height = Math.ceil((source.height * box.width) / source.width);
  fit ??= "scale-down";
  if (fit === "aspect-crop") box = fitted(box, source, false);
  const cover = CROPS.includes(fit);
  let drawn: Size;
  if (fit === "squeeze") drawn = box;
  else if (fit === "scale-up" && (box.width <= source.width || box.height <= source.height))
    drawn = source;
  else drawn = fitted(source, box, !["scale-down", "crop", "aspect-crop"].includes(fit), cover);
  if (!cover) return { drawn, kept: { ...drawn, x: 0, y: 0 } };

  const kept = {
    width: Math.min(box.width, drawn.width),
    height: Math.min(box.height, drawn.height),
  };
  const offset = (axis: "x" | "y", start: string, end: string) => {
    const side = axis === "x" ? "width" : "height";
    const spare = drawn[side] - kept[side];
    if (typeof gravity !== "object")
      return Math.round(spare * (gravity === start ? 0 : gravity === end ? 1 : 0.5));
    const point = gravity[axis] ?? 0.5;
    const at = gravity.mode === "box-center" ? drawn[side] * point - kept[side] / 2 : spare * point;
    return Math.round(Math.min(Math.max(at, 0), spare));
  };
  return {
    drawn,
    kept: { ...kept, x: offset("x", "left", "right"), y: offset("y", "top", "bottom") },
  };
};

/** `undefined` for a file this browser can't draw, or would draw differently. */
export const transformLocally = async (
  file: Blob,
  options: LocalTransform,
): Promise<{ blob: Blob; width: number } | undefined> => {
  const isJpeg = file.type === "image/jpeg";
  // An animation would stop, and transparency would turn white
  if (file.type === "image/gif" || (options.format === "jpg" && !isJpeg)) return undefined;
  try {
    const image = await createImageBitmap(file);
    try {
      const turn = (((options.rotate ?? 0) % 360) + 360) % 360;
      const isSideways = turn % 180 !== 0;
      const { drawn, kept } = layOutTransform(
        isSideways
          ? { width: image.height, height: image.width }
          : { width: image.width, height: image.height },
        options,
      );
      const scale = Math.min(1, Math.sqrt(MAX_DRAWN_PIXELS / (kept.width * kept.height)));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(kept.width * scale));
      canvas.height = Math.max(1, Math.round(kept.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return undefined;
      context.imageSmoothingQuality = "high";
      context.scale(canvas.width / kept.width, canvas.height / kept.height);
      context.translate(drawn.width / 2 - kept.x, drawn.height / 2 - kept.y);
      // Flipped as it is, then turned
      context.rotate((turn * Math.PI) / 180);
      const flip = options.flip ?? "";
      context.scale(flip.includes("h") ? -1 : 1, flip.includes("v") ? -1 : 1);
      const [width, height] = isSideways
        ? [drawn.height, drawn.width]
        : [drawn.width, drawn.height];
      context.drawImage(image, -width / 2, -height / 2, width, height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, isJpeg ? "image/jpeg" : "image/webp", 0.92),
      );
      return blob ? { blob, width: canvas.width } : undefined;
    } finally {
      image.close();
    }
  } catch {
    return undefined;
  }
};
