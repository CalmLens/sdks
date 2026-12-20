import "./esm-EXxDXn3p.js";
// packages/shared/src/Discussions.ts
/**
* CalmLens Discussions: hosted threads and posts for a project's pages (comments, forums, Q&A).
* Every post (and each edit) is an ordinary text upload with its author as `authorId` and the posts
* it replies to as its context, so it is decided by the project's policy like any other upload,
* held for review the same way, and counts towards the author's strikes. A post's status follows
* its upload's decision.
*/
const POST_BODY_MAX_LENGTH = 5e3;
const POST_TITLE_MAX_LENGTH = 140;
const THREAD_KEY_MAX_LENGTH = 256;
const DEFAULT_REVIEWS_NAMESPACE = "reviews";
const POST_MAX_DEPTH = 5;
const AUTHOR_NAME_MAX_LENGTH = 64;
const POST_REPORT_REASON_MAX_LENGTH = 500;
/** Lines one import request may hold. */
const DISCUSSION_IMPORT_MAX_LINES = 1e3;
/** Pictures and videos one post may carry. */
const POST_ATTACHMENTS_MAX = 4;
/** The largest attachment an author may upload, in bytes. */
const POST_ATTACHMENT_MAX_BYTES = 52428800;
/** The largest profile picture an author may upload, in bytes. */
const AUTHOR_AVATAR_MAX_BYTES = 5242880;
const DISCUSSION_SORTS = [
	"newest",
	"oldest",
	"top"
];
/** Computes a `RatingSummary` from stored per-star bucket counts. */
const ratingSummaryFromBuckets = (buckets) => {
	const c1 = Math.max(0, buckets.rating1Count);
	const c2 = Math.max(0, buckets.rating2Count);
	const c3 = Math.max(0, buckets.rating3Count);
	const c4 = Math.max(0, buckets.rating4Count);
	const c5 = Math.max(0, buckets.rating5Count);
	const count = c1 + c2 + c3 + c4 + c5;
	return {
		count,
		average: count === 0 ? 0 : Math.round((c1 + 2 * c2 + 3 * c3 + 4 * c4 + 5 * c5) / count * 100) / 100,
		counts: {
			"1": c1,
			"2": c2,
			"3": c3,
			"4": c4,
			"5": c5
		}
	};
};
const DEFAULT_DISCUSSION_SETTINGS = {
	enabled: true,
	signIn: {
		sso: true,
		email: true
	},
	premoderation: "off",
	newAuthorPosts: 3,
	sort: "newest",
	reactions: true,
	replyEmails: true,
	avatarUploads: true,
	attachments: false,
	closeAfterDays: null,
	branding: true
};
/**
* A post's status: `published` (shown), `limited` (shown, with reduced reach: below published
* posts), `pending` (being moderated or waiting for a moderator; shown only to its author),
* `removed` (by moderation or a moderator) or `deleted` (by its author or an erasure). Removed and
* deleted posts with replies stay as placeholders so their replies keep their place.
*/
const POST_STATUSES = [
	"published",
	"limited",
	"pending",
	"removed",
	"deleted"
];
export { DISCUSSION_IMPORT_MAX_LINES as a, POST_ATTACHMENT_MAX_BYTES as c, POST_REPORT_REASON_MAX_LENGTH as d, POST_STATUSES as f, ratingSummaryFromBuckets as h, DEFAULT_REVIEWS_NAMESPACE as i, POST_BODY_MAX_LENGTH as l, THREAD_KEY_MAX_LENGTH as m, AUTHOR_NAME_MAX_LENGTH as n, DISCUSSION_SORTS as o, POST_TITLE_MAX_LENGTH as p, DEFAULT_DISCUSSION_SETTINGS as r, POST_ATTACHMENTS_MAX as s, AUTHOR_AVATAR_MAX_BYTES as t, POST_MAX_DEPTH as u };
