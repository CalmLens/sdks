import type { ImageTransformOptions } from "../../client/CalmLensTypes";
import type { CropOptions } from "../UploadController";

/** An area of an image, in its own pixels. */
export interface CropArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type Size = Pick<CropArea, "width" | "height">;
export type Shape = NonNullable<CropOptions["shapes"]>[number];
export type Handle = "nw" | "ne" | "sw" | "se" | "n" | "e" | "s" | "w";
export type Point = { x: number; y: number };

export const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

/** The smallest a selection can be on each side, so it can always be picked up again. */
const minimumSide = (image: Size) => Math.max(1, Math.min(image.width, image.height) / 20);

/** The largest area of a ratio in the middle of the image: all of it, without a ratio. */
export const largestCropArea = (image: Size, aspectRatio?: number): CropArea => {
  if (!aspectRatio) return { x: 0, y: 0, width: image.width, height: image.height };
  const width = Math.min(image.width, image.height * aspectRatio);
  const height = width / aspectRatio;
  return { x: (image.width - width) / 2, y: (image.height - height) / 2, width, height };
};

export const moveCropArea = (area: CropArea, image: Size, dx: number, dy: number): CropArea => ({
  ...area,
  x: clamp(area.x + dx, 0, image.width - area.width),
  y: clamp(area.y + dy, 0, image.height - area.height),
});

/** How an image is turned: by quarter turns clockwise, then mirrored left to right. */
export interface CropTurn {
  quarters: number;
  mirrored: boolean;
}

/** The same area of the image once it's turned a quarter clockwise. */
export const turnCropArea = (area: CropArea, image: Size): CropArea => ({
  x: image.height - area.y - area.height,
  y: area.x,
  width: area.height,
  height: area.width,
});

export const mirrorCropArea = (area: CropArea, image: Size): CropArea => ({
  ...area,
  x: image.width - area.x - area.width,
});

/** A quarter turn clockwise of what is seen, which is the other way round in a mirror. */
export const turnClockwise = ({ quarters, mirrored }: CropTurn): CropTurn => ({
  quarters: (quarters + (mirrored ? 3 : 1)) % 4,
  mirrored,
});

/**
 * Drags a corner to a point, keeping the opposite corner still and the ratio, if there is one. An
 * edge, which has no ratio to keep, only moves itself.
 */
export const resizeCropArea = (
  area: CropArea,
  image: Size,
  handle: Handle,
  point: Point,
  aspectRatio?: number,
): CropArea => {
  const west = handle.endsWith("w");
  const north = handle.startsWith("n");
  const isAcross = west || handle.endsWith("e");
  const isDown = north || handle.startsWith("s");
  const anchorX = west ? area.x + area.width : area.x;
  const anchorY = north ? area.y + area.height : area.y;
  const roomX = west ? anchorX : image.width - anchorX;
  const roomY = north ? anchorY : image.height - anchorY;
  const minimum = minimumSide(image);
  let width = isAcross
    ? clamp(west ? anchorX - point.x : point.x - anchorX, Math.min(minimum, roomX), roomX)
    : area.width;
  let height = isDown
    ? clamp(north ? anchorY - point.y : point.y - anchorY, Math.min(minimum, roomY), roomY)
    : area.height;
  if (aspectRatio) {
    width = Math.min(Math.max(width, height * aspectRatio), roomX, roomY * aspectRatio);
    height = width / aspectRatio;
  }
  return {
    x: west ? anchorX - width : anchorX,
    y: north ? anchorY - height : anchorY,
    width,
    height,
  };
};

/** The part of an image to keep, in the image's own pixels, and how to turn it. */
export interface ImageCrop extends CropArea {
  /** How far to turn it clockwise, after any flip. */
  rotate?: 0 | 90 | 180 | 270;
  /** `h` mirrors it left to right. */
  flip?: "h";
  /** Defaults to `rectangle`. */
  shape?: Shape;
}

/** The CDN turns an image after flipping it, and the cropper mirrors what is already turned. */
const oppositeTurn = (quarters: number) => (4 - quarters) % 4;

const turnTimes = (area: CropArea, size: Size, times: number) => {
  let turned = area;
  let from = size;
  for (let turn = 0; turn < times; turn += 1) {
    turned = turnCropArea(turned, from);
    from = { width: from.height, height: from.width };
  }
  return { area: turned, size: from };
};

/** An area of the turned image as one of the image itself, in whole pixels. */
export const toImageCrop = (
  area: CropArea,
  image: Size,
  { quarters, mirrored }: CropTurn,
  shape: Shape,
): ImageCrop => {
  const turned = quarters % 2 ? { width: image.height, height: image.width } : image;
  const upright = turnTimes(
    mirrored ? mirrorCropArea(area, turned) : area,
    turned,
    oppositeTurn(quarters),
  ).area;
  const x = Math.round(upright.x);
  const y = Math.round(upright.y);
  const width = Math.max(1, Math.round(upright.x + upright.width) - x);
  return {
    x,
    y,
    width,
    height: shape === "circle" ? width : Math.max(1, Math.round(upright.y + upright.height) - y),
    rotate: ((mirrored ? oppositeTurn(quarters) : quarters) * 90) as ImageCrop["rotate"],
    ...(mirrored ? { flip: "h" as const } : {}),
    shape,
  };
};

/** The other way: what to select, and how the image is turned, for a crop. */
export const fromImageCrop = (crop: ImageCrop, image: Size) => {
  const quarters = (crop.rotate ?? 0) / 90;
  const mirrored = crop.flip === "h";
  const turn: CropTurn = { quarters: mirrored ? oppositeTurn(quarters) : quarters, mirrored };
  const width = clamp(crop.width, 1, image.width);
  const height = clamp(crop.height, 1, image.height);
  const upright = {
    x: clamp(crop.x, 0, image.width - width),
    y: clamp(crop.y, 0, image.height - height),
    width,
    height,
  };
  const { area, size } = turnTimes(upright, image, turn.quarters);
  return { area: mirrored ? mirrorCropArea(area, size) : area, size, turn };
};

/**
 * A crop as a CDN transform, to deliver the image cropped without uploading it again. Add a `width`
 * or a `format` as you would to any other. A circle's corners are transparent, in formats that can be.
 */
export const cropTransform = ({
  x,
  y,
  width,
  height,
  rotate,
  flip,
  shape,
}: ImageCrop): ImageTransformOptions => ({
  trim: { left: x, top: y, width, height },
  ...(rotate ? { rotate } : {}),
  ...(flip ? { flip } : {}),
  ...(shape === "circle" ? { radius: "max" as const } : {}),
});
