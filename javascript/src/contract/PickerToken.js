// packages/shared/src/PickerToken.ts
const PICKER_TOKEN_PREFIX = "clpt_";
const PICKER_TOKEN_DEFAULT_TTL_SECONDS = 600;
const PICKER_TOKEN_MAX_TTL_SECONDS = 3600;
/** The longest `accept` a token or list takes, and the most types in it. */
const PICKER_ACCEPT_MAX_LENGTH = 500;
const MIME_PATTERN = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/(\*|[a-z0-9][a-z0-9!#$&^_.+-]*)$/;
/**
* The MIME patterns of an `accept` list, lower-cased: `image/*` or `video/mp4`, comma-separated.
* Undefined when one isn't a MIME type or pattern (file extensions such as `.jpg` aren't taken).
*/
const parsePickerAccept = (accept) => {
	const types = [...new Set(accept.split(",").map((type) => type.trim().toLowerCase()).filter(Boolean))];
	if (!types.length || types.length > 20) return void 0;
	return types.every((type) => MIME_PATTERN.test(type)) ? types : void 0;
};
export { PICKER_ACCEPT_MAX_LENGTH, PICKER_TOKEN_DEFAULT_TTL_SECONDS, PICKER_TOKEN_MAX_TTL_SECONDS, PICKER_TOKEN_PREFIX, parsePickerAccept };
