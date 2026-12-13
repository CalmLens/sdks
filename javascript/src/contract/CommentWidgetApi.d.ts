import { k as WidgetComment } from "./Comments-BWawmvU6.js";
/** The header the email sign-in's Turnstile token travels in. */
export declare const COMMENT_WIDGET_TURNSTILE_HEADER = "x-turnstile-token";
export declare const commentWidgetPaths: (projectId: string) => {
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
  comments: string;
  /**
   * POST (session) → `{ bundleId, uploaderId, tokens, expiresAt }`: starts a comment's
   * attachments: an open bundle and one upload token for each attachment (up to 4) through the
   * project's attachment uploader, each upload with the bundle as its `parentId`. Refused with
   * `comment-attachments/disabled` when the project doesn't take attachments.
   */
  commentAttachments: string;
  /** PATCH `{ body }` (own, session) → `WidgetComment`; DELETE (own, session) → `{}`. */
  comment: (commentId: string) => string;
  /** PUT (session) → `{ likes, liked }`; DELETE (session) → `{ likes, liked }`. */
  like: (commentId: string) => string;
  /** POST `{ reason? }` (session) → `{}`: asks a moderator to look at the comment. */
  report: (commentId: string) => string;
  /** GET `?thread=<key>&thread=<key>…` (up to 50) → `{ counts: Record<key, number> }`. */
  counts: string;
  /** GET `?thread=<key>`, upgraded to a WebSocket: sends `CommentLiveMessage`s. */
  live: string;
  /**
   * POST with a Turnstile token for `comment-post` in the `x-turnstile-token` header (session) →
   * `HumanPass`. A project with a human check answers a comment POST without a valid pass in the
   * `x-calmlens-human-pass` header with `human-check/required`.
   */
  humanCheck: string;
  /** POST `{ token }` → `CommenterSession`: signs in with a token the project's server signed. */
  ssoSession: string;
  /** POST `{ email }` with a Turnstile token header → `{}`: emails a six-digit code. */
  emailCode: string;
  /** POST `{ email, code, name? }` → `CommenterSession`. */
  emailSession: string;
  /**
   * DELETE (session) → 204: signs the reader out, ending every session they hold. Your server
   * can do the same with the `endSessions` request on the reader's author.
   */
  currentSession: string;
  /**
   * GET (session) → `Commenter`; PATCH `{ name?, replyEmails? }` → `Commenter`; DELETE → `{}`:
   * erases the commenter (their comments become deleted placeholders) and ends their sessions.
   */
  me: string;
  /**
   * POST `{ token }` (session) → `Commenter`: refreshes the signed-in reader's name and picture
   * from a newer sign-in token for the same user, keeping the session. Refused with
   * `commenter/token-invalid` for another user's token.
   */
  ssoProfile: string;
  /** GET (session) → `CommenterExport`. */
  meExport: string;
  /**
   * PUT `{ assetId }` (session) → `Commenter`: makes a picture the commenter uploaded through the
   * project's avatar uploader, with a token from `avatarUploadToken`, their picture; the one it
   * replaces is deleted. DELETE (session) → `Commenter`: removes their picture.
   */
  avatar: string;
  /**
   * POST (session) → `{ token, uploaderId, expiresAt }`: an upload token for one picture through
   * the project's avatar uploader, refused with `commenter-avatar/uploads-disabled` when the project
   * doesn't let commenters upload one.
   */
  avatarUploadToken: string;
};
/**
 * What the live connection sends: a comment that appeared or changed, the thread's count, or the
 * thread's status when it's closed or reopened.
 */
type CommentLiveMessage = {
  type: "comment";
  comment: WidgetComment;
} | {
  type: "removed";
  commentId: string;
} | {
  type: "count";
  commentCount: number;
} | {
  type: "thread";
  status: "open" | "closed";
};
export type { CommentLiveMessage };