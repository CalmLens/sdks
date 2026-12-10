import { w as WidgetComment } from "./Comments-2SpSSWiJ.js";
/** The header the email sign-in's Turnstile token travels in. */
export declare const COMMENT_WIDGET_TURNSTILE_HEADER = "x-turnstile-token";
export declare const commentWidgetPaths: (siteId: string) => {
  /**
   * GET `?thread=<key>&sort=<newest|oldest|top>&cursor=` → `WidgetCommentPage`: the thread's
   * top-level comments with their first replies; `&parentId=<cmt>` lists one comment's replies
   * instead. A thread nobody has commented on yet answers with no comments and `threadId: null`.
   * Counts as a thread load. With a session, the reader's own pending comments are included.
   *
   * POST `PostWidgetCommentBody` (session) → `WidgetComment` (201): creates the thread on its first
   * comment. The comment comes back with its status: `published`, `limited`, `pending`, or
   * `removed` when moderation refused it.
   */
  comments: string;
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
  /** POST `{ token }` → `CommenterSession`: signs in with a token the site's server signed. */
  ssoSession: string;
  /** POST `{ email }` with a Turnstile token header → `{}`: emails a six-digit code. */
  emailCode: string;
  /** POST `{ email, code, name? }` → `CommenterSession`. */
  emailSession: string;
  /**
   * GET (session) → `Commenter`; PATCH `{ name?, replyEmails? }` → `Commenter`; DELETE → `{}`:
   * erases the commenter (their comments become deleted placeholders) and ends their sessions.
   */
  me: string;
  /** GET (session) → `CommenterExport`. */
  meExport: string;
};
/** What the live connection sends: a comment that appeared or changed, or the thread's count. */
type CommentLiveMessage = {
  type: "comment";
  comment: WidgetComment;
} | {
  type: "removed";
  commentId: string;
} | {
  type: "count";
  commentCount: number;
};
export type { CommentLiveMessage };