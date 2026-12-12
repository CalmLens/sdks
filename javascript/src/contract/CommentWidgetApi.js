// packages/shared/src/CommentWidgetApi.ts
const COMMENT_WIDGET_API_BASE = "/v1/comment-projects";
/** The header the email sign-in's Turnstile token travels in. */
const COMMENT_WIDGET_TURNSTILE_HEADER = "x-turnstile-token";
const commentWidgetPaths = (projectId) => {
	const base = `${COMMENT_WIDGET_API_BASE}/${encodeURIComponent(projectId)}`;
	return {
		/**
		* GET `?thread=<key>&sort=<newest|oldest|top>&cursor=` → `WidgetCommentPage`: the thread's
		* top-level comments with their first replies; `&parentId=<cmt>` lists one comment's replies
		* instead. A thread nobody has commented on yet answers with no comments and `threadId: null`.
		* Counts as a thread load. With a session, the reader's own pending comments are included.
		*
		* POST `PostWidgetCommentBody` (session) → `WidgetComment` (201): creates the thread on its first
		* comment. The comment comes back with its status: `published`, `limited`, `pending`, or
		* `removed` when moderation refused it. With `bundleId` (from `commentAttachments`), its text
		* joins that bundle's attachments and it stays `pending` until the bundle's decision.
		*/
		comments: `${base}/comments`,
		/**
		* POST (session) → `{ bundleId, uploaderId, tokens, expiresAt }`: starts a comment's
		* attachments: an open bundle and one upload token for each attachment (up to 4) through the
		* project's attachment uploader, each upload with the bundle as its `parentId`. Refused with
		* `comment-attachments/disabled` when the project doesn't take attachments.
		*/
		commentAttachments: `${base}/comment-attachments`,
		/** PATCH `{ body }` (own, session) → `WidgetComment`; DELETE (own, session) → `{}`. */
		comment: (commentId) => `${base}/comments/${encodeURIComponent(commentId)}`,
		/** PUT (session) → `{ likes, liked }`; DELETE (session) → `{ likes, liked }`. */
		like: (commentId) => `${base}/comments/${encodeURIComponent(commentId)}/like`,
		/** POST `{ reason? }` (session) → `{}`: asks a moderator to look at the comment. */
		report: (commentId) => `${base}/comments/${encodeURIComponent(commentId)}/reports`,
		/** GET `?thread=<key>&thread=<key>…` (up to 50) → `{ counts: Record<key, number> }`. */
		counts: `${base}/comment-counts`,
		/** GET `?thread=<key>`, upgraded to a WebSocket: sends `CommentLiveMessage`s. */
		live: `${base}/live`,
		/**
		* POST with a Turnstile token for `comment-post` in the `x-turnstile-token` header (session) →
		* `HumanPass`. A project with a human check answers a comment POST without a valid pass in the
		* `x-calmlens-human-pass` header with `human-check/required`.
		*/
		humanCheck: `${base}/human-check`,
		/** POST `{ token }` → `CommenterSession`: signs in with a token the project's server signed. */
		ssoSession: `${base}/sessions/sso`,
		/** POST `{ email }` with a Turnstile token header → `{}`: emails a six-digit code. */
		emailCode: `${base}/sessions/email-code`,
		/** POST `{ email, code, name? }` → `CommenterSession`. */
		emailSession: `${base}/sessions/email`,
		/**
		* DELETE (session) → 204: signs the reader out, ending every session they hold. Your server
		* can do the same with the `endSessions` request on the reader's author.
		*/
		currentSession: `${base}/sessions/current`,
		/**
		* GET (session) → `Commenter`; PATCH `{ name?, replyEmails? }` → `Commenter`; DELETE → `{}`:
		* erases the commenter (their comments become deleted placeholders) and ends their sessions.
		*/
		me: `${base}/me`,
		/**
		* POST `{ token }` (session) → `Commenter`: refreshes the signed-in reader's name and picture
		* from a newer sign-in token for the same user, keeping the session. Refused with
		* `commenter/token-invalid` for another user's token.
		*/
		ssoProfile: `${base}/me/sso-profile`,
		/** GET (session) → `CommenterExport`. */
		meExport: `${base}/me/export`,
		/**
		* PUT `{ assetId }` (session) → `Commenter`: makes a picture the commenter uploaded through the
		* project's avatar uploader, with a token from `avatarUploadToken`, their picture; the one it
		* replaces is deleted. DELETE (session) → `Commenter`: removes their picture.
		*/
		avatar: `${base}/me/avatar`,
		/**
		* POST (session) → `{ token, uploaderId, expiresAt }`: an upload token for one picture through
		* the project's avatar uploader, refused with `commenter-avatar/uploads-disabled` when the project
		* doesn't let commenters upload one.
		*/
		avatarUploadToken: `${base}/me/avatar/upload-token`
	};
};
export { COMMENT_WIDGET_TURNSTILE_HEADER, commentWidgetPaths };
