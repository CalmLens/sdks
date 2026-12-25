// Read-only HTML shared by the framework bindings and the light DOM of custom elements.
// Only static markup is trusted. Escape every value, including translated labels and URLs.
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

export { renderChatPreview } from "./chat/Preview";
export { type CommentsInitialPage, renderCommentsPreview } from "./comments/Preview";
export { type ReviewsInitialPage, renderReviewsPreview } from "./reviews/Preview";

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
  const submit = escapeHtml(options.submitLabel ?? m.submit);
  const value = escapeHtml(options.value ?? options.defaultValue ?? "");
  const attachments =
    options.attachments !== false
      ? `<div data-cl-part="composer-attachments"><span data-cl-button="bare" data-cl-part="composer-attach"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${escapeHtml(iconPath("attach", options.icons))}"/></svg></span></div>`
      : "";
  const cancel = options.cancelLabel
    ? `<span data-cl-button="outline">${escapeHtml(options.cancelLabel)}</span>`
    : "";
  return `<div data-cl-part="composer" aria-hidden="true"><div data-cl-part="composer-box"><textarea data-cl-part="composer-input" rows="${escapeHtml(String(rows))}" placeholder="${placeholder}" aria-label="${label}" disabled tabindex="-1">${value}</textarea><div data-cl-part="composer-footer">${attachments}<div data-cl-part="composer-buttons">${cancel}<span data-cl-button="primary">${submit}</span></div></div></div></div>`;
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
    return `<div data-cl-part="viewer-frame"><div data-cl-part="viewer-scroll" role="region" aria-label="${escapeHtml(label || m.textLabel)}"><pre data-cl-part="viewer-text" dir="auto">\n${escapeHtml(content)}</pre></div></div>`;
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
  return `<div data-cl-part="viewer-scroll"><table><caption>${escapeHtml(sheet.name || label || m.spreadsheetLabel)}</caption><thead><tr><th></th>${columns}</tr></thead><tbody>${body}</tbody></table>${notes}</div>`;
}
