// CalmLens Comments' widget core, framework-free so `<calmlens-comments>` and the React, Vue and
// Svelte components mount the same one.

export type {
  Commenter,
  CommenterExport,
  CommenterSession,
  CommentLiveMessage,
  CommentSort,
  CommentsApiOptions,
  CommentsFetch,
  WidgetComment,
  WidgetCommentPage,
} from "./Api";
export {
  COMMENT_COUNTS_MAX_THREADS,
  CommentsApi,
  CommentsApiError,
  DEFAULT_COMMENTS_BASE_URL,
  getCommentCounts,
} from "./Api";
export { COMMENT_COUNT_ATTRIBUTE, fillCommentCounts } from "./Counts";
export type { CommentsMessages } from "./Messages";
export {
  DEFAULT_COMMENTS_MESSAGES,
  formatCommentsMessage,
  resolveCommentsMessages,
} from "./Messages";
export { readCommenterSession, writeCommenterSession } from "./Session";
export { COMMENTS_STYLES } from "./Styles";
export type { CommentTheme } from "./Theme";
export { applyCommentTheme, commentColorScheme } from "./Theme";
export * from "./ThemeColors";
export type {
  CommenterTokenSource,
  CommentsThread,
  CommentsWidget,
  CommentsWidgetOptions,
} from "./Widget";
export { createCommentsWidget } from "./Widget";

/** Every option the comments widget reads; the bindings pass anything else to the element. */
export const COMMENTS_OPTION_NAMES = [
  "site",
  "thread",
  "url",
  "title",
  "token",
  "getToken",
  "sort",
  "baseUrl",
  "turnstileSiteKey",
  "messages",
  "live",
  "onSignInRequest",
  "onCommentPosted",
  "onSessionChange",
  "onCountChange",
  "fetch",
  "WebSocket",
] as const;
