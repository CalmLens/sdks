import {
  type CommentsApiOptions,
  getReviewSummaries,
  type RatingSummary,
  type WidgetPostPage,
} from "../comments/Api";
import { iconPath, type WidgetIcons } from "../Icons";
import { formatReviewsMessage, type ReviewsMessages, resolveReviewsMessages } from "./Messages";

/** The attribute naming each element's review thread key for `fillReviewSummaries`. */
export const REVIEW_SUMMARY_ATTRIBUTE = "data-calmlens-review-summary";

const formatAverage = (average: number): string =>
  average === 0
    ? "0"
    : Number.isInteger(average)
      ? `${average}.0`
      : String(Math.round(average * 10) / 10);

/**
 * Fills every element under `root` carrying `data-calmlens-review-summary="<thread key>"` with
 * an accessible star rating, average score and count (default namespace `"reviews"`).
 */
export const fillReviewSummaries = async (
  options: CommentsApiOptions & {
    root?: ParentNode;
    messages?: Partial<ReviewsMessages>;
    icons?: WidgetIcons;
  },
): Promise<Record<string, RatingSummary>> => {
  const root = options.root ?? document;
  const elements = [...root.querySelectorAll<HTMLElement>(`[${REVIEW_SUMMARY_ATTRIBUTE}]`)];
  const threads = elements
    .map((element) => element.getAttribute(REVIEW_SUMMARY_ATTRIBUTE) ?? "")
    .filter(Boolean);
  if (!threads.length) return {};
  const summaries = await getReviewSummaries({
    ...options,
    namespace: options.namespace ?? "reviews",
    threads,
  });
  const m = resolveReviewsMessages(options.messages);
  const starD = iconPath("star", options.icons);
  const starFilledD = iconPath("starFilled", options.icons);

  for (const element of elements) {
    const key = element.getAttribute(REVIEW_SUMMARY_ATTRIBUTE) ?? "";
    const summary = summaries[key];
    if (!summary) continue;
    element.textContent = "";
    const stars = document.createElement("span");
    stars.setAttribute("data-cl-part", "reviews-stars");
    stars.setAttribute("role", "img");
    stars.setAttribute(
      "aria-label",
      summary.count > 0
        ? formatReviewsMessage(m.ratingValueLabel, { rating: formatAverage(summary.average) })
        : m.noRatings,
    );
    const filledCount = Math.round(summary.average);
    for (let i = 1; i <= 5; i++) {
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("data-cl-part", "reviews-star");
      if (i <= filledCount) svg.setAttribute("data-cl-filled", "");
      svg.setAttribute("width", "14");
      svg.setAttribute("height", "14");
      svg.setAttribute("viewBox", "0 0 24 24");
      svg.setAttribute("fill", "none");
      svg.setAttribute("stroke", "currentColor");
      svg.setAttribute("stroke-width", "2");
      svg.setAttribute("stroke-linecap", "round");
      svg.setAttribute("stroke-linejoin", "round");
      svg.setAttribute("aria-hidden", "true");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", i <= filledCount ? starFilledD : starD);
      svg.append(path);
      stars.append(svg);
    }
    element.append(stars);

    const text = document.createElement("span");
    text.setAttribute("data-cl-part", "reviews-count");
    text.textContent =
      summary.count === 0 ? m.noRatings : `${formatAverage(summary.average)} (${summary.count})`;
    element.append(text);
  }
  return summaries;
};

/**
 * Builds a Schema.org `AggregateRating` object (plus optional host item fields) suitable for
 * `<script type="application/ld+json">` from a loaded `WidgetPostPage` or `RatingSummary`.
 * Returns `null` when there are no ratings yet (Schema.org requires `ratingCount >= 1`).
 */
export function reviewsJsonLd(
  source: Pick<WidgetPostPage, "thread"> | RatingSummary,
  item?: { type?: string; name?: string; url?: string },
): Record<string, unknown> | null {
  const summary = "thread" in source ? source.thread.ratingSummary : source;
  if (!summary || summary.count < 1) return null;
  const aggregateRating = {
    "@type": "AggregateRating",
    ratingValue: summary.average,
    reviewCount: summary.count,
    bestRating: 5,
    worstRating: 1,
  };
  if (!item) return { "@context": "https://schema.org", ...aggregateRating };
  return {
    "@context": "https://schema.org",
    "@type": item.type ?? "Product",
    ...(item.name ? { name: item.name } : {}),
    ...(item.url ? { url: item.url } : {}),
    aggregateRating,
  };
}
