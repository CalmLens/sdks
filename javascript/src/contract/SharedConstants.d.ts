export declare const MAX_IMAGE_UPLOAD_BYTES: number;
export declare const MAX_DIRECT_IMAGE_UPLOAD_BYTES: number;
export declare const MAX_NON_IMAGE_UPLOAD_BYTES: number;
/** PDFs: read in ranges of pages past `LONG_DOCUMENT_MIN_BYTES`, below the 4 GiB PDFium reads by range. */
export declare const MAX_PDF_UPLOAD_BYTES: number;
/**
 * Documents other than PDFs (Word, spreadsheets, presentations, OpenDocument and the formats
 * LibreOffice converts): read whole, as the document processor reads at most this much.
 */
export declare const MAX_OTHER_DOCUMENT_UPLOAD_BYTES: number;
export declare const MIN_MULTIPART_UPLOAD_PART_BYTES: number;
export declare const normalizeUploadMimeType: (mimeType: string) => string;
export declare const getRejectedUploadMimeTypeError: (mimeType: string) => string;
export declare const DOMAIN = "calmlens.com";