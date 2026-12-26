// Read-only HTML preview for CalmLens Reviews; no browser runtime or API access required.
import type { RatingSummary, WidgetPost, WidgetPostPage } from "../comments/Api";
import type { WidgetIcons } from "../Icons";
import type { ReviewsMessages } from "./Messages";
import { type ReviewsWidgetOptions, reviewsPreviewHtml } from "./Widget";

interface PublicReview
  extends Partial<
      Omit<
        WidgetPost,
        "id" | "body" | "title" | "rating" | "verified" | "author" | "status" | "replies"
      >
    >,
    Pick<WidgetPost, "id" | "body" | "title" | "rating" | "verified"> {
  author: { name: string; avatarUrl?: string | null };
  status: string;
  replies?: readonly (Partial<Omit<WidgetPost, "author" | "status">> & {
    author: { name: string };
    status?: string;
  })[];
}

/** A public first page of reviews, fetched without an author's session. */
export interface ReviewsInitialPage {
  thread: {
    postCount: number;
    status?: string;
    ratingSummary: RatingSummary;
    settings?: Partial<WidgetPostPage["thread"]["settings"]>;
  };
  posts: readonly PublicReview[];
  nextCursor?: string | null;
}

/** The options that change how the first page looks. */
export type ReviewsPreviewOptions = Pick<
  Partial<ReviewsWidgetOptions>,
  "sort" | "headingLevel" | "showTitle" | "allowReplies" | "token"
>;

/** A first page of reviews, or without one, that it's loading. */
export const renderReviewsPreview = (
  page: ReviewsInitialPage | undefined,
  messages?: Partial<ReviewsMessages>,
  icons?: WidgetIcons,
  options: ReviewsPreviewOptions = {},
): string => reviewsPreviewHtml({ projectId: "", thread: "", ...options, messages, icons }, page);
