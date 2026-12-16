import { widgetButton } from "../Button";
import { el } from "../Dom";
import { getSpreadsheetPage, parseSpreadsheetText, type SpreadsheetSheet } from "./Spreadsheet";
import type {
  SpreadsheetViewerOptions,
  TextViewerOptions,
  ViewerOptions,
  ViewerTextOptions,
} from "./ViewerAsset";
import { type AssetViewer, ViewerBase, viewerId } from "./ViewerBase";
import { formatViewerMessage } from "./ViewerMessages";
import {
  DEFAULT_MAX_TEXT_BYTES,
  fetchViewerTextWithLimit,
  ViewerResourceError,
  type ViewerUrls,
} from "./ViewerUrls";

const shouldFallbackToOriginal = (status: number, code?: string) =>
  status === 404 || (status === 403 && code === "signed-url/not-granted");

interface InFlightTextRead {
  promise: Promise<string>;
  abort: AbortController;
  waiters: number;
  aborted: boolean;
}

const inFlightTextReads = new WeakMap<
  NonNullable<ViewerTextOptions["getText"]>,
  Map<string, InFlightTextRead>
>();

/**
 * Calls `getText(signal)` once per active in-flight read and defers aborting across a synchronous
 * unmount/remount (such as React `<StrictMode>`) so duplicate fetches are avoided.
 */
