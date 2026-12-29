// CalmLens Reviews' widget core, framework-free so `<calmlens-reviews>` and the React, Vue and
// Svelte components mount the same one.

import type {
  ReviewDraft,
  ReviewFilters,
  ReviewsThread,
  ReviewsTokenSource,
  ReviewsWidget,
  ReviewsWidgetOptions,
  ReviewsWidgetState,
} from "./Widget";

export type {
  CommentsApiOptions,
  CommentsFetch,
  DiscussionLiveMessage,
  DiscussionThreadSort,
  PostRating,
  RatingSummary,
  WidgetAuthor,
  WidgetPost,
  WidgetPostPage,
} from "../comments/Api";
export { CommentsApi, CommentsApiError, getReviewSummaries } from "../comments/Api";
export type { WidgetIcons } from "../Icons";
export { mergeIcons } from "../Icons";
export type { ReviewsMessages } from "./Messages";
export {
  DEFAULT_REVIEWS_MESSAGES,
  formatReviewsMessage,
  resolveReviewsMessages,
} from "./Messages";
export type { ReviewsInitialPage, ReviewsPreviewOptions } from "./Preview";
export { renderReviewsPreview } from "./Preview";
export { REVIEWS_STYLES } from "./Styles";
export {
  fillReviewSummaries,
  REVIEW_SUMMARY_ATTRIBUTE,
  reviewsJsonLd,
} from "./Summaries";
export { createReviewsWidget } from "./Widget";
export type {
  ReviewDraft,
  ReviewFilters,
  ReviewsThread,
  ReviewsTokenSource,
  ReviewsWidget,
  ReviewsWidgetOptions,
  ReviewsWidgetState,
};

/** Every option the reviews widget reads; bindings pass anything else to the root element. */
export const REVIEWS_OPTION_NAMES = [
  "projectId",
  "thread",
  "namespace",
  "url",
  "title",
  "token",
  "getToken",
  "tokenUrl",
  "sort",
  "headingLevel",
  "showTitle",
  "allowReplies",
  "baseUrl",
  "origin",
  "cdnBaseUrl",
  "messages",
  "icons",
  "classNames",
  "locale",
  "loading",
  "markdown",
  "mentions",
  "live",
  "onSignInRequest",
  "onReviewPosted",
  "onSummaryChange",
  "onSessionChange",
  "onCountChange",
  "onLoadError",
  "onError",
  "fetch",
  "WebSocket",
  "createUploadClient",
] as const;
