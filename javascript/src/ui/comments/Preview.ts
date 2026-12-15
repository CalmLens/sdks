// Read-only HTML preview for CalmLens Comments; no browser runtime or API access required.
// Only static markup is trusted. Escape every value, including translated labels and URLs.
import { escapeHtml } from "../EscapeHtml";
import type { WidgetPost } from "./Api";
import { type CommentsMessages, formatCommentsMessage, resolveCommentsMessages } from "./Messages";

interface PublicPost extends Pick<WidgetPost, "id" | "body"> {
  author: { name: string };
  status: string;
  replies?: readonly PublicPost[];
}

/** A public first page, read without an author's session. */
export interface CommentsInitialPage {
  thread: { postCount: number; status?: string };
  posts: readonly PublicPost[];
}

export function renderCommentsPreview(
  page: CommentsInitialPage,
  messages?: Partial<CommentsMessages>,
) {
  const m = resolveCommentsMessages(messages);
  const count = page.thread.postCount;
  const heading =
    count === 1 ? m.commentCountOne : formatCommentsMessage(m.commentCount, { count });
  const list = (posts: readonly PublicPost[], depth: number): string => {
    const items = posts
      .map((post) => {
        const visible =
          post.body !== null && (post.status === "published" || post.status === "limited");
        const replies = post.replies?.length ? list(post.replies, depth + 1) : "";
        if (!visible && !replies) return "";
        const author = escapeHtml(
          visible
            ? post.author.name
            : post.status === "deleted"
              ? m.deletedPlaceholder
              : m.removedPlaceholder,
        );
        const body = visible ? `<p data-cl-part="comment-body">${escapeHtml(post.body!)}</p>` : "";
        return `<li><article data-cl-part="comment" aria-label="${author}" data-cl-comment-id="${escapeHtml(post.id)}" data-cl-status="${escapeHtml(post.status)}"><header data-cl-part="comment-header"><span data-cl-part="comment-author">${author}</span></header>${body}</article>${replies}</li>`;
      })
      .join("");
    return items ? `<ol data-cl-part="comments-list" data-cl-depth="${depth}">${items}</ol>` : "";
  };
  const top =
    page.thread.status === "closed"
      ? `<p data-cl-part="comments-notice">${escapeHtml(m.closed)}</p>`
      : `<div data-cl-part="composer" aria-hidden="true"><div data-cl-part="composer-box"><textarea data-cl-part="composer-input" rows="3" placeholder="${escapeHtml(m.composerPlaceholder)}" aria-label="${escapeHtml(m.composerLabel)}" disabled tabindex="-1"></textarea><div data-cl-part="composer-footer"><div data-cl-part="composer-buttons"><span data-cl-button="primary">${escapeHtml(m.post)}</span></div></div></div></div>`;
  return `<div data-cl-part="comments-content"><div data-cl-part="comments-header"><h2 data-cl-part="comments-title">${escapeHtml(heading)}</h2></div>${top}${list(page.posts, 0)}</div>`;
}
