declare const MAX_IMAGE_UPLOAD_BYTES: number;
declare const MAX_DIRECT_IMAGE_UPLOAD_BYTES: number;
declare const MAX_NON_IMAGE_UPLOAD_BYTES: number;
/** PDFs: read in ranges of pages past `LONG_DOCUMENT_MIN_BYTES`, below the 4 GiB PDFium reads by range. */
declare const MAX_PDF_UPLOAD_BYTES: number;
/**
 * Documents other than PDFs (Word, spreadsheets, presentations, OpenDocument and the formats
 * LibreOffice converts): read whole, as the document processor reads at most this much.
 */
declare const MAX_OTHER_DOCUMENT_UPLOAD_BYTES: number;
declare const MIN_MULTIPART_UPLOAD_PART_BYTES: number;
declare const normalizeUploadMimeType: (mimeType: string) => string;
declare const getRejectedUploadMimeTypeError: (mimeType: string) => string;
declare const DOMAIN = "calmlens.com";
export { MAX_OTHER_DOCUMENT_UPLOAD_BYTES as a, getRejectedUploadMimeTypeError as c, MAX_NON_IMAGE_UPLOAD_BYTES as i, normalizeUploadMimeType as l, MAX_DIRECT_IMAGE_UPLOAD_BYTES as n, MAX_PDF_UPLOAD_BYTES as o, MAX_IMAGE_UPLOAD_BYTES as r, MIN_MULTIPART_UPLOAD_PART_BYTES as s, DOMAIN as t };