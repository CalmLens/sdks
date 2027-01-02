// CalmLens Comments' widget core, framework-free so `<calmlens-comments>` and the React, Vue and
// Svelte components mount the same one.

import type {
  ClientTokenSource,
  CommentsThread,
  CommentsWidget,
  CommentsWidgetOptions,
  CommentsWidgetState,
} from "./Widget";

export { mergeIcons } from "../Icons";
export type {
  CommentsApiOptions,
  CommentsFetch,
  DiscussionLiveMessage,
  DiscussionSort,
  DiscussionThreadSort,
  PagePassSource,
  PostRating,
  RatingSummary,
  WidgetAuthor,
  WidgetAuthorExport,
  WidgetAuthorSession,
  WidgetPost,
  WidgetPostPage,
} from "./Api";
export {
  COMMENT_COUNTS_MAX_THREADS,
  COMMENTS_BRANDING_URL,
  CommentsApi,
  CommentsApiError,
  DEFAULT_COMMENTS_BASE_URL,
  getCommentCounts,
  getReviewSummaries,
  humanCheckRequired,
} from "./Api";
export { COMMENT_COUNT_ATTRIBUTE, fillCommentCounts } from "./Counts";
export { type HumanCheck, HumanCheckError, renderHumanCheck } from "./HumanCheck";
export type { CommentsMessages } from "./Messages";
export {
  DEFAULT_COMMENTS_MESSAGES,
  formatCommentsMessage,
  resolveCommentsMessages,
} from "./Messages";
export type { CommentsInitialPage, CommentsPreviewOptions } from "./Preview";
export { renderCommentsPreview } from "./Preview";
export { readAuthorSession, writeAuthorSession } from "./Session";
export { COMMENTS_STYLES } from "./Styles";
export { createCommentsWidget } from "./Widget";
export type {
  ClientTokenSource,
  CommentsThread,
  CommentsWidget,
  CommentsWidgetOptions,
  CommentsWidgetState,
};

/** Every option the comments widget reads; the bindings pass anything else to the element. */
export const COMMENTS_OPTION_NAMES = [
  "projectId",
  "thread",
  "namespace",
  "url",
  "title",
  "token",
  "getToken",
  "tokenUrl",
  "pagePass",
  "sort",
  "baseUrl",
  "cdnBaseUrl",
  "messages",
  "icons",
  "classNames",
  "locale",
  "loading",
  "markdown",
  "mentions",
  "live",
  "headingLevel",
  "origin",
  "onSignInRequest",
  "onCommentPosted",
  "onSessionChange",
  "onCountChange",
  "onLoadError",
  "onError",
  "fetch",
  "WebSocket",
  "createUploadClient",
] as const;
