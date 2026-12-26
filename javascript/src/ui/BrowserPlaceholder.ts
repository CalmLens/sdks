// What the uploader leaves for `CalmLensImage` when it sends an image: the file, and its blur for
// where the file can't be shown. CalmLens serves nothing of an image until it has read it. The blur
// is a ThumbHash (https://evanw.github.io/thumbhash/), as CalmLens's own is, so nothing changes when
// that one takes over.

import { keepUploadedImage, type UploadedImage } from "./PlaceholderHash";
import { standInFor } from "./StandIn";
import type { UploadFile } from "./UploadController";

/** The longest side a ThumbHash is made from: more pixels only make it slower. */
const MAX_SIDE = 100;
/** A larger image takes too much memory to show at its full size; its blur shows instead. */
const MAX_SHOWN_BYTES = 10_000_000;
const MAX_SHOWN_PIXELS = 16_777_216;

/** Encodes an image of up to 100 by 100 pixels, as unpremultiplied RGBA, as a base64 ThumbHash. */
export const encodePlaceholderHash = (
  width: number,
  height: number,
  rgba: ArrayLike<number>,
): string => {
  const { PI, round, max, cos, abs } = Math;
  const pixels = width * height;

  let red = 0;
  let green = 0;
  let blue = 0;
  let opacity = 0;
  for (let i = 0; i < pixels; i++) {
    const alpha = rgba[i * 4 + 3]! / 255;
    red += (alpha / 255) * rgba[i * 4]!;
    green += (alpha / 255) * rgba[i * 4 + 1]!;
    blue += (alpha / 255) * rgba[i * 4 + 2]!;
    opacity += alpha;
  }
  if (opacity) {
    red /= opacity;
    green /= opacity;
    blue /= opacity;
  }

  // From RGBA to luminance, yellow-blue, red-green and alpha, over the average colour
  const hasAlpha = opacity < pixels;
  const luminance: number[] = [];
  const yellowBlue: number[] = [];
  const redGreen: number[] = [];
  const alphas: number[] = [];
  for (let i = 0; i < pixels; i++) {
    const alpha = rgba[i * 4 + 3]! / 255;
    const r = red * (1 - alpha) + (alpha / 255) * rgba[i * 4]!;
    const g = green * (1 - alpha) + (alpha / 255) * rgba[i * 4 + 1]!;
    const b = blue * (1 - alpha) + (alpha / 255) * rgba[i * 4 + 2]!;
    luminance[i] = (r + g + b) / 3;
    yellowBlue[i] = (r + g) / 2 - b;
    redGreen[i] = r - g;
    alphas[i] = alpha;
  }

  /** A channel's cosine transform: its constant term, and the others scaled to 0 to 1. */
  const encodeChannel = (channel: number[], nx: number, ny: number) => {
    let constant = 0;
    let scale = 0;
    const varying: number[] = [];
    const fx: number[] = [];
    for (let cy = 0; cy < ny; cy++) {
      for (let cx = 0; cx * ny < nx * (ny - cy); cx++) {
        let f = 0;
        for (let x = 0; x < width; x++) fx[x] = cos((PI / width) * cx * (x + 0.5));
        for (let y = 0; y < height; y++) {
          const fy = cos((PI / height) * cy * (y + 0.5));
          for (let x = 0; x < width; x++) f += channel[x + y * width]! * fx[x]! * fy;
        }
        f /= pixels;
        if (cx || cy) {
          varying.push(f);
          scale = max(scale, abs(f));
        } else constant = f;
      }
    }
    return { constant, scale, varying: varying.map((f) => (scale ? 0.5 + (0.5 / scale) * f : f)) };
  };
  const detail = hasAlpha ? 5 : 7;
  const longest = max(width, height);
  const lx = max(1, round((detail * width) / longest));
  const ly = max(1, round((detail * height) / longest));
  const l = encodeChannel(luminance, max(3, lx), max(3, ly));
  const p = encodeChannel(yellowBlue, 3, 3);
  const q = encodeChannel(redGreen, 3, 3);
  const a = hasAlpha ? encodeChannel(alphas, 5, 5) : undefined;

  const isLandscape = width > height;
  const header24 =
    round(63 * l.constant) |
    (round(31.5 + 31.5 * p.constant) << 6) |
    (round(31.5 + 31.5 * q.constant) << 12) |
    (round(31 * l.scale) << 18) |
    (Number(hasAlpha) << 23);
  const header16 =
    (isLandscape ? ly : lx) |
    (round(63 * p.scale) << 3) |
    (round(63 * q.scale) << 9) |
    (Number(isLandscape) << 15);
  const bytes = [
    header24 & 255,
    (header24 >> 8) & 255,
    header24 >> 16,
    header16 & 255,
    header16 >> 8,
  ];
  if (a) bytes.push(round(15 * a.constant) | (round(15 * a.scale) << 4));
  const nibbles = [l, p, q, ...(a ? [a] : [])].flatMap(({ varying }) =>
    varying.map((f) => round(15 * f)),
  );
  for (let i = 0; i < nibbles.length; i += 2)
    bytes.push(nibbles[i]! | ((nibbles[i + 1] ?? 0) << 4));
  return btoa(String.fromCharCode(...bytes));
};

/** `undefined` for an image this browser can't read. */
const readImage = async (file: Blob): Promise<UploadedImage | undefined> => {
  try {
    // Decoded off the main thread
    const image = await createImageBitmap(file);
    try {
      const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(image.width * scale));
      canvas.height = Math.max(1, Math.round(image.height * scale));
      const { width, height } = canvas;
      const context = canvas.getContext("2d", { willReadFrequently: true });
      if (!context) return undefined;
      context.drawImage(image, 0, 0, width, height);
      const { data } = context.getImageData(0, 0, width, height);
      const canShow =
        file.size <= MAX_SHOWN_BYTES && image.width * image.height <= MAX_SHOWN_PIXELS;
      return {
        hash: encodePlaceholderHash(width, height, data),
        file: canShow ? file : undefined,
        width: image.width,
      };
    } finally {
      image.close();
    }
  } catch {
    return undefined;
  }
};

/** Reads a file while it is sent; call the result with the asset it became. */
export const readUploadedImage = (file: UploadFile): ((assetId: string) => void) | undefined => {
  if (!(file instanceof Blob) || !file.type.startsWith("image/")) return undefined;
  const reading = readImage(file);
  return (assetId) =>
    void reading.then((uploaded) => {
      if (!uploaded) return;
      // What most images show
      standInFor(uploaded, {});
      keepUploadedImage(assetId, uploaded);
    });
};
