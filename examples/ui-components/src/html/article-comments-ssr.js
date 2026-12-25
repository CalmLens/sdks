import { renderCommentsPreview } from "calmlens/elements";

// Render the anonymous first page on the server; the elements script upgrades it in the browser.
export function renderArticleCommentsHtml({ projectId, thread, initialPage }) {
  return `<calmlens-comments project-id="${projectId}" thread="${thread}" sort="newest">${renderCommentsPreview(initialPage)}</calmlens-comments>`;
}
