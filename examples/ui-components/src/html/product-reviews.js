// Defines <calmlens-reviews>. With no build step, load reviews.js and reviews.css from the CDN
// and write <calmlens-reviews project-id="…" thread="…" url="…" page-title="…"> in your HTML.
import "calmlens/elements";

export function mountProductReviews(container, { product, getToken, onReviewPosted }) {
  const reviews = document.createElement("calmlens-reviews");
  reviews.setAttribute("project-id", "proj_7Hq2Vn9Lx4Rt6Bp3Kw8M");
  reviews.setAttribute("thread", product.id);
  reviews.setAttribute("url", product.url);
  reviews.setAttribute("page-title", product.name);
  reviews.setAttribute("sort", "newest");
  reviews.getToken = getToken;
  reviews.addEventListener("calmlens-review-posted", (event) => onReviewPosted(event.detail));
  container.replaceChildren(reviews);
}
