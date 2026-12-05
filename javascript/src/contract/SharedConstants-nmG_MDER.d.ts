declare const MAX_IMAGE_UPLOAD_BYTES: number;
declare const MIN_MULTIPART_UPLOAD_PART_BYTES: number;
declare const normalizeUploadMimeType: (mimeType: string) => string;
declare const getRejectedUploadMimeTypeError: (mimeType: string) => string;
declare const DOMAIN = "calmlens.com";
export { normalizeUploadMimeType as a, getRejectedUploadMimeTypeError as i, MAX_IMAGE_UPLOAD_BYTES as n, MIN_MULTIPART_UPLOAD_PART_BYTES as r, DOMAIN as t };