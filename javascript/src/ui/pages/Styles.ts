import { inComponentLayer } from "../StyleLayer";
import { WIDGET_STYLES } from "../WidgetStyles";

export const PAGE_STRIP_RULES = /* @__PURE__ */ inComponentLayer(`
/* What the parts need wherever the app puts them. */
:where([data-cl-widget="pages"]) { position: relative; }
:where([data-cl-piece="pages-show"] canvas) { display: block; max-inline-size: 100%; }
:where([data-cl-piece="pages-show"] canvas:not([data-cl-drawn])) { inline-size: 102px; block-size: 144px; }
:where([data-cl-piece="pages-handle"]:not([data-cl-disabled])) { cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; }
:where([data-cl-piece="pages-item"][data-cl-dragging]) { position: relative; z-index: 1; pointer-events: none; }
:where([data-cl-piece="pages-marker"]) { position: absolute; z-index: 2; inset-block: 0; inline-size: 3px; pointer-events: none; }
[data-cl-widget="pages"]:not([hidden]):where(:not([data-cl-composed])) { display: block; position: relative; min-inline-size: 0; }
/* Room on every side for focus rings and a lifted page. */
/* No wider than its place, even in a grid that would grow to fit it. */
[data-cl-part="pages-row"] {
  inline-size: 0; min-inline-size: 100%; display: flex; align-items: flex-start; gap: 24px; overflow-x: auto; padding: 8px; scroll-padding-inline: 8px; }
[data-cl-part="pages-list"] { display: flex; flex: none; gap: 12px; margin: 0; padding: 0; list-style: none; }
[data-cl-part="pages-list"][data-cl-left] { padding-inline-start: 24px; border-inline-start: 1px solid var(--calmlens-border); }
[data-cl-part="pages-list"][data-cl-left] canvas { opacity: 0.55; }
[data-cl-part="pages-item"] { position: relative; flex: none; inline-size: 128px; border-radius: var(--calmlens-control-radius); }
[data-cl-part="pages-item"][data-cl-dragging] { z-index: 1; scale: 1.03; pointer-events: none; background: var(--calmlens-surface); box-shadow: 0 8px 24px rgb(0 0 0 / 0.25); }
[data-cl-part="pages-show"] {
  display: grid; place-items: center; inline-size: 100%; block-size: 160px; padding: 6px; cursor: pointer; color: inherit; font: inherit;
  border: 2px solid transparent; border-radius: var(--calmlens-control-radius);
  background: color-mix(in srgb, currentColor 7%, transparent);
}
[data-cl-part="pages-show"]:disabled { cursor: default; }
[data-cl-part="pages-show"][aria-current] { border-color: var(--calmlens-primary); }
[data-cl-part="pages-show"] canvas {
  display: block; max-inline-size: 100%; max-block-size: 144px; min-block-size: 0; background: #fff; border-radius: 2px;
  box-shadow: 0 0 0 1px rgb(0 0 0 / 0.12), 0 1px 3px rgb(0 0 0 / 0.16);
}
[data-cl-part="pages-show"] canvas:not([data-cl-drawn]) { inline-size: 102px; block-size: 144px; }
[data-cl-part="pages-bar"] { display: flex; align-items: center; justify-content: center; block-size: 36px; font-size: 0.875em; font-variant-numeric: tabular-nums; }
[data-cl-part="pages-handle"] {
  display: flex; align-items: center; justify-content: center; gap: 4px; flex: 1; align-self: stretch; cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none;
  border-radius: var(--calmlens-control-radius);
}
[data-cl-part="pages-handle"] svg { color: var(--calmlens-muted); }
[data-cl-part="pages-handle"][data-cl-disabled] { cursor: default; touch-action: auto; }
[data-cl-part="pages-handle"]:not([data-cl-disabled]):hover { background: color-mix(in srgb, currentColor 8%, transparent); }
[data-cl-part="pages-item"][data-cl-dragging] [data-cl-part="pages-handle"] { cursor: grabbing; }
[data-cl-part="pages-action"] {
  display: grid; place-items: center; flex: none; inline-size: 32px; block-size: 32px; padding: 0; cursor: pointer;
  color: inherit; background: none; border: 0; border-radius: var(--calmlens-control-radius);
}
[data-cl-part="pages-action"]:not(:disabled):hover { background: color-mix(in srgb, currentColor 10%, transparent); }
[data-cl-part="pages-action"]:disabled { opacity: 0.35; cursor: default; }
:is([data-cl-action="remove"], [data-cl-action="add"])[data-cl-part="pages-action"] {
  position: absolute; inset-block-start: 6px; inset-inline-end: 6px; inline-size: 28px; block-size: 28px; border-radius: 50%; background: var(--calmlens-surface);
  box-shadow: 0 0 0 1px var(--calmlens-border), 0 1px 3px rgb(0 0 0 / 0.16);
}
:is([data-cl-action="remove"], [data-cl-action="add"])[data-cl-part="pages-action"]:not(:disabled):hover {
  background: linear-gradient(color-mix(in srgb, currentColor 10%, transparent) 0 0), var(--calmlens-surface);
}
:is([data-cl-part="pages-action"], [data-cl-part="pages-show"]):focus-visible {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset);
}
:is([data-cl-action="earlier"], [data-cl-action="later"]):dir(rtl) svg { scale: -1 1; }
[data-cl-part="pages-marker"] {
  position: absolute; z-index: 2; inset-block-start: 8px; block-size: 160px; inline-size: 3px; border-radius: 2px;
  background: var(--calmlens-primary); pointer-events: none;
}
[data-cl-part="pages-marker"][hidden] { display: none; }
@media (pointer: coarse) {
  [data-cl-part="pages-bar"] { block-size: 44px; }
  [data-cl-part="pages-bar"] [data-cl-part="pages-action"] { inline-size: 40px; block-size: 40px; }
  :is([data-cl-action="remove"], [data-cl-action="add"])[data-cl-part="pages-action"] { inline-size: 36px; block-size: 36px; }
}
@media (forced-colors: active) {
  [data-cl-part="pages-marker"] { background: Highlight; }
  [data-cl-part="pages-show"][aria-current] { border-color: Highlight; }
}
`);

export const PAGE_STRIP_STYLES = /* @__PURE__ */ [WIDGET_STYLES, PAGE_STRIP_RULES].join("");
