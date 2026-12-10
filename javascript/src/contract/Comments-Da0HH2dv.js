import "./Ids-C0jz1Sd1.js";
import "./DocMetaTypes-B-h4mZpp.js";
import "./LazySchema-BKMpWIaF.js";
import "./Messages-CAx0COI8.js";
import "zod";
// packages/shared/src/Comments.ts
/**
* CalmLens Comments: hosted comment threads for a site's pages. Every comment (and each edit) is an
* ordinary text upload with the commenter as its author and the comments it replies to as its
* context, so it is decided by the project's policy like any other upload, held for review the same
* way, and counts towards the author's strikes. A comment's status follows its upload's decision.
*/
const COMMENT_BODY_MAX_LENGTH = 5e3;
const COMMENT_THREAD_KEY_MAX_LENGTH = 256;
const COMMENT_MAX_DEPTH = 5;
const COMMENTER_NAME_MAX_LENGTH = 64;
const COMMENT_REPORT_REASON_MAX_LENGTH = 500;
/** Lines one import request may hold. */
const COMMENT_IMPORT_MAX_LINES = 1e3;
const COMMENT_SORTS = [
	"newest",
	"oldest",
	"top"
];
const DEFAULT_COMMENT_SETTINGS = {
	enabled: true,
	signIn: {
		sso: true,
		email: true
	},
	premoderation: "off",
	newCommenterComments: 3,
	sort: "newest",
	reactions: true,
	replyEmails: true,
	closeAfterDays: null,
	theme: {
		colorScheme: "auto",
		primary: null,
		background: null,
		surface: null,
		text: null,
		border: null,
		radius: null,
		fontFamily: null
	}
};
/**
* A comment's status: `published` (shown), `limited` (shown, with reduced reach: below published
* comments), `pending` (being moderated or waiting for a moderator; shown only to its author),
* `removed` (by moderation or a moderator) or `deleted` (by its author or an erasure). Removed and
* deleted comments with replies stay as placeholders so their replies keep their place.
*/
const COMMENT_STATUSES = [
	"published",
	"limited",
	"pending",
	"removed",
	"deleted"
];
export { COMMENT_REPORT_REASON_MAX_LENGTH as a, COMMENT_THREAD_KEY_MAX_LENGTH as c, COMMENT_MAX_DEPTH as i, DEFAULT_COMMENT_SETTINGS as l, COMMENT_BODY_MAX_LENGTH as n, COMMENT_SORTS as o, COMMENT_IMPORT_MAX_LINES as r, COMMENT_STATUSES as s, COMMENTER_NAME_MAX_LENGTH as t };
