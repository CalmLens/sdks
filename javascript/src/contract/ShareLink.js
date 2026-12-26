import "./esm-EXxDXn3p.js";
import { t as PUBLIC_ERROR_CODES } from "./PublicErrorCodes-DtYIz8kG.js";
import "./ZodUtils-CvOgVkQa.js";
import "./LazySchema-DaupBqqA.js";
import "./index.browser-CuPFTM1E.js";
import "./Ids-CXPtaPkt.js";
import "./Messages-CAx0COI8.js";
import "./Page-DnNq-9Zq.js";
import "zod";
// packages/shared/src/ShareLink.ts
/**
* Share links: a page on `calmlens.page` that shows chosen assets, or a folder, to anyone with its
* link. The page and every file it shows are read through the link on each request, so deleting the
* link, letting it expire or changing its password stops all of them. Only content that passed
* moderation is shown, whatever the project's setting for unmoderated assets.
*/
const SHARE_LINK_MAX_ASSETS = 100;
const SHARE_LINKS_MAX_PER_PROJECT = 1e3;
const SHARE_LINK_DEFAULT_LIFETIME_MS = 6048e5;
const SHARE_LINK_PASSWORD_MIN_LENGTH = 6;
const SHARE_LINK_PASSWORD_MAX_LENGTH = 128;
const SHARE_LINK_MAX_DOWNLOAD_LIMIT = 1e6;
PUBLIC_ERROR_CODES.CURSOR_INVALID, PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND;
PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.SHARE_LINK_EXPIRY_INVALID, PUBLIC_ERROR_CODES.SHARE_LINK_LIMIT_REACHED;
PUBLIC_ERROR_CODES.SHARE_LINK_NOT_FOUND;
PUBLIC_ERROR_CODES.SHARE_LINK_NOT_FOUND, PUBLIC_ERROR_CODES.SHARE_LINK_EXPIRY_INVALID;
PUBLIC_ERROR_CODES.SHARE_LINK_NOT_FOUND;
export { SHARE_LINKS_MAX_PER_PROJECT, SHARE_LINK_DEFAULT_LIFETIME_MS, SHARE_LINK_MAX_ASSETS, SHARE_LINK_MAX_DOWNLOAD_LIMIT, SHARE_LINK_PASSWORD_MAX_LENGTH, SHARE_LINK_PASSWORD_MIN_LENGTH };
