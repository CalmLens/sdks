// What the text and spreadsheet viewers show, for a page or for a server's HTML.
import { widgetButton } from "../Button";
import type { Child, Draw } from "../Dom";
import { SPINNER_PART, type WidgetIcons } from "../Icons";
import { NOTICE_ROLES, type NoticeTone } from "../Notice";
import { getSpreadsheetPage, parseSpreadsheetText, type SpreadsheetSheet } from "./Spreadsheet";
import { formatViewerMessage, type ViewerMessages } from "./ViewerMessages";

/** A notice in place of the content, as `noticeTemplate` shows it in the other widgets. */
const drawNotice = (
  { el }: Draw,
  part: string,
  tone: NoticeTone,
  message: Child,
  children: Child[],
) =>
  el("div", { "data-cl-part": part, "data-cl-notice": tone, role: NOTICE_ROLES[tone] }, [
    message,
    ...children,
  ]);

export const drawError = (draw: Draw, message: string, ...children: Child[]) =>
  drawNotice(draw, "viewer-notice", "error", draw.el("p", {}, [message]), children);

/** The notice until the content arrives. */
export const drawLoading = (
  draw: Draw,
  message: string,
  icons?: WidgetIcons,
  ...children: Child[]
) => {
  const spinner = draw.icon("spinner", icons);
  spinner.setAttribute("data-cl-part", SPINNER_PART);
  const loading = draw.el("span", { "data-cl-part": "loading" }, [
    spinner,
    draw.el("span", {}, [message]),
  ]);
  return drawNotice(draw, "viewer-notice", "loading", loading, children);
};

export const drawText = (
  { el }: Draw,
  { text, truncated, label }: { text: string; truncated?: boolean; label?: string },
  messages: ViewerMessages,
) =>
  el(
    "div",
    {
      "data-cl-part": "viewer-scroll",
      role: "region",
      "aria-label": label || messages.textLabel,
      tabindex: 0,
    },
    [
      truncated && el("p", { "data-cl-part": "viewer-notice" }, [messages.textTruncated]),
      // Text nodes keep markup inert: nothing in the text is ever parsed as HTML.
      el("pre", { "data-cl-part": "viewer-text", dir: "auto" }, [text]),
    ],
  );

/** A spreadsheet's sheets, with an empty one when it has none. */
export const readSheets = (text: string): SpreadsheetSheet[] => {
  const sheets = parseSpreadsheetText(text);
  return sheets.length ? sheets : [{ name: "", hidden: false, rows: [], columns: [], notes: [] }];
};

/** The rows a page shows, from the `pageSize` option. */
export const rowsPerPage = (size: number | undefined) =>
  size && Number.isSafeInteger(size) && size > 0 ? size : 100;

/** The tabs, when there's more than one sheet, and the first sheet's panel. */
export const drawSheets = (
  { el }: Draw,
  sheets: readonly SpreadsheetSheet[],
  id: (name: string) => string,
  label: string | undefined,
  messages: ViewerMessages,
  panelContent: Child[] = [],
) => {
  const panelId = id("sheet");
  const hasTabs = sheets.length > 1;
  const tabIds = hasTabs ? sheets.map(() => id("sheet-tab")) : [];
  const tabs = tabIds.map((tabId, index) => {
    const { name, hidden } = sheets[index]!;
    return el(
      "button",
      {
        type: "button",
        role: "tab",
        id: tabId,
        "aria-controls": panelId,
        "data-cl-part": "viewer-tab",
        "data-cl-hidden": hidden,
        "aria-selected": String(index === 0),
        tabindex: index === 0 ? 0 : -1,
      },
      [hidden ? formatViewerMessage(messages.hiddenSheet, { name }) : name || String(index + 1)],
    );
  });
  const panel = el(
    "div",
    {
      "data-cl-part": "viewer-panel",
      role: "tabpanel",
      id: panelId,
      tabindex: 0,
      "aria-labelledby": tabIds[0],
      "aria-label": hasTabs ? undefined : sheets[0]?.name || messages.spreadsheetLabel,
    },
    panelContent,
  );
  const root = el(
    "div",
    {
      "data-cl-part": "viewer-sheets",
      role: "group",
      "aria-label": label || messages.spreadsheetLabel,
    },
    [
      // One sheet needs no tabs to choose it.
      hasTabs &&
        el(
          "div",
          { "data-cl-part": "viewer-tabs", role: "tablist", "aria-label": messages.sheets },
          tabs,
        ),
      panel,
    ],
  );
  return { root, panel, tabs };
};

/** One page of a sheet: its table, its pager when there's more, and its notes. */
export const drawSheet = (
  draw: Draw,
  sheet: SpreadsheetSheet,
  pageIndex: number,
  pageSize: number,
  messages: ViewerMessages,
): HTMLElement[] => {
  const { el } = draw;
  const page = getSpreadsheetPage(sheet, pageIndex, pageSize);
  const tag = (hidden: boolean | undefined) =>
    hidden && el("span", { "data-cl-part": "viewer-tag" }, [messages.hidden]);
  const children: HTMLElement[] = [];
  if (sheet.rows.length) {
    const header = el("tr", {}, [
      el("td", { "data-cl-part": "viewer-corner" }),
      ...sheet.columns.map(({ columnName, hidden }) =>
        el("th", { scope: "col", "data-cl-hidden": hidden }, [columnName, tag(hidden)]),
      ),
    ]);
    const body = page.rows.map((row) => {
      const cells = new Map(row.cells.map((cell) => [cell.column, cell.text]));
      return el("tr", { "data-cl-hidden": row.hidden }, [
        el("th", { scope: "row", "data-cl-hidden": row.hidden }, [
          String(row.number),
          tag(row.hidden),
        ]),
        // A cell's text is a text node, so markup in it is shown, never parsed.
        ...sheet.columns.map(({ column }) => el("td", {}, [cells.get(column)])),
      ]);
    });
    children.push(
      el("div", { "data-cl-part": "viewer-table" }, [
        el("table", {}, [el("thead", {}, [header]), el("tbody", {}, body)]),
      ]),
    );
  } else {
    children.push(
      drawNotice(draw, "viewer-empty", "empty", el("p", {}, [messages.emptySheet]), []),
    );
  }
  if (page.pages > 1) {
    const shown = Math.min(pageIndex, page.pages - 1);
    const button = (pager: "previous" | "next", label: string, disabled: boolean) =>
      el("button", { ...widgetButton(), "data-cl-pager": pager, disabled }, [label]);
    children.push(
      el("div", { "data-cl-part": "viewer-pager" }, [
        button("previous", messages.previousRows, shown === 0),
        el("p", { role: "status" }, [
          formatViewerMessage(messages.rowRange, {
            from: page.from,
            to: page.to,
            count: sheet.rows.length,
          }),
        ]),
        button("next", messages.nextRows, shown === page.pages - 1),
      ]),
    );
  }
  if (sheet.notes.length) {
    children.push(
      el("section", { "data-cl-part": "viewer-notes", "aria-label": messages.sheetNotes }, [
        el(
          "ul",
          {},
          sheet.notes.map((note) => el("li", {}, [note])),
        ),
      ]),
    );
  }
  return children;
};
