// Read-only HTML shared by the framework bindings and the light DOM of custom elements.
// Only static markup is trusted. Escape every value, including translated labels and URLs.
import type { WidgetComment } from "./comments/Api";
import {
  type CommentsMessages,
  formatCommentsMessage,
  resolveCommentsMessages,
} from "./comments/Messages";
import { escapeHtml } from "./EscapeHtml";
import { resolveMessages } from "./Messages";
import type { MediaPickerOptions } from "./picker/Widget";
import { getSpreadsheetPage, parseSpreadsheetText } from "./viewers/Spreadsheet";
import type { SpreadsheetViewerOptions } from "./viewers/ViewerAsset";
import { resolveViewerMessages } from "./viewers/ViewerMessages";
import { ViewerUrls } from "./viewers/ViewerUrls";

interface PublicComment extends Pick<WidgetComment, "id" | "body"> {
  author: { name: string };
  status: string;
  replies?: readonly PublicComment[];
}

/** A public first page, read without a commenter's session. */
export interface CommentsInitialPage {
  thread: { commentCount: number; status?: string };
  comments: readonly PublicComment[];
}

export function renderCommentsPreview(
  page: CommentsInitialPage,
  messages?: Partial<CommentsMessages>,
) {
  const m = resolveCommentsMessages(messages);
  const count = page.thread.commentCount;
  const heading =
    count === 1 ? m.commentCountOne : formatCommentsMessage(m.commentCount, { count });
  const list = (comments: readonly PublicComment[], depth: number): string => {
    const items = comments
      .map((comment) => {
        const visible =
          comment.body !== null && (comment.status === "published" || comment.status === "limited");
        const replies = comment.replies?.length ? list(comment.replies, depth + 1) : "";
        if (!visible && !replies) return "";
        const author = escapeHtml(
          visible
            ? comment.author.name
            : comment.status === "deleted"
              ? m.deletedPlaceholder
              : m.removedPlaceholder,
        );
        const body = visible
          ? `<p class="calmlens-comment__body">${escapeHtml(comment.body!)}</p>`
          : "";
        return `<li><article class="calmlens-comment" aria-label="${author}" data-comment-id="${escapeHtml(comment.id)}" data-status="${escapeHtml(comment.status)}"><header class="calmlens-comment__header"><span class="calmlens-comment__author">${author}</span></header>${body}</article>${replies}</li>`;
      })
      .join("");
    return items ? `<ol class="calmlens-comments__list" data-depth="${depth}">${items}</ol>` : "";
  };
  const top =
    page.thread.status === "closed"
      ? `<p class="calmlens-comments__notice">${escapeHtml(m.closed)}</p>`
      : `<div class="calmlens-comments__composer" aria-hidden="true"><div class="calmlens-comments__box"><textarea class="calmlens-comments__input" rows="3" placeholder="${escapeHtml(m.composerPlaceholder)}" aria-label="${escapeHtml(m.composerLabel)}" disabled tabindex="-1"></textarea><div class="calmlens-comments__footer"><div class="calmlens-comments__buttons"><span class="calmlens-button" data-variant="primary">${escapeHtml(m.post)}</span></div></div></div></div>`;
  return `<div class="calmlens-comments__content"><div class="calmlens-comments__header"><h2 class="calmlens-comments__title">${escapeHtml(heading)}</h2></div>${top}${list(page.comments, 0)}</div>`;
}

const status = (label: string) => `<p role="status">${escapeHtml(label)}</p>`;

export function renderPickerPreview({
  initialPage,
  messages,
}: Pick<MediaPickerOptions, "initialPage" | "messages">) {
  const m = resolveMessages(messages);
  if (!initialPage) return status(m.pickerLoading);
  const list = (label: string, entries: readonly { name: string }[]) =>
    entries.length
      ? `<ul aria-label="${escapeHtml(label)}">${entries.map((entry) => `<li>${escapeHtml(entry.name)}</li>`).join("")}</ul>`
      : "";
  return (
    list(m.pickerFolders, initialPage.folders) + list(m.pickerFiles, initialPage.items) ||
    status(m.pickerEmpty)
  );
}

/** The initial content of a standalone viewer or a text-based CalmLensAsset. */
export function renderViewerPreview(
  kind: "text" | "document" | "spreadsheet",
  options: SpreadsheetViewerOptions,
) {
  const { asset, label, text, getText, pageSize } = options;
  const m = resolveViewerMessages(options.messages);
  if (asset.availability && asset.availability !== "available") return "";
  if (kind === "document") {
    const urls = new ViewerUrls(options);
    const link = urls.url("rendered");
    if (!/^https?:\/\//i.test(link)) return "";
    const image = asset.content?.preview
      ? `<img src="${escapeHtml(urls.url("preview"))}" alt="${escapeHtml(label ?? asset.altText ?? "")}">`
      : "";
    return `${image}<a href="${escapeHtml(link)}">${escapeHtml(m.openDocument)}</a>`;
  }
  const extracted = asset.content?.extractedText;
  const content =
    text ?? (!getText && extracted?.type === "string" ? extracted.content : undefined);
  if (content === undefined) return status(m.loading);
  // Use the mounted viewer’s frame so its surface and minimum height survive hydration.
  if (kind === "text")
    return `<div class="calmlens-viewer__frame"><div class="calmlens-viewer__scroll" role="region" aria-label="${escapeHtml(label || m.textLabel)}"><pre class="calmlens-viewer__text" dir="auto">\n${escapeHtml(content)}</pre></div></div>`;
  const sheet = parseSpreadsheetText(content)[0];
  if (!sheet) return status(m.emptySheet);
  const { rows } = getSpreadsheetPage(
    sheet,
    0,
    pageSize && Number.isSafeInteger(pageSize) && pageSize > 0 ? pageSize : 100,
  );
  const columns = sheet.columns
    .map((col) => `<th scope="col">${escapeHtml(col.columnName)}</th>`)
    .join("");
  const body = rows
    .map((row) => {
      const cells = new Map(row.cells.map((cell) => [cell.column, cell.text]));
      return `<tr><th scope="row">${row.number}</th>${sheet.columns.map((col) => `<td>${escapeHtml(cells.get(col.column) ?? "")}</td>`).join("")}</tr>`;
    })
    .join("");
  const notes = sheet.notes.map((note) => `<p>${escapeHtml(note)}</p>`).join("");
  return `<div class="calmlens-viewer__scroll"><table><caption>${escapeHtml(sheet.name || label || m.spreadsheetLabel)}</caption><thead><tr><th></th>${columns}</tr></thead><tbody>${body}</tbody></table>${notes}</div>`;
}
