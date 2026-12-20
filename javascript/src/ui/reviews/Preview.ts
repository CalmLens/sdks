// Read-only HTML preview for CalmLens Reviews; no browser runtime or API access required.
// Only static markup is trusted. Escape every value, including translated labels.
import type { RatingSummary, WidgetPost } from "../comments/Api";
import { escapeHtml } from "../EscapeHtml";
import { iconPath, type WidgetIcons } from "../Icons";
import { formatReviewsMessage, type ReviewsMessages, resolveReviewsMessages } from "./Messages";

interface PublicReview extends Pick<WidgetPost, "id" | "body" | "title" | "rating" | "verified"> {
  author: { name: string };
  status: string;
}

/** A public first page of reviews, fetched without an author's session. */
export interface ReviewsInitialPage {
  thread: { postCount: number; status?: string; ratingSummary: RatingSummary };
  posts: readonly PublicReview[];
}

const formatAvg = (avg: number) =>
  avg === 0 ? "0" : Number.isInteger(avg) ? `${avg}.0` : String(Math.round(avg * 10) / 10);

const renderStars = (rating: number, label: string, icons?: WidgetIcons): string => {
  const filled = Math.round(rating);
  const starD = escapeHtml(iconPath("star", icons));
  const filledD = escapeHtml(iconPath("starFilled", icons));
  const svgs = Array.from({ length: 5 }, (_, idx) => {
    const isFilled = idx + 1 <= filled;
    return `<svg data-cl-part="reviews-star"${isFilled ? " data-cl-filled" : ""} width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${isFilled ? filledD : starD}"/></svg>`;
  }).join("");
  return `<span data-cl-part="reviews-stars" role="img" aria-label="${escapeHtml(label)}">${svgs}</span>`;
};

export function renderReviewsPreview(
  page: ReviewsInitialPage,
  messages?: Partial<ReviewsMessages>,
  icons?: WidgetIcons,
): string {
  const m = resolveReviewsMessages(messages);
  const summary = page.thread.ratingSummary;
  const countText =
    summary.count === 1
      ? formatReviewsMessage(m.reviewCountOne, { count: summary.count })
      : formatReviewsMessage(m.reviewCount, { count: summary.count });
  const ratingLabel =
    summary.count > 0
      ? formatReviewsMessage(m.ratingValueLabel, { rating: formatAvg(summary.average) })
      : m.noRatings;
  const verifiedD = escapeHtml(iconPath("verified", icons));

  const items = page.posts
    .filter(
      (post) => post.body !== null && (post.status === "published" || post.status === "limited"),
    )
    .map((post) => {
      const author = escapeHtml(post.author.name);
      const stars =
        post.rating !== null
          ? renderStars(
              post.rating,
              formatReviewsMessage(m.ratingValueLabel, { rating: post.rating }),
              icons,
            )
          : "";
      const verified = post.verified
        ? `<span data-cl-part="review-verified"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${verifiedD}"/></svg>${escapeHtml(m.verified)}</span>`
        : "";
      const title = post.title
        ? `<h3 data-cl-part="review-title">${escapeHtml(post.title)}</h3>`
        : "";
      const body = `<p data-cl-part="review-body">${escapeHtml(post.body!)}</p>`;
      return `<li><article data-cl-part="review" aria-label="${author}" data-cl-review-id="${escapeHtml(post.id)}"><header data-cl-part="review-head">${stars}<span data-cl-part="review-author">${author}</span>${verified}</header>${title}${body}</article></li>`;
    })
    .join("");

  const list = items
    ? `<ol data-cl-part="reviews-list">${items}</ol>`
    : `<p data-cl-part="reviews-notice">${escapeHtml(m.empty)}</p>`;

  return `<div data-cl-part="reviews-content"><div data-cl-part="reviews-header"><div data-cl-part="reviews-summary"><h2 data-cl-part="reviews-title">${escapeHtml(m.title)}</h2><div data-cl-part="reviews-score-row"><span data-cl-part="reviews-average">${escapeHtml(formatAvg(summary.average))}</span>${renderStars(summary.average, ratingLabel, icons)}</div><p data-cl-part="reviews-count">${escapeHtml(countText)}</p></div></div>${list}</div>`;
}
