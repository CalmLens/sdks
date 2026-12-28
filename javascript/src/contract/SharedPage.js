import "./esm-EXxDXn3p.js";
import { t as PUBLIC_ERROR_CODES } from "./PublicErrorCodes-MEQ1IXZ5.js";
import "./ZodUtils-CvOgVkQa.js";
import "./LazySchema-DaupBqqA.js";
import "./Ids-BYMLe2_A.js";
import "./Messages-CAx0COI8.js";
import "./Page-DnNq-9Zq.js";
import "zod";
// packages/shared/src/SharedPage.ts
/**
* Shared pages: a page on `calmlens.page`, or a customer's own domain, that shows a project's files
* to people without an account, collects files from them, or both. The page and every file it shows
* are read through its record on each request, so deleting it, letting it expire or changing who may
* open it stops all of them. Only content that passed moderation is shown, whatever the project's
* setting for unmoderated assets. Files people send go through an uploader (Uploader.ts) of the
* page's own, moderated like any other upload.
*/
const SHARED_PAGE_MAX_SECTIONS = 12;
/** The most assets one section names. */
const SHARED_PAGE_SECTION_MAX_ASSETS = 100;
const SHARED_PAGES_MAX_PER_PROJECT = 1e3;
const SHARED_PAGE_DEFAULT_LIFETIME_MS = 6048e5;
const SHARED_PAGE_TOKEN_PATTERN = /^[0-9A-Za-z]{22}$/;
const SHARED_PAGE_PASSWORD_MIN_LENGTH = 6;
const SHARED_PAGE_PASSWORD_MAX_LENGTH = 128;
const SHARED_PAGE_MAX_DOWNLOAD_LIMIT = 1e6;
const SHARED_PAGE_MAX_ALLOWED_EMAILS = 500;
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** First parts of a path that a page's host uses for something else. */
const RESERVED_SLUGS = /* @__PURE__ */ new Set([
	"share-assets",
	"favicon",
	"robots",
	"sitemap",
	"well-known"
]);
/** Whether `value` can be a page's readable address: never one that could be a page's token. */
const isSharedPageSlug = (value) => value.length >= 3 && value.length <= 60 && SLUG_PATTERN.test(value) && !SHARED_PAGE_TOKEN_PATTERN.test(value) && !RESERVED_SLUGS.has(value);
const ALLOWED_EMAIL_PATTERN = /^(?:[^\s@,;<>"]+)?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
/** An address, or `@example.com` for everyone at a domain. */
const isAllowedEmailEntry = (value) => value.length <= 254 && ALLOWED_EMAIL_PATTERN.test(value);
PUBLIC_ERROR_CODES.CURSOR_INVALID, PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND;
PUBLIC_ERROR_CODES.PROJECT_NOT_FOUND, PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.UPLOADER_INVALID_FOLDER, PUBLIC_ERROR_CODES.SHARED_PAGE_EMPTY, PUBLIC_ERROR_CODES.SHARED_PAGE_SLUG_TAKEN, PUBLIC_ERROR_CODES.SHARED_PAGE_EXPIRY_INVALID, PUBLIC_ERROR_CODES.SHARED_PAGE_LIMIT_REACHED;
PUBLIC_ERROR_CODES.SHARED_PAGE_NOT_FOUND;
PUBLIC_ERROR_CODES.SHARED_PAGE_NOT_FOUND, PUBLIC_ERROR_CODES.FOLDER_NOT_FOUND, PUBLIC_ERROR_CODES.ASSET_NOT_FOUND, PUBLIC_ERROR_CODES.UPLOADER_INVALID_FOLDER, PUBLIC_ERROR_CODES.SHARED_PAGE_EMPTY, PUBLIC_ERROR_CODES.SHARED_PAGE_SLUG_TAKEN, PUBLIC_ERROR_CODES.SHARED_PAGE_EXPIRY_INVALID;
PUBLIC_ERROR_CODES.SHARED_PAGE_NOT_FOUND;
export { SHARED_PAGES_MAX_PER_PROJECT, SHARED_PAGE_DEFAULT_LIFETIME_MS, SHARED_PAGE_MAX_ALLOWED_EMAILS, SHARED_PAGE_MAX_DOWNLOAD_LIMIT, SHARED_PAGE_MAX_SECTIONS, SHARED_PAGE_PASSWORD_MAX_LENGTH, SHARED_PAGE_PASSWORD_MIN_LENGTH, SHARED_PAGE_SECTION_MAX_ASSETS, isAllowedEmailEntry, isSharedPageSlug };
