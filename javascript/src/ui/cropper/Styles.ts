import { inComponentLayer } from "../StyleLayer";
import { WIDGET_STYLES } from "../WidgetStyles";

/** The frame, whether the widget drew its element or the app did. */
const FRAME = ':is([data-cl-part="crop-frame"], [data-cl-piece="crop-frame"])';

/** The crop controls, in the uploader and on their own. */
export const CROP_RULES = /* @__PURE__ */ inComponentLayer(`
[data-cl-part="crop"] { display: flex; flex-direction: column; gap: 12px; }
/* Dark in every theme, as photos are judged against it. */
[data-cl-part="crop-frame"] {
  position: relative; overflow: hidden; min-block-size: min(50vh, 360px); border-radius: var(--calmlens-radius);
  background: #18181b; touch-action: none; user-select: none; -webkit-user-select: none;
}
/* What the frame can't work without, on an element the app places. */
:where([data-cl-piece="crop-frame"]) {
  position: relative; overflow: hidden; min-block-size: 240px; touch-action: none; user-select: none; -webkit-user-select: none;
}
[data-cl-part="crop-stage"] {
  position: absolute; line-height: 0;
  background: repeating-conic-gradient(#d4d4d4 0 25%, #fff 0 50%) 0 0 / 16px 16px;
}
[data-cl-part="crop-image"] {
  position: absolute; left: 50%; top: 50%; display: block; max-width: none; max-height: none; pointer-events: none;
}
/* The shadow dims what is left out. */
[data-cl-part="crop-area"] {
  position: absolute; box-sizing: border-box; cursor: move; color: #fff; border: 1px solid;
  box-shadow: 0 0 0 9999px rgb(0 0 0 / 0.6);
}
[data-cl-part="crop-area"][data-cl-shape="circle"] { border-radius: 50%; }
[data-cl-widget] [data-cl-part="crop-area"]:focus-visible { outline: 2px solid #fff; outline-offset: 0; }
/* Thirds, to line things up while it moves. */
[data-cl-part="crop-area"]::before {
  content: ""; position: absolute; inset: 0; border-radius: inherit; overflow: hidden; pointer-events: none; opacity: 0;
  background:
    linear-gradient(to right, transparent 33.3%, rgb(255 255 255 / 0.6) 33.3% calc(33.3% + 1px), transparent calc(33.3% + 1px) 66.6%, rgb(255 255 255 / 0.6) 66.6% calc(66.6% + 1px), transparent calc(66.6% + 1px)),
    linear-gradient(to bottom, transparent 33.3%, rgb(255 255 255 / 0.6) 33.3% calc(33.3% + 1px), transparent calc(33.3% + 1px) 66.6%, rgb(255 255 255 / 0.6) 66.6% calc(66.6% + 1px), transparent calc(66.6% + 1px));
}
${FRAME}[data-cl-dragging] [data-cl-part="crop-area"]::before,
[data-cl-part="crop-area"]:focus-visible::before { opacity: 1; }
/* Each is larger than it looks, mostly outside the selection so a small one can still be moved. */
[data-cl-part="crop-handle"] { position: absolute; }
[data-cl-part="crop-handle"]::after { content: ""; position: absolute; box-sizing: border-box; filter: drop-shadow(0 0 1px rgb(0 0 0 / 0.6)); }
:is([data-cl-handle="nw"], [data-cl-handle="ne"], [data-cl-handle="sw"], [data-cl-handle="se"]) { width: 40px; height: 40px; }
:is([data-cl-handle="nw"], [data-cl-handle="ne"], [data-cl-handle="sw"], [data-cl-handle="se"])::after { width: 20px; height: 20px; border: 0 solid; }
[data-cl-handle="nw"], [data-cl-handle="sw"] { left: -24px; }
[data-cl-handle="ne"], [data-cl-handle="se"] { right: -24px; }
[data-cl-handle="nw"], [data-cl-handle="ne"] { top: -24px; }
[data-cl-handle="sw"], [data-cl-handle="se"] { bottom: -24px; }
[data-cl-handle="nw"], [data-cl-handle="se"] { cursor: nwse-resize; }
[data-cl-handle="ne"], [data-cl-handle="sw"] { cursor: nesw-resize; }
[data-cl-handle="nw"]::after { left: 20px; top: 20px; border-width: 4px 0 0 4px; }
[data-cl-handle="ne"]::after { right: 20px; top: 20px; border-width: 4px 4px 0 0; }
[data-cl-handle="sw"]::after { left: 20px; bottom: 20px; border-width: 0 0 4px 4px; }
[data-cl-handle="se"]::after { right: 20px; bottom: 20px; border-width: 0 4px 4px 0; }
:is([data-cl-handle="n"], [data-cl-handle="s"]) { left: 0; right: 0; height: 32px; cursor: ns-resize; }
:is([data-cl-handle="e"], [data-cl-handle="w"]) { top: 0; bottom: 0; width: 32px; cursor: ew-resize; }
[data-cl-handle="n"] { top: -20px; }
[data-cl-handle="s"] { bottom: -20px; }
[data-cl-handle="w"] { left: -20px; }
[data-cl-handle="e"] { right: -20px; }
:is([data-cl-handle="n"], [data-cl-handle="s"])::after { left: 50%; width: 24px; height: 4px; margin-left: -12px; background: currentColor; }
:is([data-cl-handle="e"], [data-cl-handle="w"])::after { top: 50%; height: 24px; width: 4px; margin-top: -12px; background: currentColor; }
[data-cl-handle="n"]::after { top: 16px; }
[data-cl-handle="s"]::after { bottom: 16px; }
[data-cl-handle="w"]::after { left: 16px; }
[data-cl-handle="e"]::after { right: 16px; }
[data-cl-part="crop-area"][data-cl-ratio] :is([data-cl-handle="n"], [data-cl-handle="e"], [data-cl-handle="s"], [data-cl-handle="w"]) { display: none; }
[data-cl-part="crop-size"] {
  position: absolute; inset-block-end: 8px; left: 50%; transform: translateX(-50%); padding: 3px 8px; border-radius: 6px;
  background: rgb(0 0 0 / 0.75); color: #fff; font-size: 0.8125em; line-height: 1.4; font-variant-numeric: tabular-nums;
  white-space: nowrap; pointer-events: none; opacity: 0;
}
${FRAME}[data-cl-dragging] [data-cl-part="crop-size"] { opacity: 1; }
[data-cl-part="crop-tools"], [data-cl-part="crop-shapes"], [data-cl-part="crop-adjust"], [data-cl-part="crop-actions"] {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px;
}
[data-cl-part="crop-tools"] { justify-content: space-between; gap: 8px 16px; }
[data-cl-part="crop-shapes"] [aria-pressed="true"] {
  border-color: var(--calmlens-primary); background: color-mix(in srgb, var(--calmlens-primary) 10%, transparent);
}
[data-cl-part="crop-adjust"] { flex-wrap: nowrap; }
[data-cl-part="crop-adjust"] [data-cl-button] { flex: none; width: 36px; height: 36px; }
[data-cl-part="crop-adjust"] [data-cl-button]:disabled { border-color: transparent; }
[data-cl-part="crop-zoom"] { inline-size: 120px; min-inline-size: 60px; margin: 0; accent-color: var(--calmlens-primary); cursor: pointer; }
[data-cl-part="crop-actions"] { justify-content: flex-end; gap: 8px; }
[data-cl-part="crop-actions"] [hidden] { display: none; }
[data-cl-part="crop-actions"] [data-cl-button="bare"] { margin-inline-end: auto; }
@media (pointer: coarse) {
  [data-cl-part="crop"] [data-cl-button] { min-block-size: 44px; }
  [data-cl-part="crop-adjust"] [data-cl-button] { width: 44px; height: 44px; }
}
@media (prefers-reduced-motion: no-preference) {
  [data-cl-part="crop-size"], [data-cl-part="crop-area"]::before { transition: opacity 150ms; }
}
@media (forced-colors: active) {
  [data-cl-part="crop-shapes"] [aria-pressed="true"] { border-color: Highlight; }
}
[data-cl-part="crop"], [data-cl-part="crop-frame"] { flex: 1 0 auto; }
:is([data-cl-part="crop"], [data-cl-piece="crop-frame"])[data-cl-disabled] [data-cl-part="crop-handle"] { display: none; }
:is([data-cl-part="crop"], [data-cl-piece="crop-frame"])[data-cl-disabled] [data-cl-part="crop-area"] { cursor: default; }
[data-cl-widget="cropper"]:not([hidden]):where(:not([data-cl-composed])) { display: flex; flex-direction: column; }
/* Kept in its place, so the page around it doesn't move. */
[data-cl-widget="cropper"] [data-cl-part="crop-tools"] [hidden] { display: inline-block; visibility: hidden; }
/* Until it can be cropped, the image is where it will be. */
${FRAME} > [data-cl-part="crop-image"] {
  inset: 20px; inline-size: calc(100% - 40px); block-size: calc(100% - 40px); object-fit: contain;
}
/* What the crop's shadow makes of it, so it doesn't darken. */
[data-cl-part="crop-frame"][data-cl-waiting] { background: #0a0a0b; }
[data-cl-part="crop-failed"] {
  margin: 0; padding: 40px 24px; text-align: center; color: var(--calmlens-muted);
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius); background: var(--calmlens-surface);
}
`);

export const CROPPER_STYLES = /* @__PURE__ */ [WIDGET_STYLES, CROP_RULES].join("");
