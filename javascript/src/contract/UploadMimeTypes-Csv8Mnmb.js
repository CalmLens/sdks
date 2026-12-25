import { a as REJECTED_UPLOAD_MIME_TYPES, c as normalizeUploadMimeType } from "./SharedConstants-CC_zgK5X.js";
// packages/shared/src/DocumentMimeTypes.ts
/** Spreadsheets: their sheets' text and embedded images are moderated, without page renders. */
const SPREADSHEET_MIME_TYPES = [
	"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	"application/vnd.ms-excel.sheet.macroenabled.12",
	"application/vnd.ms-excel",
	"application/vnd.oasis.opendocument.spreadsheet"
];
/** Presentations: their slides' text and a render of each slide are moderated. */
const PRESENTATION_MIME_TYPES = [
	"application/vnd.openxmlformats-officedocument.presentationml.presentation",
	"application/vnd.ms-powerpoint.presentation.macroenabled.12",
	"application/vnd.ms-powerpoint",
	"application/vnd.oasis.opendocument.presentation"
];
/**
* MIME types that are considered multimedia documents
* (documents that contain both text and embedded images/media)
*/
const MULTIMEDIA_DOCUMENT_MIME_TYPES = [
	"application/pdf",
	"application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	"application/vnd.ms-word.document.macroenabled.12",
	"application/msword",
	"application/rtf",
	"application/vnd.oasis.opendocument.text",
	...SPREADSHEET_MIME_TYPES,
	...PRESENTATION_MIME_TYPES
];
// packages/shared/src/UploadMimeTypes.ts
/** `application/` types moderated as plain text. */
const PLAINTEXT_APPLICATION_MIME_TYPES = [
	"application/javascript",
	"application/json",
	"application/x-javascript",
	"application/x-yaml",
	"application/xml",
	"application/yaml"
];
const PLAINTEXT_APPLICATION_MIME_TYPE_SET = new Set(PLAINTEXT_APPLICATION_MIME_TYPES);
const isPlainTextMimeType = (mimeType) => {
	const normalizedMimeType = mimeType.toLowerCase().split(";", 1)[0]?.trim();
	if (!normalizedMimeType) return false;
	return normalizedMimeType.startsWith("text/") || normalizedMimeType.endsWith("+json") || normalizedMimeType.endsWith("+xml") || PLAINTEXT_APPLICATION_MIME_TYPE_SET.has(normalizedMimeType);
};
const getAssetTypeFromMimeType = (mimeType) => {
	mimeType = normalizeUploadMimeType(mimeType);
	if (mimeType.startsWith("text/html")) return "website";
	if (mimeType.startsWith("image/")) return "image";
	if (mimeType.startsWith("video/")) return "video";
	if (mimeType.startsWith("audio/")) return "audio";
	if (MULTIMEDIA_DOCUMENT_MIME_TYPES.includes(mimeType)) return "multimedia-document";
	if (isPlainTextMimeType(mimeType)) return "plaintext-document";
	return "file";
};
[...REJECTED_UPLOAD_MIME_TYPES], [...MULTIMEDIA_DOCUMENT_MIME_TYPES, ...PLAINTEXT_APPLICATION_MIME_TYPES];
export { getAssetTypeFromMimeType as t };
