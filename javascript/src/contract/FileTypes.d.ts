/** The asset types a file can have, each usable as a file type. */
export declare const FILE_ASSET_TYPES: readonly ["image", "video", "audio", "plaintext-document", "multimedia-document"];
type FileAssetType = (typeof FILE_ASSET_TYPES)[number];
/** The MIME type of each file extension that can name a file type. */
export declare const FILE_EXTENSION_MIME_TYPES: Readonly<Record<string, string>>;
export declare const isFileAssetType: (value: string) => value is FileAssetType;
/** Whether `value`, lower-cased, names a file type. */
export declare const isFileType: (value: string) => boolean;
/** Whether a file of this MIME type is of the file type. */
export declare const matchesFileType: (type: string, mimeType: string) => boolean;
/**
 * The setting that applies to a file of this MIME type, among settings by file type: that of the
 * closest type with one, and the largest where two are as close.
 */
export declare const largestByFileType: (values: Iterable<readonly [type: string, value: number | null | undefined]>, mimeType: string) => number | undefined;
export type { FileAssetType };