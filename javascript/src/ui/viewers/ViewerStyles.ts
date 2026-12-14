import { WIDGET_STYLES } from "../WidgetStyles";

/**
 * The asset viewers' styles, part of the components' stylesheet (`calmlens/styles.css`). A viewer
 * fills its element; give the element a height (an embed page's frame, or a box in your page),
 * or it takes the image's shape, or a default height for documents, text and spreadsheets. Set
 * `--calmlens-viewer-background` and `--calmlens-viewer-text` to match a page's own colours.
 */
export const VIEWER_RULES = `
[data-cl-widget="viewer"] *::before, [data-cl-widget="viewer"] *::after { box-sizing: border-box; }
[data-cl-widget="viewer"] { display: block; position: relative; width: 100%; height: 100%; }
[data-cl-part="viewer-frame"] {
  position: relative; display: flex; flex-direction: column; width: 100%; height: 100%;
  min-height: 0; overflow: hidden;
  /* An opaque surface of its own, so sticky headers and the toolbar cover what scrolls under them. */
  background: var(--calmlens-viewer-background, Canvas); color: var(--calmlens-viewer-text, CanvasText);
}
[data-cl-widget="viewer"]:is([data-cl-kind="text"], [data-cl-kind="document"], [data-cl-kind="spreadsheet"]) > [data-cl-part="viewer-frame"] { min-height: 320px; }
[data-cl-widget="viewer"] :focus-visible {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: calc(-1 * var(--calmlens-focus-width));
}
[data-cl-part="viewer-notice"] {
  display: grid; place-content: center; justify-items: center; gap: 12px; flex: 1;
  padding: 24px 16px; text-align: center; color: var(--calmlens-muted);
}
[data-cl-part="viewer-notice"] p { margin: 0; max-width: 40ch; }
[data-cl-part="viewer-bar"] {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 8px;
  border-bottom: 1px solid var(--calmlens-border); background: var(--calmlens-viewer-background, Canvas);
}
[data-cl-part="viewer-bar"] [data-cl-button] { min-width: 36px; min-height: 36px; }
[data-cl-part="viewer-spacer"] { flex: 1; }
[data-cl-part="viewer-link"] { text-decoration: none; overflow-wrap: anywhere; }
[data-cl-part="viewer-scroll"] { flex: 1; min-height: 0; overflow: auto; position: relative; }
[data-cl-part="viewer-text"] {
  margin: 0 auto; padding: 20px 24px; max-width: 75ch; white-space: pre-wrap; overflow-wrap: anywhere;
  font-family: inherit; font-size: 1rem; line-height: 1.6;
}
/* Fit to width, the page fills the viewer edge to edge; zoomed out, it sits centred. */
[data-cl-part="viewer-pages"] { flex: 1; min-height: 0; overflow: auto; text-align: center; }
[data-cl-part="viewer-page"] { display: inline-block; position: relative; vertical-align: top; }
[data-cl-part="viewer-page"] canvas { display: block; background: #fff; box-shadow: 0 1px 4px rgb(0 0 0 / 0.2); }
[data-cl-part="viewer-text-layer"] { position: absolute; inset: 0; overflow: hidden; line-height: 1; text-align: start; user-select: text; -webkit-user-select: text; }
[data-cl-part="viewer-text-layer"] :is(span, br) { color: transparent; position: absolute; white-space: pre; cursor: text; transform-origin: 0% 0%; }
[data-cl-part="viewer-text-layer"] ::selection { background: color-mix(in srgb, var(--calmlens-accent, Highlight) 30%, transparent); }
[data-cl-part="viewer-page-field"] { width: 4.5em; min-height: 36px; padding: 4px 6px; }
[data-cl-part="viewer-zoom"] { min-width: 4ch; text-align: center; font-variant-numeric: tabular-nums; }
[data-cl-part="viewer-sheets"] { display: flex; flex-direction: column; flex: 1; min-height: 0; }
[data-cl-part="viewer-tabs"] {
  display: flex; gap: 2px; overflow-x: auto; padding: 6px 8px 0; border-bottom: 1px solid var(--calmlens-border);
}
[data-cl-part="viewer-tab"] {
  padding: 6px 12px; border: 1px solid transparent; border-bottom: 0; border-radius: var(--calmlens-control-radius) var(--calmlens-control-radius) 0 0;
  background: none; color: inherit; font: inherit; white-space: nowrap; cursor: pointer;
}
[data-cl-part="viewer-tab"][aria-selected="true"] { border-color: var(--calmlens-border); background: var(--calmlens-viewer-background, Canvas); font-weight: 600; }
[data-cl-part="viewer-tab"][data-cl-hidden], [data-cl-part="viewer-table"] [data-cl-hidden] { font-style: italic; }
[data-cl-part="viewer-panel"] { display: flex; flex-direction: column; flex: 1; min-height: 0; }
[data-cl-part="viewer-table"] { flex: 1; min-height: 0; overflow: auto; }
[data-cl-part="viewer-table"] table { border-collapse: collapse; font-size: 0.875rem; font-variant-numeric: tabular-nums; }
[data-cl-part="viewer-table"] th, [data-cl-part="viewer-table"] td {
  padding: 4px 8px; border: 1px solid var(--calmlens-border); text-align: left; vertical-align: top;
  max-width: 40ch; overflow-wrap: anywhere; white-space: pre-wrap;
}
[data-cl-part="viewer-table"] thead th { position: sticky; top: 0; z-index: 1; }
[data-cl-part="viewer-table"] th { background: var(--calmlens-viewer-background, Canvas); font-weight: 600; color: var(--calmlens-muted); }
[data-cl-part="viewer-table"] tbody th { position: sticky; left: 0; text-align: right; }
[data-cl-part="viewer-corner"] { background: var(--calmlens-viewer-background, Canvas); }
[data-cl-part="viewer-tag"] { margin-left: 6px; font-size: 0.75em; font-weight: 400; }
[data-cl-part="viewer-pager"] {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px;
  border-top: 1px solid var(--calmlens-border);
}
[data-cl-part="viewer-pager"] p { margin: 0; }
[data-cl-part="viewer-empty"] { margin: 0; padding: 24px 16px; color: var(--calmlens-muted); }
[data-cl-part="viewer-notes"] { padding: 8px 16px; border-top: 1px solid var(--calmlens-border); font-size: 0.875rem; }
[data-cl-part="viewer-notes"] ul { margin: 0; padding-left: 1.25em; }
`;

export const VIEWER_STYLES = /* @__PURE__ */ [WIDGET_STYLES, VIEWER_RULES].join("");
