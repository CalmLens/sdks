import { inComponentLayer } from "../StyleLayer";
import { WIDGET_STYLES } from "../WidgetStyles";

export const REPORT_RULES = /* @__PURE__ */ inComponentLayer(`
/* The app's own open dialog, which the server can't make a modal one. */
:where([data-cl-piece="report-dialog"][open]:not(:modal)) { position: fixed; inset: 0; z-index: 2147483647; margin: auto; }
[data-cl-part="report-dialog"] {
  inline-size: min(30rem, calc(100vw - 32px)); max-block-size: calc(100dvh - 32px); margin: auto; padding: 24px;
  overflow-y: auto; overscroll-behavior: contain; color: var(--calmlens-theme-text, var(--calmlens-default-text, CanvasText));
  background: var(--calmlens-surface); border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius);
}
/* A backdrop only contains scrolling as a scroll container. */
[data-cl-part="report-dialog"]::backdrop { overflow: hidden; overscroll-behavior: contain; background: rgb(0 0 0 / 50%); }
/* An open dialog the server drew, placed as the browser places a modal one. */
[data-cl-part="report-backdrop"] { position: fixed; inset: 0; z-index: 2147483646; background: rgb(0 0 0 / 50%); }
[data-cl-part="report-backdrop"] + [data-cl-part="report-dialog"] {
  position: fixed; inset: 0; z-index: 2147483647; max-inline-size: calc(100% - 6px - 2em);
}
[data-cl-part="report-form"] { display: grid; gap: 20px; }
[data-cl-part="report-form"] > p { margin: 0; line-height: 1.5; }
[data-cl-part="report-title"] { margin: 0; font-size: 1.375em; font-weight: 650; line-height: 1.25; }
[data-cl-part="report-title"]:focus { outline: none; }
[data-cl-part="report-reasons"] { display: grid; margin: 0; padding: 0; border: 0; min-inline-size: 0; }
[data-cl-part="report-reasons"] > legend { padding: 0; margin-block-end: 6px; font-weight: 600; }
[data-cl-part="report-reason"] { display: flex; align-items: center; gap: 12px; padding-block: 8px; cursor: pointer; }
[data-cl-part="report-reason"] input { flex: none; margin: 0; inline-size: 20px; block-size: 20px; accent-color: var(--calmlens-primary); }
[data-cl-part="report-note"] { display: grid; gap: 6px; }
[data-cl-part="report-note"] > span { font-weight: 600; }
[data-cl-part="report-note"] textarea {
  inline-size: 100%; padding: 10px 12px; font: inherit; font-size: max(1rem, 1em); line-height: 1.5; color: inherit;
  resize: vertical; field-sizing: content; min-block-size: calc(3lh + 20px); max-block-size: 10lh;
  background: var(--calmlens-surface); border: 1px solid var(--calmlens-control-border); border-radius: var(--calmlens-control-radius);
}
[data-cl-part="report-note"] textarea[aria-invalid="true"] { border-color: var(--calmlens-danger); }
[data-cl-part="report-actions"] { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; }
[data-cl-part="report-form"] :is(input, textarea):focus-visible {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset);
}
`);

export const REPORT_STYLES = /* @__PURE__ */ [WIDGET_STYLES, REPORT_RULES].join("");
