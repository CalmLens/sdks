import { placeholderHashToDataURL } from "../contract/PlaceholderHashDecode.js";

const decodedPlaceholders = /* @__PURE__ */ new Map<string, string | undefined>();

export interface StandIn {
  url: string;
  width: number;
  /** Kept so the browser keeps it decoded. */
  decoded?: HTMLImageElement;
}

/** What this page knows of an image it uploaded, before CalmLens can serve anything of it. */
export interface UploadedImage {
  /** Its ThumbHash. */
  hash: string;
  /** The file itself, unless it's too large to be worth showing. */
  file?: Blob;
  /** The file's width in pixels. */
  width: number;
  /**
   * Object URLs of the file by the transform applied to it, already decoded, so an image shows one
   * without a gap. `undefined` while one is made, or if it can't be.
   */
  standIns?: Map<string, StandIn | undefined>;
}

/** By asset ID. A file here is only a reference: the browser reads it when an image shows it. */
const uploadedImages = /* @__PURE__ */ new Map<string, UploadedImage>();
const uploadedListeners = /* @__PURE__ */ new Set<() => void>();
const MAX_UPLOADED_IMAGES = 200;

/** An image that already shows the file keeps its picture. */
const forget = (assetId: string) => {
  const uploaded = uploadedImages.get(assetId);
  for (const standIn of uploaded?.standIns?.values() ?? [])
    if (standIn) URL.revokeObjectURL(standIn.url);
  // One still being made has nowhere to go
  if (uploaded) uploaded.standIns = undefined;
  uploadedImages.delete(assetId);
};

export const keepUploadedImage = (assetId: string, uploaded: UploadedImage): void => {
  forget(assetId);
  uploadedImages.set(assetId, uploaded);
  if (uploadedImages.size > MAX_UPLOADED_IMAGES) forget(uploadedImages.keys().next().value!);
  notifyUploaded();
};

export const notifyUploaded = (): void => {
  for (const listener of [...uploadedListeners]) listener();
};

/** A signed URL, or one by external ID, doesn't say which asset it is of. */
const assetIdOf = (assetUrl: string) => assetUrl.slice(assetUrl.lastIndexOf("/") + 1);

/** What this page has of the asset at this URL (without a resource), if it was uploaded from here. */
export const uploadedImageOf = (assetUrl: string): UploadedImage | undefined =>
  uploadedImages.get(assetIdOf(assetUrl));

/** Lets go of the file once CalmLens refuses the image. The blur stays. */
export const releaseUploadedFile = (assetUrl: string): void => {
  const uploaded = uploadedImageOf(assetUrl);
  if (!uploaded?.file) return;
  const assetId = assetIdOf(assetUrl);
  forget(assetId);
  uploadedImages.set(assetId, { hash: uploaded.hash, width: uploaded.width });
};

/** Calls back when another uploaded image is known; returns how to stop. */
export const onUploadedImage = (listener: () => void): (() => void) => {
  uploadedListeners.add(listener);
  return () => uploadedListeners.delete(listener);
};

/** Renders a ThumbHash as a PNG data URL, once per hash; `undefined` for an invalid hash. */
export const decodePlaceholderHash = (hash: string | null | undefined): string | undefined => {
  if (!hash) return undefined;
  if (!decodedPlaceholders.has(hash)) {
    let decoded: string | undefined;
    try {
      decoded = placeholderHashToDataURL(hash);
    } catch {}
    if (decodedPlaceholders.size > 500) decodedPlaceholders.clear();
    decodedPlaceholders.set(hash, decoded);
  }
  return decodedPlaceholders.get(hash);
};
