import { t as getAssetTypeFromMimeType } from "./UploadMimeTypes-Csv8Mnmb.js";
// packages/shared/src/FileTypes.ts
/** The asset types a file can have, each usable as a file type. */
const FILE_ASSET_TYPES = [
	"image",
	"video",
	"audio",
	"plaintext-document",
	"multimedia-document"
];
/** The MIME type of each file extension that can name a file type. */
const FILE_EXTENSION_MIME_TYPES = {
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".png": "image/png",
	".gif": "image/gif",
	".webp": "image/webp",
	".avif": "image/avif",
	".heic": "image/heic",
	".heif": "image/heif",
	".svg": "image/svg+xml",
	".bmp": "image/bmp",
	".tif": "image/tiff",
	".tiff": "image/tiff",
	".mp4": "video/mp4",
	".mov": "video/quicktime",
	".webm": "video/webm",
	".mkv": "video/x-matroska",
	".avi": "video/x-msvideo",
	".ogv": "video/ogg",
	".mp3": "audio/mpeg",
	".m4a": "audio/mp4",
	".wav": "audio/wav",
	".ogg": "audio/ogg",
	".flac": "audio/flac",
	".aac": "audio/aac",
	".txt": "text/plain",
	".md": "text/markdown",
	".csv": "text/csv",
	".json": "application/json",
	".xml": "application/xml",
	".yaml": "application/yaml",
	".yml": "application/yaml",
	".html": "text/html",
	".pdf": "application/pdf",
	".rtf": "application/rtf",
	".doc": "application/msword",
	".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	".docm": "application/vnd.ms-word.document.macroenabled.12",
	".odt": "application/vnd.oasis.opendocument.text",
	".xls": "application/vnd.ms-excel",
	".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	".xlsm": "application/vnd.ms-excel.sheet.macroenabled.12",
	".ods": "application/vnd.oasis.opendocument.spreadsheet",
	".ppt": "application/vnd.ms-powerpoint",
	".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	".pptm": "application/vnd.ms-powerpoint.presentation.macroenabled.12",
	".odp": "application/vnd.oasis.opendocument.presentation"
};
/** Other names browsers and systems give a type, with the name above they mean. */
const MIME_TYPE_ALIASES = {
	"image/jpg": "image/jpeg",
	"image/pjpeg": "image/jpeg",
	"image/x-ms-bmp": "image/bmp",
	"video/avi": "video/x-msvideo",
	"video/msvideo": "video/x-msvideo",
	"audio/mp3": "audio/mpeg",
	"audio/m4a": "audio/mp4",
	"audio/x-m4a": "audio/mp4",
	"audio/x-wav": "audio/wav",
	"audio/wave": "audio/wav",
	"audio/vnd.wave": "audio/wav",
	"audio/x-flac": "audio/flac",
	"audio/x-aac": "audio/aac",
	"text/xml": "application/xml",
	"text/yaml": "application/yaml",
	"text/x-yaml": "application/yaml",
	"application/x-yaml": "application/yaml"
};
const MIME_TYPE = "[a-z0-9][a-z0-9!#$&^_.+-]*\\/(\\*|[a-z0-9][a-z0-9!#$&^_.+-]*)";
const EXTENSIONS = Object.keys(FILE_EXTENSION_MIME_TYPES).map((extension) => extension.slice(1));
/** A file type, lower-cased: a pattern, so the API's schema can state it. */
const FILE_TYPE_PATTERN = new RegExp(`^(?:${FILE_ASSET_TYPES.join("|")}|\\.(${EXTENSIONS.join("|")})|${MIME_TYPE})$`);
/** A MIME type lower-cased, without parameters, by its usual name. */
const canonicalMimeType = (mimeType) => {
	const type = mimeType.split(";")[0].trim().toLowerCase();
	return MIME_TYPE_ALIASES[type] ?? type;
};
const isFileAssetType = (value) => FILE_ASSET_TYPES.includes(value);
/** Whether `value`, lower-cased, names a file type. */
const isFileType = (value) => FILE_TYPE_PATTERN.test(value);
/** What a file type covers, equal for two names of one: `.jpg`, `.jpeg` and `image/jpeg`. */
const fileTypeIdentity = (type) => type === "image" || type === "video" || type === "audio" ? `${type}/*` : FILE_EXTENSION_MIME_TYPES[type] ?? canonicalMimeType(type);
/** Whether a file of this MIME type is of the file type. */
const matchesFileType = (type, mimeType) => {
	const canonical = canonicalMimeType(mimeType);
	if (isFileAssetType(type)) return getAssetTypeFromMimeType(canonical) === type;
	if (type.endsWith("/*")) return canonical.split("/")[0] === type.slice(0, -2);
	return fileTypeIdentity(type) === canonical;
};
/** How closely a file type names a file: an extension or MIME type, then `image/*`, then `image`. */
const specificity = (type) => isFileAssetType(type) ? 0 : type.endsWith("/*") ? 1 : 2;
/**
* The setting that applies to a file of this MIME type, among settings by file type: that of the
* closest type with one, and the largest where two are as close.
*/
const largestByFileType = (values, mimeType) => {
	let best;
	for (const [type, value] of values) {
		if (typeof value !== "number" || !matchesFileType(type, mimeType)) continue;
		const rank = specificity(type);
		if (!best || rank > best.rank || rank === best.rank && value > best.value) best = {
			rank,
			value
		};
	}
	return best?.value;
};
export { largestByFileType as a, isFileType as i, FILE_EXTENSION_MIME_TYPES as n, matchesFileType as o, isFileAssetType as r, FILE_ASSET_TYPES as t };