const callGetText = (
  getText: NonNullable<ViewerTextOptions["getText"]>,
  assetKey: string,
  signal: AbortSignal,
): Promise<string> => {
  if (signal.aborted) {
    return Promise.reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
  }
  let byAsset = inFlightTextReads.get(getText);
  if (!byAsset) {
    byAsset = new Map();
    inFlightTextReads.set(getText, byAsset);
  }
  let entry = byAsset.get(assetKey);
  if (entry && !entry.aborted) {
    entry.waiters += 1;
  } else {
    const abort = new AbortController();
    let promise: Promise<string>;
    try {
      promise = Promise.resolve(getText(abort.signal));
    } catch (error) {
      promise = Promise.reject(error);
    }
    entry = { promise, abort, waiters: 1, aborted: false };
    byAsset.set(assetKey, entry);
    const currentEntry = entry;
    void promise
      .finally(() => {
        if (byAsset?.get(assetKey) === currentEntry) byAsset.delete(assetKey);
      })
      .catch(() => {});
  }

  const current = entry;
  return new Promise<string>((resolve, reject) => {
    const onAbort = () => {
      current.waiters -= 1;
      if (current.waiters <= 0) {
        queueMicrotask(() => {
          if (current.waiters <= 0 && !current.aborted) {
            current.aborted = true;
            if (byAsset?.get(assetKey) === current) byAsset.delete(assetKey);
            current.abort.abort();
          }
        });
      }
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    };
    signal.addEventListener("abort", onAbort, { once: true });
    current.promise.then(
      (value) => {
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        signal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
};

/**
 * The text to show: `text`, then `getText`, then the inline `content.extractedText`, then a text
 * asset's `rendered` file (falling back to `original` when `rendered` is not granted or missing,
 * capped at 2 MiB via streaming read).
 */
const readText = async (
  { asset, text, getText, viewerClaims }: ViewerOptions & ViewerTextOptions,
  urls: ViewerUrls,
  signal: AbortSignal,
): Promise<{ text: string; truncated: boolean }> => {
  if (text !== undefined) {
    return { text, truncated: false };
  }
  if (getText) {
    const assetKey = JSON.stringify([asset.projectId ?? null, asset.id, viewerClaims ?? null]);
    return { text: await callGetText(getText, assetKey, signal), truncated: false };
  }
  const extracted = asset.content?.extractedText;
  if (extracted?.type === "string") return { text: extracted.content, truncated: false };
  if (asset.type === "plaintext-document") {
    try {
      return await fetchViewerTextWithLimit(urls, "rendered", signal, DEFAULT_MAX_TEXT_BYTES, {
        fallbackOn: shouldFallbackToOriginal,
      });
    } catch (error) {
      if (
        error instanceof ViewerResourceError &&
        error.status !== undefined &&
        shouldFallbackToOriginal(error.status, error.code)
      ) {
        return await fetchViewerTextWithLimit(urls, "original", signal, DEFAULT_MAX_TEXT_BYTES);
      }
      throw error;
    }
  }
  throw new Error("The asset has no text to show");
};

const describeText = ({ asset }: ViewerOptions & ViewerTextOptions) => [asset.type];
const describeTextRefs = ({ asset, text }: ViewerOptions & ViewerTextOptions) => [
  asset.content?.extractedText,
  text,
];

/**
 * Shows text, such as a text asset's: always as text, never as markup, wrapped to the element's
 * width in a focusable region that scrolls.
 */
class TextViewer extends ViewerBase<TextViewerOptions> {
  constructor(root: HTMLElement) {
    super(root, "text");
  }

  protected describe(options: TextViewerOptions) {
    return describeText(options);
  }

  protected override describeRefs(options: TextViewerOptions) {
    return describeTextRefs(options);
  }

  protected async load(signal: AbortSignal) {
    this.frame.replaceChildren(this.loadingNotice());
    const { text, truncated } = await readText(this.options, this.urls, signal);
    if (signal.aborted) return;
    const content = el("pre", { "data-cl-part": "viewer-text", dir: "auto" });
    // Text nodes keep markup inert: nothing in the text is ever parsed as HTML.
    content.textContent = text;
    this.frame.replaceChildren(
      el(
        "div",
        {
          "data-cl-part": "viewer-scroll",
          role: "region",
          "aria-label": this.options.label || this.messages.textLabel,
          tabindex: 0,
        },
        [
          truncated && el("p", { "data-cl-part": "viewer-notice" }, [this.messages.textTruncated]),
          content,
        ],
      ),
    );
    this.state = "loaded";
  }

  protected fail() {
    this.state = "error";
    this.frame.replaceChildren(this.notice(this.messages.textFailed));
  }
}

/**
 * Shows a spreadsheet's sheets, read from the text CalmLens extracts: a tab per sheet and a table
 * of its cells, a page of rows at a time. Cell text is always shown as text.
 */
class SpreadsheetViewer extends ViewerBase<SpreadsheetViewerOptions> {
  #sheets: SpreadsheetSheet[] = [];
  #selected = 0;
  /** The page each sheet shows, by sheet index. */
  #pages: number[] = [];
  #panel?: HTMLElement;
  #tabs: HTMLButtonElement[] = [];

  constructor(root: HTMLElement) {
    super(root, "spreadsheet");
  }

  protected describe(options: SpreadsheetViewerOptions) {
    return [...describeText(options), options.pageSize];
  }

  protected override describeRefs(options: SpreadsheetViewerOptions) {
    return describeTextRefs(options);
  }

  get #pageSize() {
    const size = this.options.pageSize;
    return size && Number.isSafeInteger(size) && size > 0 ? size : 100;
  }

  protected async load(signal: AbortSignal) {
    this.frame.replaceChildren(this.loadingNotice());
    const { text } = await readText(this.options, this.urls, signal);
    if (signal.aborted) return;
    this.#sheets = parseSpreadsheetText(text);
    this.#selected = 0;
    this.#pages = this.#sheets.map(() => 0);
    if (!this.#sheets.length)
      this.#sheets = [{ name: "", hidden: false, rows: [], columns: [], notes: [] }];
    const hasTabs = this.#sheets.length > 1;
    const tablist = el("div", {
      "data-cl-part": "viewer-tabs",
      role: "tablist",
      "aria-label": this.messages.sheets,
    });
    const panelId = viewerId("sheet");
    this.#tabs = hasTabs
      ? this.#sheets.map((sheet, index) => {
          const tab = el(
            "button",
            {
              type: "button",
              role: "tab",
              id: viewerId("sheet-tab"),
              "aria-controls": panelId,
              "data-cl-part": "viewer-tab",
              "data-cl-hidden": sheet.hidden,
            },
            [
              sheet.hidden
                ? formatViewerMessage(this.messages.hiddenSheet, { name: sheet.name })
                : sheet.name || String(index + 1),
            ],
          );
          tab.addEventListener("click", () => this.#select(index));
          tab.addEventListener("keydown", (event) => this.#onTabKey(event, index));
          return tab;
        })
      : [];
    if (hasTabs) tablist.append(...this.#tabs);
    this.#panel = el("div", {
      "data-cl-part": "viewer-panel",
      role: "tabpanel",
      id: panelId,
      tabindex: 0,
    });
    const label = this.options.label || this.messages.spreadsheetLabel;
    this.frame.replaceChildren(
      el("div", { "data-cl-part": "viewer-sheets", role: "group", "aria-label": label }, [
        // One sheet needs no tabs to choose it.
        hasTabs && tablist,
        this.#panel,
      ]),
    );
    this.#select(0);
    this.state = "loaded";
  }

  #onTabKey(event: KeyboardEvent, index: number) {
    const last = this.#tabs.length - 1;
    const target =
      event.key === "ArrowRight"
        ? index === last
          ? 0
          : index + 1
        : event.key === "ArrowLeft"
          ? index === 0
            ? last
            : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : undefined;
    if (target === undefined) return;
    event.preventDefault();
    this.#select(target);
    this.#tabs[target]?.focus();
  }

  #select(index: number) {
    this.#selected = index;
    this.#tabs.forEach((tab, tabIndex) => {
      tab.setAttribute("aria-selected", String(tabIndex === index));
      tab.tabIndex = tabIndex === index ? 0 : -1;
    });
    const tab = this.#tabs[index];
    if (tab) {
      this.#panel?.removeAttribute("aria-label");
      this.#panel?.setAttribute("aria-labelledby", tab.id);
    } else {
      this.#panel?.removeAttribute("aria-labelledby");
      this.#panel?.setAttribute(
        "aria-label",
        this.#sheets[index]?.name || this.messages.spreadsheetLabel,
      );
    }
    this.#renderSheet();
  }

  #renderSheet() {
    const panel = this.#panel;
    const sheet = this.#sheets[this.#selected];
    if (!panel || !sheet) return;
    const { messages } = this;
    const page = getSpreadsheetPage(sheet, this.#pages[this.#selected] ?? 0, this.#pageSize);
    const children: (Node | undefined)[] = [];
    if (sheet.rows.length) {
      const header = el("tr", {}, [
        el("td", { "data-cl-part": "viewer-corner" }),
        ...sheet.columns.map(({ columnName, hidden }) =>
          el("th", { scope: "col", "data-cl-hidden": hidden }, [
            columnName,
            hidden && el("span", { "data-cl-part": "viewer-tag" }, [messages.hidden]),
          ]),
        ),
      ]);
      const body = page.rows.map((row) => {
        const cells = new Map(row.cells.map((cell) => [cell.column, cell.text]));
        return el("tr", { "data-cl-hidden": row.hidden }, [
          el("th", { scope: "row", "data-cl-hidden": row.hidden }, [
            String(row.number),
            row.hidden && el("span", { "data-cl-part": "viewer-tag" }, [messages.hidden]),
          ]),
          ...sheet.columns.map(({ column }) => {
            const cell = el("td");
            // Cell text is set as text, so markup in a cell is shown, never parsed.
            cell.textContent = cells.get(column) ?? "";
            return cell;
          }),
        ]);
      });
      children.push(
        el("div", { "data-cl-part": "viewer-table" }, [
          el("table", {}, [el("thead", {}, [header]), el("tbody", {}, body)]),
        ]),
      );
    } else {
      children.push(el("p", { "data-cl-part": "viewer-empty" }, [messages.emptySheet]));
    }
    if (page.pages > 1) {
      const pageIndex = Math.min(this.#pages[this.#selected] ?? 0, page.pages - 1);
      const go = (offset: number) => {
        this.#pages[this.#selected] = pageIndex + offset;
        this.#renderSheet();
        // Keep focus on the clicked pager unless reaching a boundary disabled it; then fall back to
        // its enabled sibling (or the panel) so focus is never sent to a disabled button.
        const primary = panel.querySelector<HTMLButtonElement>(
          `[data-cl-pager="${offset < 0 ? "previous" : "next"}"]`,
        );
        if (primary && !primary.disabled) {
          primary.focus();
          return;
        }
        const sibling = panel.querySelector<HTMLButtonElement>(
          `[data-cl-pager="${offset < 0 ? "next" : "previous"}"]`,
        );
        (sibling && !sibling.disabled ? sibling : panel).focus();
      };
      const previous = el(
        "button",
        {
          ...widgetButton(),
          "data-cl-pager": "previous",
          disabled: pageIndex === 0,
        },
        [messages.previousRows],
      );
      const next = el(
        "button",
        {
          ...widgetButton(),
          "data-cl-pager": "next",
          disabled: pageIndex === page.pages - 1,
        },
        [messages.nextRows],
      );
      previous.addEventListener("click", () => go(-1));
      next.addEventListener("click", () => go(1));
      children.push(
        el("div", { "data-cl-part": "viewer-pager" }, [
          previous,
          el("p", { role: "status" }, [
            formatViewerMessage(messages.rowRange, {
              from: page.from,
              to: page.to,
              count: sheet.rows.length,
            }),
          ]),
          next,
        ]),
      );
    }
    if (sheet.notes.length) {
      const notes = el("ul");
      for (const note of sheet.notes) {
        const item = el("li");
        item.textContent = note;
        notes.append(item);
      }
      children.push(
        el("section", { "data-cl-part": "viewer-notes", "aria-label": messages.sheetNotes }, [
          notes,
        ]),
      );
    }
    panel.replaceChildren(...children.filter((node) => node !== undefined));
  }

  protected fail() {
    this.state = "error";
    this.frame.replaceChildren(this.notice(this.messages.spreadsheetFailed));
  }
}

/** Shows text in `root`. */
export const createTextViewer = (
  root: HTMLElement,
  options: TextViewerOptions,
): AssetViewer<TextViewerOptions> => {
  const viewer = new TextViewer(root);
  viewer.update(options);
  return viewer;
};

/** Shows a spreadsheet's sheets in `root`. */
export const createSpreadsheetViewer = (
  root: HTMLElement,
  options: SpreadsheetViewerOptions,
): AssetViewer<SpreadsheetViewerOptions> => {
  const viewer = new SpreadsheetViewer(root);
  viewer.update(options);
  return viewer;
};
