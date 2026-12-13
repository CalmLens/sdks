// Read-only HTML shared by the framework bindings and the light DOM of custom elements.
// Only static markup is trusted. Escape every value, including translated labels and URLs.
import type { WidgetPost } from "./comments/Api";
import {
  type CommentsMessages,
  formatCommentsMessage,
  resolveCommentsMessages,
} from "./comments/Messages";
import { resolveComposerMessages } from "./composer/Messages";
import type { ComposerOptions } from "./composer/Widget";
import { escapeHtml } from "./EscapeHtml";
import { iconPath } from "./Icons";
import { resolveMessages } from "./Messages";
import type { MediaPickerOptions } from "./picker/Widget";
import { getSpreadsheetPage, parseSpreadsheetText } from "./viewers/Spreadsheet";
import type { SpreadsheetViewerOptions } from "./viewers/ViewerAsset";
import { resolveViewerMessages } from "./viewers/ViewerMessages";
import { ViewerUrls } from "./viewers/ViewerUrls";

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

export function renderComposerPreview(
  options: Pick<
    ComposerOptions,
    | "label"
    | "placeholder"
    | "rows"
    | "submitLabel"
    | "cancelLabel"
    | "messages"
    | "value"
    | "defaultValue"
    | "attachments"
    | "icons"
  > = {},
) {
  const m = resolveComposerMessages(options.messages);
  const label = escapeHtml(options.label ?? m.label);
  const placeholder = escapeHtml(options.placeholder ?? m.placeholder);
  const rows = options.rows ?? 3;
  const rowStyle =
    rows !== 2 ? ` style="--calmlens-composer-rows:${escapeHtml(String(rows))}"` : "";
  const submit = escapeHtml(options.submitLabel ?? m.submit);
  const value = escapeHtml(options.value ?? options.defaultValue ?? "");
  const attachments =
    options.attachments !== false
      ? `<div class="calmlens-composer__attachments"><span class="calmlens-button calmlens-composer__action calmlens-composer__attach" data-variant="bare"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${escapeHtml(iconPath("attach", options.icons))}"/></svg></span></div>`
      : "";
  const cancel = options.cancelLabel
    ? `<span class="calmlens-button" data-variant="outline">${escapeHtml(options.cancelLabel)}</span>`
    : "";
  return `<div class="calmlens-composer" aria-hidden="true"><div class="calmlens-composer__box"><textarea class="calmlens-composer__input" rows="${escapeHtml(String(rows))}"${rowStyle} placeholder="${placeholder}" aria-label="${label}" disabled tabindex="-1">${value}</textarea><div class="calmlens-composer__footer">${attachments}<div class="calmlens-composer__buttons">${cancel}<span class="calmlens-button" data-variant="primary">${submit}</span></div></div></div></div>`;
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
        const body = visible
          ? `<p class="calmlens-comment__body">${escapeHtml(post.body!)}</p>`
          : "";
        return `<li><article class="calmlens-comment" aria-label="${author}" data-comment-id="${escapeHtml(post.id)}" data-status="${escapeHtml(post.status)}"><header class="calmlens-comment__header"><span class="calmlens-comment__author">${author}</span></header>${body}</article>${replies}</li>`;
      })
      .join("");
    return items ? `<ol class="calmlens-comments__list" data-depth="${depth}">${items}</ol>` : "";
  };
  const top =
    page.thread.status === "closed"
      ? `<p class="calmlens-comments__notice">${escapeHtml(m.closed)}</p>`
      : `<div class="calmlens-comments__composer" aria-hidden="true"><div class="calmlens-comments__box"><textarea class="calmlens-comments__input" rows="3" placeholder="${escapeHtml(m.composerPlaceholder)}" aria-label="${escapeHtml(m.composerLabel)}" disabled tabindex="-1"></textarea><div class="calmlens-comments__footer"><div class="calmlens-comments__buttons"><span class="calmlens-button" data-variant="primary">${escapeHtml(m.post)}</span></div></div></div></div>`;
  return `<div class="calmlens-comments__content"><div class="calmlens-comments__header"><h2 class="calmlens-comments__title">${escapeHtml(heading)}</h2></div>${top}${list(page.posts, 0)}</div>`;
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
