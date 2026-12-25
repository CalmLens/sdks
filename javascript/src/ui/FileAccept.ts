import {
  FILE_EXTENSION_MIME_TYPES,
  type FileAssetType,
  isFileAssetType,
  largestByFileType,
  matchesFileType,
} from "../contract/FileTypes.js";
import { getAssetTypeFromMimeType } from "../contract/UploadMimeTypes.js";
import type { UploadFile, UploadItem } from "./UploadController";

/**
 * A file type: an asset type (`image`), a MIME type (`image/png`, `image/*`) or a file extension
 * (`.pdf`).
 */
export type FileType = FileAssetType | `${string}/${string}` | `.${string}`;

/** The file's MIME type, from its extension when the browser gives none. */
const fileMimeType = (file: Pick<UploadFile, "name" | "type">) =>
  file.type || FILE_EXTENSION_MIME_TYPES[/\.[^.]+$/.exec(file.name.toLowerCase())?.[0] ?? ""] || "";

const listFileTypes = (accept = "") =>
  accept
    .split(",")
    .map((type) => type.trim().toLowerCase())
    .filter(Boolean);

/** Whether a file matches an `accept` list such as `image,video/mp4,.pdf`. */
export const isFileAccepted = (
  file: Pick<UploadFile, "name" | "type">,
  accept?: string,
): boolean => {
  const types = listFileTypes(accept);
  if (types.length === 0) return true;
  const mimeType = fileMimeType(file);
  return types.some(
    (type) =>
      type === "*" ||
      type === "*/*" ||
      (type.startsWith(".") && file.name.toLowerCase().endsWith(type)) ||
      (mimeType !== "" && matchesFileType(type, mimeType)),
  );
};

/** An `accept` list as `<input accept>` takes it, with each asset type as the types it covers. */
export const toInputAccept = (accept?: string): string | undefined =>
  accept &&
  listFileTypes(accept)
    .flatMap((type) => {
      if (!isFileAssetType(type)) return [type];
      if (type === "image" || type === "video" || type === "audio") return [`${type}/*`];
      const extensions = Object.entries(FILE_EXTENSION_MIME_TYPES).filter(
        ([, mimeType]) => getAssetTypeFromMimeType(mimeType) === type,
      );
      return [...(type === "plaintext-document" ? ["text/*"] : []), ...extensions.flat()];
    })
    .filter((type, index, all) => all.indexOf(type) === index)
    .join(",");

/** An upload widget's options for one file type. One left out uses the widget's own. */
export interface UploadTypeOptions {
  /** The largest file of this type to accept, in bytes. */
  maxFileSizeInBytes?: number;
}

/**
 * Options by file type, named as in the uploader's own `byType`. The closest type to a file
 * applies: `.pdf` before `multimedia-document`.
 */
export type UploadOptionsByType = { [Type in FileType]?: UploadTypeOptions };

/**
 * The largest size for a file: its type's own, else the one for every file. A file of no known
 * type is held to the largest of them, and the uploader checks it once it's sent.
 */
export const getMaxFileSize = (
  file: Pick<UploadFile, "name" | "type">,
  maxFileSize?: number,
  byType?: UploadOptionsByType,
): number | undefined => {
  const limits = Object.entries(byType ?? {}).map(
    ([type, options]) => [type.toLowerCase(), options?.maxFileSizeInBytes] as const,
  );
  const mimeType = fileMimeType(file);
  if (mimeType) return largestByFileType(limits, mimeType) ?? maxFileSize;
  return maxFileSize === undefined
    ? undefined
    : Math.max(maxFileSize, ...limits.map(([, limit]) => limit ?? 0));
};

/**
 * Whether a file is still waiting, uploading or being checked. Its row's remove button then
 * cancels it, keeping the row so it can be retried.
 */
export const isUploadItemBusy = (item: Pick<UploadItem, "stage">): boolean =>
  item.stage === "queued" || item.stage === "uploading" || item.stage === "checking";
