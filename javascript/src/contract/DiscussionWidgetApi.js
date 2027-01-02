// packages/shared/src/DiscussionWidgetApi.ts
const DISCUSSION_WIDGET_API_BASE = "/v1/discussions";
/** The header the email sign-in's Turnstile token travels in. */
const DISCUSSION_WIDGET_TURNSTILE_HEADER = "x-turnstile-token";
/**
* The header a page pass travels in: a client token your server signed for one thread on one page, so
* the page needn't be on one of the project's origins. Sent with every request the widget makes.
*/
const DISCUSSION_PAGE_PASS_HEADER = "x-calmlens-page-pass";
/** The subprotocol a browser offers a page pass after, as it can't set a header on a WebSocket. */
const DISCUSSION_PAGE_PASS_PROTOCOL = "calmlens-page-pass";
const discussionWidgetPaths = (projectId) => {
	const base = `${DISCUSSION_WIDGET_API_BASE}/${encodeURIComponent(projectId)}`;
	return {
		/**
		* GET `?thread=<key>&sort=<newest|oldest|top>&cursor=` → `WidgetPostPage`: the thread's
		* top-level posts with their first replies; `&parentId=<post>` lists one post's replies
		* instead. A thread nobody has posted on yet answers with no posts and `threadId: null`.
		* Counts as a thread load. With a session, the author's own pending posts are included.
		* A private thread answers its members only, with `thread/not-found` for everyone else, and
		* lists posts and replies together in time order.
		*
		* POST `PostWidgetPostBody` (session) → `WidgetPost` (201): creates the thread on its first
		* post. The post comes back with its status: `published`, `limited`, `pending`, or
		* `removed` when moderation refused it. With `bundleId` (from `postAttachments`), its text
		* joins that bundle's attachments and it stays `pending` until the bundle's decision.
		*/
		posts: `${base}/posts`,
		/**
		* POST `{ thread? }` (session) → `{ bundleId, uploaderId, tokens, expiresAt }`: starts a post's
		* attachments: an open bundle and one upload token for each attachment (up to 4) through the
		* project's attachment uploader, each upload with the bundle as its `parentId`. Refused with
		* `post-attachments/disabled` when the project doesn't take attachments. Name the thread when it
		* is private, so its attachments are too.
		*/
		postAttachments: `${base}/post-attachments`,
		/**
		* GET → `WidgetPost`: the post in full, which opens a private thread's covered post. PATCH
		* `{ body }` (own, session) → `WidgetPost`; DELETE (own, session) → `{}`.
		*/
		post: (postId) => `${base}/posts/${encodeURIComponent(postId)}`,
		/** PUT (session) → `{ likes, liked }`; DELETE (session) → `{ likes, liked }`. */
		like: (postId) => `${base}/posts/${encodeURIComponent(postId)}/like`,
		/** POST `{ reason? }` (session) → `{}`: asks a moderator to look at the post. */
		report: (postId) => `${base}/posts/${encodeURIComponent(postId)}/reports`,
		/** GET `?thread=<key>&thread=<key>…` (up to 50) → `{ counts: Record<key, number> }`. */
		counts: `${base}/post-counts`,
		/**
		* GET `?thread=<key>`, upgraded to a WebSocket: sends `DiscussionLiveMessage`s. A private thread's
		* needs a member's session, which a browser offers as the subprotocols `calmlens-session` and the
		* session itself. It closes now and then with code 4000, to connect again with the session checked
		* again, and with 4403 for someone who is no longer a member.
		*/
		live: `${base}/live`,
		/**
		* POST `{ action: "discussion-post" }` to `/v1/projects/:projectId/human-check` with a
		* Turnstile token in the `x-turnstile-token` header (session) → `HumanPass`. A project with
		* a human check answers a post POST without a valid pass in the `x-calmlens-human-pass`
		* header with `human-check/required`.
		*/
		humanCheck: `/v1/projects/${encodeURIComponent(projectId)}/human-check`,
		/** POST `{ token }` → `AuthorSession`: signs in with a client token carrying `author` that your server signed. */
		ssoSession: `${base}/sessions/sso`,
		/** POST `{ email }` with a Turnstile token header → `{}`: emails a six-digit code. */
		emailCode: `${base}/sessions/email-code`,
		/** POST `{ email, code, name? }` → `AuthorSession`. */
		emailSession: `${base}/sessions/email`,
		/**
		* DELETE (session) → 204: signs the author out, ending every session they hold. Your server
		* can do the same with the `endSessions` request on the author.
		*/
		currentSession: `${base}/sessions/current`,
		/**
		* GET (session) → `WidgetAuthor`; PATCH `{ name?, replyEmails? }` → `WidgetAuthor`;
		* DELETE → `{}`: erases the author's profile and record (their posts become deleted placeholders)
		* and ends their sessions.
		*/
		me: `${base}/me`,
		/**
		* POST `{ token }` (session) → `WidgetAuthor`: refreshes the signed-in author's name and
		* picture from a newer client token for the same user, keeping the session. Refused with
		* `client-token/invalid` for another user's token.
		*/
		ssoProfile: `${base}/me/sso-profile`,
		/** GET (session) → `WidgetAuthorExport`. */
		meExport: `${base}/me/export`,
		/**
		* PUT `{ assetId }` (session) → `WidgetAuthor`: makes a picture the author uploaded through the
		* project's avatar uploader, with a token from `avatarToken`, their picture; the one it
		* replaces is deleted. DELETE (session) → `WidgetAuthor`: removes their picture.
		*/
		avatar: `${base}/me/avatar`,
		/**
		* POST (session) → `{ token, uploaderId, expiresAt }`: a client token for one picture through
		* the project's avatar uploader, refused with `author-avatar/uploads-disabled` when the project
		* doesn't let authors upload one.
		*/
		avatarUploadToken: `${base}/me/avatar/token`
	};
};
export { DISCUSSION_PAGE_PASS_HEADER, DISCUSSION_PAGE_PASS_PROTOCOL, DISCUSSION_WIDGET_TURNSTILE_HEADER, discussionWidgetPaths };
