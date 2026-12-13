import { n as metaStore } from "./esm-EXxDXn3p.js";
import { t as docPropertyInfo } from "./DocMetaTypes-Cu9F_Rmr.js";
import "./HumanCheck-C3fOBX65.js";
import "./Ids-jdyfbVL0.js";
import { t as lazySchema } from "./LazySchema-BKMpWIaF.js";
import "./Messages-CAx0COI8.js";
import "./ModerationContextLimits-Dk5YDtLQ.js";
import "./SiteTheme-C7ZDWYzd.js";
import * as zod from "zod";
// packages/shared/src/ModerationContext.ts
const MODERATION_AUTHOR_ID_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.string().min(1).max(256).meta(metaStore([docPropertyInfo({
	description: `Your identifier for who wrote the content, up to 256 characters. CalmLens only compares it with the author IDs in \`context\`, to tell which posts share a speaker, so any stable opaque value works. See [Threaded moderation](/docs/guides/threaded-moderation).`,
	placeholder: "user-123"
})])));
// packages/shared/src/Discussions.ts
/**
* CalmLens Discussions: hosted threads and posts for a project's pages (comments, forums, Q&A).
* Every post (and each edit) is an ordinary text upload with its author as `authorId` and the posts
* it replies to as its context, so it is decided by the project's policy like any other upload,
* held for review the same way, and counts towards the author's strikes. A post's status follows
* its upload's decision.
*/
const POST_BODY_MAX_LENGTH = 5e3;
const THREAD_KEY_MAX_LENGTH = 256;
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
export { DISCUSSION_SORTS as a, POST_BODY_MAX_LENGTH as c, POST_STATUSES as d, THREAD_KEY_MAX_LENGTH as f, DISCUSSION_IMPORT_MAX_LINES as i, POST_MAX_DEPTH as l, AUTHOR_NAME_MAX_LENGTH as n, POST_ATTACHMENTS_MAX as o, MODERATION_AUTHOR_ID_SCHEMA as p, DEFAULT_DISCUSSION_SETTINGS as r, POST_ATTACHMENT_MAX_BYTES as s, AUTHOR_AVATAR_MAX_BYTES as t, POST_REPORT_REASON_MAX_LENGTH as u };
