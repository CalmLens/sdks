import { n as metaStore } from "./esm-EXxDXn3p.js";
import { t as docPropertyInfo } from "./DocMetaTypes-Cu9F_Rmr.js";
import { n as idField, o as primaryIdField } from "./Ids-RyCMfowI.js";
import { t as lazySchema } from "./LazySchema-BKMpWIaF.js";
import { t as msg } from "./Messages-CAx0COI8.js";
import "./SiteTheme-Bk06CK0N.js";
import * as zod from "zod";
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
const COMMENT_SORT_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(COMMENT_SORTS));
/**
* Which comments wait for a moderator before they appear, whatever their decision: none, those of
* commenters with fewer than `newCommenterComments` published comments, or all.
*/
const COMMENT_PREMODERATION_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum([
	"off",
	"new-commenters",
	"all"
]));
const commentSettingsObject = () => zod.object({
	enabled: zod.boolean().describe("Whether the site's threads accept and show comments"),
	signIn: zod.object({
		sso: zod.boolean().describe("Readers sign in with a token your server signs for its signed-in user"),
		email: zod.boolean().describe("Readers sign in with a code sent to their email address")
	}).strict().describe("How readers sign in to comment"),
	premoderation: COMMENT_PREMODERATION_SCHEMA.describe("Which comments wait for a moderator before they appear: `off`, `new-commenters` or `all`"),
	newCommenterComments: zod.number().int().min(1).max(50).describe("How many published comments a commenter needs before they are no longer new: new commenters' links are held, and `new-commenters` pre-moderation holds their comments"),
	sort: COMMENT_SORT_SCHEMA.describe("The order threads open in: `newest`, `oldest` or `top`"),
	reactions: zod.boolean().describe("Whether readers can like comments"),
	replyEmails: zod.boolean().describe("Whether commenters who gave an email address are told about replies"),
	avatarUploads: zod.boolean().describe("Whether commenters can upload a profile picture from the widget. Pictures from your sign-in tokens are used either way."),
	closeAfterDays: zod.number().int().min(1).max(3650).nullable().describe("Threads close to new comments this many days after their first; `null` never")
}).strict();
const COMMENT_SETTINGS_SCHEMA = /* @__PURE__ */ lazySchema(() => commentSettingsObject().meta(metaStore([docPropertyInfo({
	description: "How CalmLens Comments works on a site",
	namedType: "CommentSettings"
})])));
/** Settings to change: anything left out stays as it is (or takes its default on a new site). */
const COMMENT_SETTINGS_UPDATE_SCHEMA = /* @__PURE__ */ lazySchema(() => commentSettingsObject().partial().meta(metaStore([docPropertyInfo({
	description: "Comments settings to change; anything left out stays as it is",
	namedType: "CommentSettingsUpdate"
})])));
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
	avatarUploads: true,
	closeAfterDays: null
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
const COMMENT_STATUS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(COMMENT_STATUSES));
const COMMENT_THREAD_STATUS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(["open", "closed"]));
const COMMENT_THREAD_KEY_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.string().trim().min(1).max(256).meta(metaStore([docPropertyInfo({
	description: "Your identifier for the page the thread belongs to, such as an article ID or its canonical URL",
	example: "article-1842"
})])));
const httpUrl = () => zod.string().trim().max(2048).regex(/^https?:\/\//, msg("Use an http or https URL"));
const COMMENT_THREAD_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	id: primaryIdField("cthr").describe("Unique thread ID"),
	projectId: idField("proj").describe("ID of the project that owns the thread"),
	siteId: idField("site").describe("ID of the site the thread is on"),
	key: COMMENT_THREAD_KEY_SCHEMA,
	url: httpUrl().nullable().meta(metaStore([docPropertyInfo({
		description: "The page's URL, used in reply emails",
		example: "https://example.com/articles/1842"
	})])),
	title: zod.string().trim().max(300).nullable().describe("The page's title"),
	status: COMMENT_THREAD_STATUS_SCHEMA.describe("`open`, or `closed` to new comments (existing comments stay)"),
	premoderation: COMMENT_PREMODERATION_SCHEMA.nullable().describe("Overrides the site's pre-moderation for this thread; `null` uses the site's"),
	commentCount: zod.number().int().describe("Published and limited comments in the thread, replies included"),
	createdAt: zod.number().int().describe("When the thread was created"),
	lastCommentAt: zod.number().int().nullable().describe("When the last comment was posted"),
	revision: zod.number().int().describe("Changes with every update")
}).meta(metaStore([docPropertyInfo({
	description: "A page's comment thread",
	namedType: "CommentThread"
})])));
/** Where a commenter's picture came from: their own upload, or your sign-in token's URL. */
const COMMENTER_AVATAR_SOURCE_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum(["upload", "sso"]));
/**
* A commenter's picture's moderation: `pending` while it is checked, `allowed` once it may be shown
* (allowed or limited), `blocked` when it may not (age-restricted, blocked, purged or failed).
*/
const COMMENTER_AVATAR_STATUS_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.enum([
	"pending",
	"allowed",
	"blocked"
]));
/** The largest picture a commenter may upload, in bytes. */
const COMMENTER_AVATAR_MAX_BYTES = 5242880;
const COMMENTER_AVATAR_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	assetId: idField("asset").describe("The picture's upload, through the site's avatar uploader"),
	source: COMMENTER_AVATAR_SOURCE_SCHEMA.describe("`upload` when the commenter uploaded it, `sso` when it was imported from your sign-in token's `avatarUrl`"),
	status: COMMENTER_AVATAR_STATUS_SCHEMA.describe("`pending` while it is checked, `allowed` once readers see it (allowed or limited), `blocked` when they don't"),
	url: zod.string().nullable().describe("Its CDN URL through the `avatar` lens, when its status is `allowed`")
}).meta(metaStore([docPropertyInfo({
	description: "A commenter's profile picture",
	namedType: "CommenterAvatar"
})])));
const COMMENTER_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	id: idField("cmtr").describe("Unique commenter ID; also their `authorId` in Authors"),
	siteId: idField("site").describe("ID of the site they comment on"),
	externalId: zod.string().nullable().describe("Your user ID, for commenters who signed in with a token your server signed"),
	name: zod.string().describe("Display name"),
	avatar: COMMENTER_AVATAR_SCHEMA.nullable().describe("Their profile picture, or `null` when they have none"),
	email: zod.string().nullable().describe("Email address for reply emails, when given"),
	replyEmails: zod.boolean().describe("Whether they get reply emails"),
	publishedComments: zod.number().int().describe("Their published and limited comments"),
	createdAt: zod.number().int().describe("When they first commented or signed in"),
	lastSeenAt: zod.number().int().describe("When they were last active")
}).meta(metaStore([docPropertyInfo({
	description: "A site's commenter",
	namedType: "Commenter"
})])));
/** What readers see of a commenter. */
const COMMENT_AUTHOR_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	id: idField("cmtr"),
	name: zod.string(),
	/** Their picture's CDN URL, only once it is allowed or limited. */
	avatarUrl: zod.string().nullable()
}));
/** A comment as the server API returns it. */
const COMMENT_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	id: idField("cmt").describe("Unique comment ID"),
	siteId: idField("site").describe("ID of the site"),
	threadId: idField("cthr").describe("ID of the thread"),
	parentId: idField("cmt").nullable().describe("The comment it replies to"),
	depth: zod.number().int().describe("0 for a top-level comment, 1 for a reply, and so on"),
	author: COMMENT_AUTHOR_SCHEMA.describe("Who wrote it"),
	body: zod.string().describe("The comment's text"),
	status: COMMENT_STATUS_SCHEMA.describe("`published`, `limited` (shown with reduced reach), `pending`, `removed` or `deleted`"),
	removedBy: zod.enum(["moderation", "moderator"]).nullable().describe("For a removed comment: its moderation decision or a moderator"),
	assetId: idField("asset").nullable().describe("The upload of its current version, which holds its moderation report"),
	featured: zod.boolean().describe("Whether a moderator featured it"),
	likes: zod.number().int().describe("Likes"),
	replyCount: zod.number().int().describe("Replies readers can see"),
	source: zod.enum(["posted", "imported"]).describe("Posted here, or imported"),
	createdAt: zod.number().int().describe("When it was posted"),
	editedAt: zod.number().int().nullable().describe("When it was last edited")
}).meta(metaStore([docPropertyInfo({
	description: "A comment",
	namedType: "Comment"
})])));
const PATCH_COMMENT_THREAD_BODY_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	status: COMMENT_THREAD_STATUS_SCHEMA.optional().describe("`open` or `closed`"),
	premoderation: COMMENT_PREMODERATION_SCHEMA.nullable().optional().describe("Override the site's pre-moderation; `null` uses the site's"),
	title: zod.string().trim().max(300).nullable().optional().describe("The page's title"),
	url: httpUrl().nullable().optional().describe("The page's URL")
}).strict());
const PATCH_COMMENT_BODY_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	featured: zod.boolean().optional().describe("Feature the comment, or stop featuring it"),
	status: zod.enum(["removed", "published"]).optional().describe("`removed` takes it down; `published` restores one a moderator removed. To overturn a moderation decision, decide its upload's review instead.")
}).strict());
/**
* One line of an import: a comment with its thread and author, in the shape the importers convert
* OpenWeb, Disqus and WordPress exports to. `id` and `parentId` are the source system's IDs.
*/
const COMMENT_IMPORT_LINE_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	id: zod.string().min(1).max(256).describe("The comment's ID in the source system"),
	parentId: zod.string().min(1).max(256).nullish().describe("The source ID of the comment it replies to"),
	thread: zod.object({
		key: COMMENT_THREAD_KEY_SCHEMA,
		url: httpUrl().nullish(),
		title: zod.string().trim().max(300).nullish()
	}).strict(),
	author: zod.object({
		id: zod.string().min(1).max(256).describe("The author's ID in the source system"),
		name: zod.string().trim().max(64),
		email: zod.string().trim().toLowerCase().email().max(320).nullish()
	}).strict(),
	body: zod.string().max(COMMENT_BODY_MAX_LENGTH),
	createdAt: zod.number().int().describe("When it was posted, in milliseconds since the Unix epoch"),
	status: zod.enum([
		"published",
		"removed",
		"deleted"
	]).default("published").describe("Its status in the source system")
}).strict());
const COMMENT_IMPORT_BODY_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	comments: zod.array(COMMENT_IMPORT_LINE_SCHEMA).min(1).max(COMMENT_IMPORT_MAX_LINES).describe("Up to 1,000 comments, parents before their replies. Comments imported before are skipped, so a failed import can be sent again."),
	classify: zod.boolean().optional().describe("Moderate each imported comment as an upload, billed as one. Without it, imported comments keep their status and cost only storage.")
}).strict());
const COMMENT_IMPORT_RESULT_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	imported: zod.number().int().describe("Comments imported"),
	skipped: zod.number().int().describe("Comments imported before, skipped"),
	failed: zod.array(zod.object({
		id: zod.string(),
		code: zod.string()
	})).describe("Comments that couldn't be imported, with why")
}));
const COMMENTER_EXPORT_SCHEMA = /* @__PURE__ */ lazySchema(() => zod.object({
	commenter: COMMENTER_SCHEMA,
	comments: zod.array(zod.object({
		id: idField("cmt"),
		threadKey: zod.string(),
		threadUrl: zod.string().nullable(),
		parentId: idField("cmt").nullable(),
		body: zod.string(),
		status: COMMENT_STATUS_SCHEMA,
		createdAt: zod.number().int(),
		editedAt: zod.number().int().nullable()
	})),
	likes: zod.array(zod.object({
		commentId: idField("cmt"),
		createdAt: zod.number().int()
	}))
}));
export { PATCH_COMMENT_THREAD_BODY_SCHEMA as C, PATCH_COMMENT_BODY_SCHEMA as S, COMMENT_THREAD_KEY_MAX_LENGTH as _, COMMENT_BODY_MAX_LENGTH as a, COMMENT_THREAD_STATUS_SCHEMA as b, COMMENT_IMPORT_RESULT_SCHEMA as c, COMMENT_SCHEMA as d, COMMENT_SETTINGS_SCHEMA as f, COMMENT_STATUS_SCHEMA as g, COMMENT_STATUSES as h, COMMENTER_SCHEMA as i, COMMENT_MAX_DEPTH as l, COMMENT_SORTS as m, COMMENTER_EXPORT_SCHEMA as n, COMMENT_IMPORT_BODY_SCHEMA as o, COMMENT_SETTINGS_UPDATE_SCHEMA as p, COMMENTER_NAME_MAX_LENGTH as r, COMMENT_IMPORT_MAX_LINES as s, COMMENTER_AVATAR_MAX_BYTES as t, COMMENT_REPORT_REASON_MAX_LENGTH as u, COMMENT_THREAD_KEY_SCHEMA as v, DEFAULT_COMMENT_SETTINGS as x, COMMENT_THREAD_SCHEMA as y };
