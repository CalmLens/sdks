// Optional client-side image resizing before upload. Pure dimension math runs everywhere;
// canvas encoding runs only in browsers and skips animated GIFs and SVGs.

import { loadCropImage } from "./cropper/Panel";

/** The most pixels every browser can draw: iOS returns nothing over this. */
export const MAX_RESIZE_CANVAS_PIXELS = 16_777_216;

export interface ImageResizeOptions {
  /** Maximum output width in pixels. Never upscales smaller images. */
  maxWidth?: number;
  /** Maximum output height in pixels. Never upscales smaller images. */
  maxHeight?: number;
  /** Encoding quality from 0 to 1 for lossy formats (`image/jpeg`, `image/webp`). Defaults to `0.88`. */
  quality?: number;
  /** Output MIME type. Defaults to the source image's format. */
  format?: "image/jpeg" | "image/webp" | "image/png";
}

/** Whether a file can be resized in the browser (skips animated GIFs and vector SVGs). */
export const canResizeImage = (file: { type: string }): boolean =>
  /^image\/(?!gif|svg)/i.test(file.type);

/**
 * Computes resized output dimensions preserving aspect ratio, never upscaling (`scale <= 1`),
 * and clamping within `MAX_RESIZE_CANVAS_PIXELS`.
 */
export const computeResizedDimensions = (
  width: number,
  height: number,
  options: ImageResizeOptions,
): { width: number; height: number; resized: boolean } => {
  if (width <= 0 || height <= 0) {
    return { width: Math.max(0, width), height: Math.max(0, height), resized: false };
  }
  const maxW =
    options.maxWidth && options.maxWidth > 0 ? options.maxWidth : Number.POSITIVE_INFINITY;
  const maxH =
    options.maxHeight && options.maxHeight > 0 ? options.maxHeight : Number.POSITIVE_INFINITY;
  const scale = Math.min(
    1,
    maxW / width,
    maxH / height,
    Math.sqrt(MAX_RESIZE_CANVAS_PIXELS / (width * height)),
  );
  if (scale >= 1) return { width: Math.round(width), height: Math.round(height), resized: false };
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    resized: true,
  };
};

const extensionForMime = (mime: string): string => {
  if (mime === "image/jpeg") return ".jpg";
  if (mime === "image/webp") return ".webp";
  if (mime === "image/png") return ".png";
  return "";
};

const encodeWithCanvas = async (
  source: CanvasImageSource,
  targetWidth: number,
  targetHeight: number,
  mimeType: string,
  quality: number,
): Promise<Blob | null> => {
  if (typeof OffscreenCanvas === "function") {
    const canvas = new OffscreenCanvas(targetWidth, targetHeight);
    const context = canvas.getContext("2d");
    if (!context) return null;
    context.imageSmoothingQuality = "high";
    context.drawImage(source, 0, 0, targetWidth, targetHeight);
    return canvas.convertToBlob({ type: mimeType, quality });
  }
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext("2d");
  if (!context) return null;
  context.imageSmoothingQuality = "high";
  context.drawImage(source, 0, 0, targetWidth, targetHeight);
  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mimeType, quality));
};

/**
 * Resizes and/or re-encodes an image `File` in the browser according to `options`.
 * Returns the original file unchanged when no resizing or format conversion is needed,
 * when the browser cannot decode/encode it, or when re-encoding would enlarge an unresized file.
 */
export const resizeImageFile = async (
  file: File,
  options: ImageResizeOptions,
  signal?: AbortSignal,
): Promise<File> => {
  if (!canResizeImage(file) || signal?.aborted) return file;
  const targetType = options.format ?? file.type;
  const quality = options.quality ?? 0.88;
  const reformatting = Boolean(options.format && options.format !== file.type);

  let source: ImageBitmap | HTMLImageElement | null = null;
  let naturalWidth = 0;
  let naturalHeight = 0;
  let objectUrl: string | undefined;

  try {
    if (typeof createImageBitmap === "function") {
      try {
        const bitmap = await createImageBitmap(file);
        source = bitmap;
        naturalWidth = bitmap.width;
        naturalHeight = bitmap.height;
      } catch {
        // Fall through to HTMLImageElement loader below.
      }
    }
    if (!source && typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      objectUrl = URL.createObjectURL(file);
      const image = await loadCropImage(objectUrl);
      if (image) {
        source = image;
        naturalWidth = image.naturalWidth;
        naturalHeight = image.naturalHeight;
      }
    }
    if (!source || signal?.aborted) return file;

    const { width, height, resized } = computeResizedDimensions(
      naturalWidth,
      naturalHeight,
      options,
    );
    if (!resized && !reformatting) return file;

    const blob = await encodeWithCanvas(source, width, height, targetType, quality);
    if (!blob || signal?.aborted) return file;
    // Never return a larger file if the dimensions and format stayed the same.
    if (!resized && !reformatting && blob.size >= file.size) return file;
    if (resized && !reformatting && blob.size >= file.size && blob.type === file.type) {
      return file;
    }

    const ext = extensionForMime(blob.type);
    const name =
      blob.type === file.type || !ext ? file.name : `${file.name.replace(/\.[^.]*$/, "")}${ext}`;
    return new File([blob], name, { type: blob.type, lastModified: file.lastModified });
  } catch {
    return file;
  } finally {
    if (source && "close" in source && typeof source.close === "function") {
      source.close();
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
};
