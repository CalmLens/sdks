export declare const PICKER_TOKEN_PREFIX = "clpt_";
export declare const PICKER_TOKEN_DEFAULT_TTL_SECONDS = 600;
export declare const PICKER_TOKEN_MAX_TTL_SECONDS = 3600;
/** The longest `accept` a token or list takes, and the most types in it. */
export declare const PICKER_ACCEPT_MAX_LENGTH = 500;
/**
 * The MIME patterns of an `accept` list, lower-cased: `image/*` or `video/mp4`, comma-separated.
 * Undefined when one isn't a MIME type or pattern (file extensions such as `.jpg` aren't taken).
 */
export declare const parsePickerAccept: (accept: string) => string[] | undefined;