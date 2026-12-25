// Defines <calmlens-comments>. With no build step, load comments.js and comments.css from the CDN
// and write <calmlens-comments project-id="…" thread="…" url="…" page-title="…"> in your HTML.
import "calmlens/elements";

export function mountArticleComments(container, { article, onCountChange }) {
  const comments = document.createElement("calmlens-comments");
  comments.setAttribute("project-id", "proj_7Hq2Vn9Lx4Rt6Bp3Kw8M");
  comments.setAttribute("thread", article.id);
  comments.setAttribute("url", article.url);
  comments.setAttribute("page-title", article.title);
  if (onCountChange) {
    comments.addEventListener("calmlens-count-change", (event) => onCountChange(event.detail));
  }
  container.replaceChildren(comments);
}
