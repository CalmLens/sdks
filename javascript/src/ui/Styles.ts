import { CHAT_RULES } from "./chat/Styles";
import { COMMENT_RULES } from "./comments/Styles";
import { COMPOSER_RULES } from "./composer/Styles";
import { MEDIA_STYLES } from "./MediaStyles";
import { PHOTO_EDITOR_RULES } from "./photos/Styles";
import { PICKER_STYLES } from "./picker/Styles";
import { REVIEW_QUEUE_RULES } from "./queue/Styles";
import { REPORT_RULES } from "./report/Styles";
import { REVIEW_RULES } from "./reviews/Styles";
import { VIEWER_RULES } from "./viewers/ViewerStyles";
import { WIDGET_STYLES } from "./WidgetStyles";

export const UPLOADER_STYLES = `
/* Given a height, the drop zone and the crop step fill it. */
[data-cl-widget="uploader"] { display: flex; flex-direction: column; gap: 12px; }
[data-cl-widget="uploader"] > [data-cl-part="dropzone"], [data-cl-part="crop"], [data-cl-part="crop-frame"] { flex: 1 0 auto; }
[data-cl-widget="uploader"] > [hidden],
[data-cl-widget="uploader"] [data-cl-part="upload"] [hidden] { display: none; }
/* A set line height, not the font's own, so the site theme's font arriving after the dropzone is
   drawn doesn't change its height. */
[data-cl-part="dropzone"] {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px;
  padding: 40px 24px; text-align: center; line-height: 1.25;
  border: 1.5px dashed var(--calmlens-border); border-radius: var(--calmlens-radius);
  background: var(--calmlens-surface); cursor: pointer;
  transition: border-color 200ms ease-in-out, background-color 200ms ease-in-out;
}
/* Hover and drag tint the surface rather than replace it, so the dropzone keeps its fill (a dark
   theme's surface on a light page, say) instead of showing the page through. */
[data-cl-part="dropzone"]:hover, [data-cl-part="dropzone"]:focus-within {
  border-color: var(--calmlens-hover-border);
  background: linear-gradient(color-mix(in srgb, var(--calmlens-accent) 4%, transparent) 0 0), var(--calmlens-surface);
}
[data-cl-part="dropzone"][data-cl-dragging] {
  border-color: var(--calmlens-accent);
  background: linear-gradient(color-mix(in srgb, var(--calmlens-accent) 9%, transparent) 0 0), var(--calmlens-surface);
}
[data-cl-part="dropzone"][data-cl-disabled] {
  cursor: not-allowed; border-color: var(--calmlens-border); background: none; color: var(--calmlens-muted);
}
[data-cl-part="dropzone-icon"] {
  display: grid; place-items: center; width: 48px; height: 48px; border-radius: 50%;
  color: var(--calmlens-accent); background: color-mix(in srgb, var(--calmlens-accent) 10%, transparent);
  transition: transform 200ms;
}
[data-cl-part="dropzone"][data-cl-disabled] [data-cl-part="dropzone-icon"] { color: inherit; background: var(--calmlens-surface); }
[data-cl-part="dropzone"][data-cl-dragging] [data-cl-part="dropzone-icon"] { transform: scale(1.1); }
[data-cl-part="dropzone-text"] { display: grid; gap: 4px; }
[data-cl-part="dropzone-actions"] { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
[data-cl-part="dropzone-actions"] [data-cl-button] { display: inline-flex; align-items: center; gap: 6px; }
[data-cl-part="dropzone-title"] { font-weight: 500; margin: 0; }
[data-cl-part="dropzone-hint"] { font-size: 0.875em; margin: 0; color: var(--calmlens-muted); }
[data-cl-part="uploads"] { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
[data-cl-part="upload"] {
  display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 12px;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius); background: var(--calmlens-surface);
}
/* Finished files show a status icon before their message; rejected files share the danger card treatment. */
[data-cl-part="upload"][data-cl-outcome="rejected"] {
  border-color: var(--calmlens-danger-border);
  background: linear-gradient(color-mix(in srgb, var(--calmlens-danger) 4%, transparent) 0 0), var(--calmlens-surface);
}
[data-cl-part="upload"][data-cl-outcome="rejected"] [data-cl-part="upload-message"] { color: var(--calmlens-danger); }
[data-cl-part="upload"][data-cl-outcome] [data-cl-part="upload-message"] { display: flex; align-items: flex-start; gap: 6px; }
[data-cl-part="status-icon"] { flex: none; width: 14px; height: 14px; margin-top: 0.16em; }
[data-cl-part="upload"][data-cl-outcome="accepted"] [data-cl-part="status-icon"] { color: var(--calmlens-success); }
[data-cl-part="upload"][data-cl-outcome="restricted"] [data-cl-part="status-icon"] { color: var(--calmlens-warning); }
[data-cl-part="upload"][data-cl-outcome="rejected"] [data-cl-part="status-icon"] { color: var(--calmlens-danger); }
[data-cl-part="upload-notice"] { margin: 0; font-size: 0.875em; color: var(--calmlens-danger); }
[data-cl-part="upload-thumb"] {
  position: relative; flex: none;
  width: 40px; height: 40px; border-radius: 8px; object-fit: cover;
  display: grid; grid-template: minmax(0, 1fr) / minmax(0, 1fr); place-items: center;
  background: var(--calmlens-surface); border: 1px solid var(--calmlens-border);
  font-size: 0.6875em; font-weight: 700; text-transform: uppercase;
  overflow: hidden; overflow: clip; isolation: isolate;
}
[data-cl-part="upload-thumb"] > img {
  display: block; width: 100%; height: 100%; min-width: 0; min-height: 0; object-fit: cover;
}
[data-cl-part="upload-thumb"][data-cl-kind="file"] { background: none; border: none; }
[data-cl-part="upload"][data-cl-outcome="rejected"] [data-cl-part="upload-thumb"] > img {
  position: absolute; inset: -14px; width: calc(100% + 28px); height: calc(100% + 28px);
  max-width: none; max-height: none; filter: blur(6px);
}
/* Keep the thumbnail and details together. Wrap actions before they squeeze the message. */
[data-cl-part="upload-body"] { flex: 1 1 min(12em, 100% - 52px); min-width: 0; display: grid; gap: 4px; }
[data-cl-part="upload-name"] { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-cl-part="upload-size"] { font-size: 0.875em; color: var(--calmlens-muted); }
[data-cl-part="upload-message"] { font-size: 0.875em; margin: 0; overflow-wrap: anywhere; }
[data-cl-part="upload-progress"] {
  appearance: none; display: block; inline-size: 100%; block-size: 4px;
  border: 0; border-radius: 2px; overflow: clip; background: var(--calmlens-border);
  container-type: inline-size;
}
[data-cl-part="upload-progress"]::-webkit-progress-bar { background: transparent; }
[data-cl-part="upload-progress"]::-webkit-progress-value {
  background: var(--calmlens-accent); border-radius: 2px; animation: var(--calmlens-progress-animation, none);
}
[data-cl-part="upload-progress"]::-moz-progress-bar {
  background: var(--calmlens-accent); border-radius: 2px; animation: var(--calmlens-progress-animation, none);
}
[data-cl-part="upload-progress"]:indeterminate {
  --calmlens-progress-animation: calmlens-indeterminate 1.1s ease-in-out infinite;
}
[data-cl-part="upload-progress"]:indeterminate:where(:dir(rtl)) {
  --calmlens-progress-animation: calmlens-indeterminate 1.1s ease-in-out infinite reverse;
}
@keyframes calmlens-indeterminate {
  from, to { inline-size: 35%; margin-inline-end: auto; }
  from { translate: -100%; }
  to { translate: 100cqi; }
}
@keyframes calmlens-indeterminate-still {
  from, to { inline-size: 35%; margin-inline: auto; }
}
/* The crop step takes the place of the drop zone and list. */
[data-cl-widget="uploader"][data-cl-cropping] > :not([data-cl-part="crop"]) { display: none; }
[data-cl-part="crop"] { display: flex; flex-direction: column; gap: 12px; }
/* Dark in every theme, as photos are judged against it. */
[data-cl-part="crop-frame"] {
  position: relative; overflow: hidden; min-block-size: min(50vh, 360px); border-radius: var(--calmlens-radius);
  background: #18181b; touch-action: none; user-select: none; -webkit-user-select: none;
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
[data-cl-widget="uploader"] [data-cl-part="crop-area"]:focus-visible { outline: 2px solid #fff; outline-offset: 0; }
/* Thirds, to line things up while it moves. */
[data-cl-part="crop-area"]::before {
  content: ""; position: absolute; inset: 0; border-radius: inherit; overflow: hidden; pointer-events: none; opacity: 0;
  background:
    linear-gradient(to right, transparent 33.3%, rgb(255 255 255 / 0.6) 33.3% calc(33.3% + 1px), transparent calc(33.3% + 1px) 66.6%, rgb(255 255 255 / 0.6) 66.6% calc(66.6% + 1px), transparent calc(66.6% + 1px)),
    linear-gradient(to bottom, transparent 33.3%, rgb(255 255 255 / 0.6) 33.3% calc(33.3% + 1px), transparent calc(33.3% + 1px) 66.6%, rgb(255 255 255 / 0.6) 66.6% calc(66.6% + 1px), transparent calc(66.6% + 1px));
}
[data-cl-part="crop-frame"][data-cl-dragging] [data-cl-part="crop-area"]::before,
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
[data-cl-part="crop-frame"][data-cl-dragging] [data-cl-part="crop-size"] { opacity: 1; }
[data-cl-part="crop-tools"], [data-cl-part="crop-shapes"], [data-cl-part="crop-adjust"], [data-cl-part="crop-actions"] {
  display: flex; flex-wrap: wrap; align-items: center; gap: 4px;
}
[data-cl-part="crop-tools"] { justify-content: space-between; gap: 8px 16px; }
[data-cl-part="crop-shapes"] [aria-pressed="true"] {
  border-color: var(--calmlens-accent); background: color-mix(in srgb, var(--calmlens-accent) 10%, transparent);
}
[data-cl-part="crop-adjust"] { flex-wrap: nowrap; }
[data-cl-part="crop-adjust"] [data-cl-button] { flex: none; width: 36px; height: 36px; }
[data-cl-part="crop-adjust"] [data-cl-button]:disabled { border-color: transparent; }
[data-cl-part="crop-zoom"] { inline-size: 120px; min-inline-size: 60px; margin: 0; accent-color: var(--calmlens-accent); cursor: pointer; }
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
[data-cl-part="upload-actions"] { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-inline-start: auto; }
@media (prefers-reduced-motion: reduce) {
  [data-cl-part="dropzone"], [data-cl-part="dropzone-icon"] { transition: none; }
  [data-cl-part="upload-progress"]:indeterminate {
    --calmlens-progress-animation: calmlens-indeterminate-still 1s both;
  }
}
@media (forced-colors: active) {
  [data-cl-part="dropzone"] { border-color: CanvasText; }
  [data-cl-part="dropzone"][data-cl-dragging] { border-color: Highlight; }
  [data-cl-part="upload"] { border-color: CanvasText; }
  [data-cl-part="upload-progress"] { border: 1px solid CanvasText; background: Canvas; }
  [data-cl-part="upload-progress"]::-webkit-progress-value { background: Highlight; }
  [data-cl-part="upload-progress"]::-moz-progress-bar { background: Highlight; }
}

`;

export const ASSET_STYLES = `
[data-cl-widget="asset"] {
  position: relative; display: block; overflow: hidden; overflow: clip; isolation: isolate; margin: 0; border-radius: var(--calmlens-media-radius, 0);
  background: var(--calmlens-surface);
}
/* The average colour stands in while the content loads; transparent content and notices show the surface. */
[data-cl-widget="asset"]:not([data-cl-state="loaded"], [data-cl-state="error"], [data-cl-kind="unavailable"]) { background-color: var(--calmlens-average-color, var(--calmlens-surface)); }
[data-cl-part="asset-placeholder"], [data-cl-part="asset-content"] {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: var(--calmlens-fit, contain);
  object-position: var(--calmlens-position, center);
}
[data-cl-widget="asset"]:not([data-cl-sized]) [data-cl-part="asset-content"] { position: relative; height: auto; }
[data-cl-widget="asset"]:not([data-cl-sized])[data-cl-kind="age-restricted"], [data-cl-widget="asset"]:not([data-cl-sized])[data-cl-kind="unavailable"],
[data-cl-widget="asset"]:not([data-cl-sized])[data-cl-state="error"] { min-height: 160px; }
[data-cl-part="asset-placeholder"] {
  inset: -28px; width: calc(100% + 56px); height: calc(100% + 56px);
  max-width: none; max-height: none; filter: blur(12px); opacity: 1; pointer-events: none;
}
[data-cl-part="asset-content"] { opacity: 0; }
[data-cl-widget="asset"][data-cl-state="loaded"] [data-cl-part="asset-content"] { opacity: 1; }
[data-cl-widget="asset"][data-cl-state="loaded"]:not([data-cl-kind="age-restricted"]) [data-cl-part="asset-placeholder"] { opacity: 0; visibility: hidden; }
@media (prefers-reduced-motion: no-preference) {
  [data-cl-widget="asset"][data-cl-state="loaded"]:not([data-cl-instant]) { transition: background-color 250ms; }
  [data-cl-widget="asset"][data-cl-state="loaded"]:not([data-cl-instant]) [data-cl-part="asset-content"] { transition: opacity 250ms; }
  [data-cl-widget="asset"][data-cl-state="loaded"]:not([data-cl-kind="age-restricted"], [data-cl-instant]) [data-cl-part="asset-placeholder"] {
    transition: opacity 250ms, visibility 0s linear 250ms;
  }
}
[data-cl-widget="asset"][data-cl-kind="video"] [data-cl-part="asset-content"], [data-cl-widget="asset"][data-cl-kind="audio"] [data-cl-part="asset-content"] { opacity: 1; }
/* Documents, text and spreadsheets fill the box with their viewer; a document shows its first
   page's still and an open link until the viewer loads. */
[data-cl-part="asset-viewer"] { position: absolute; inset: 0; }
/* A default height only: any height the page gives the element (a class, a style) wins. */
:where([data-cl-widget="asset"]:not([data-cl-sized]):is([data-cl-kind="document"], [data-cl-kind="text"], [data-cl-kind="spreadsheet"])) { height: 480px; }
[data-cl-widget="asset"][data-cl-kind="document"] [data-cl-part="asset-content"] { opacity: 1; }
[data-cl-part="asset-open"] { position: absolute; right: 8px; bottom: 8px; text-decoration: none; }
/* A website's screenshot scrolls beneath the link to its page. */
[data-cl-widget="asset"][data-cl-kind="website"] { display: flex; flex-direction: column; }
[data-cl-part="asset-bar"] { position: relative; z-index: 1; padding: 8px; }
[data-cl-part="asset-scroll"] { position: relative; flex: 1; overflow: auto; }
[data-cl-widget="asset"][data-cl-kind="website"] [data-cl-part="asset-content"] { position: relative; height: auto; object-fit: initial; }
[data-cl-part="asset-file"] { position: absolute; inset: 0; display: grid; place-items: center; }
[data-cl-widget="asset"]:not([data-cl-sized])[data-cl-kind="file"], [data-cl-widget="asset"]:not([data-cl-sized])[data-cl-kind="pending"] { min-height: 160px; }
[data-cl-widget="asset"][data-cl-kind="audio"] { background: none; display: grid; gap: 8px; }
/* The browser's own height for its player: Chrome gives audio no height with auto. */
[data-cl-widget="asset"][data-cl-kind="audio"] [data-cl-part="asset-content"] { position: static; height: revert; }
/* Audio's waveform: the preview still, with the played part of its peaks in the accent colour. */
[data-cl-part="asset-waveform"] {
  position: relative; height: var(--calmlens-waveform-height, 64px); border-radius: var(--calmlens-media-radius, 0);
  overflow: hidden; background: var(--calmlens-surface);
}
[data-cl-part="asset-wave"] { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; }
[data-cl-part="asset-progress"], [data-cl-part="asset-peaks"] { position: absolute; inset: 0; pointer-events: none; }
[data-cl-part="asset-peaks"] { display: flex; align-items: center; gap: 1px; }
[data-cl-part="asset-peaks"] > span { flex: 1 1 0; min-width: 1px; border-radius: 1px; background: var(--calmlens-border); }
[data-cl-part="asset-wave"] ~ [data-cl-part="asset-progress"] [data-cl-part="asset-peaks"]:not([data-cl-played]) { visibility: hidden; }
[data-cl-part="asset-peaks"][data-cl-played] { clip-path: inset(0 calc(100% - var(--calmlens-played, 0%)) 0 0); }
[data-cl-part="asset-peaks"][data-cl-played] > span { background: var(--calmlens-accent); }
[data-cl-part="asset-notice"] {
  position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 6px;
  padding: 12px; text-align: center; color: #fff; background: rgba(0, 0, 0, 0.45);
}
[data-cl-part="asset-notice"] p { margin: 0; display: flex; gap: 6px; align-items: center; }
/* Thumbnails keep the notice's icon and leave its text to screen readers. */
/* A notice has no content of its own to size the box, so it can always measure its width. */
[data-cl-widget="asset"][data-cl-sized], [data-cl-widget="asset"][data-cl-kind="unavailable"], [data-cl-widget="asset"][data-cl-kind="age-restricted"],
[data-cl-widget="asset"][data-cl-state="error"] { container-type: inline-size; }
@container (max-width: 119px) {
  [data-cl-part="asset-label"], [data-cl-part="asset-notice"] > strong, [data-cl-part="asset-notice"] > p:not(:has(svg)) {
    position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
  }
}
[data-cl-part="asset-notice"] strong { font-weight: 600; }
[data-cl-part="asset-notice"] [data-cl-button] { margin-top: 4px; }
[data-cl-widget="asset"][data-cl-state="error"] [data-cl-part="asset-notice"], [data-cl-widget="asset"][data-cl-kind="unavailable"] [data-cl-part="asset-notice"] {
  color: var(--calmlens-muted);
  background: linear-gradient(color-mix(in srgb, currentColor 6%, transparent) 0 0), var(--calmlens-surface);
  border: 1px solid var(--calmlens-border);
  border-radius: inherit;
}
`;

/** The complete stylesheet for web components, Vue and Svelte. React includes only the parts it uses. */
export const CALMLENS_STYLES = /* @__PURE__ */ [
  WIDGET_STYLES,
  UPLOADER_STYLES,
  ASSET_STYLES,
  MEDIA_STYLES,
  PICKER_STYLES,
  VIEWER_RULES,
  COMPOSER_RULES,
  COMMENT_RULES,
  REVIEW_RULES,
  CHAT_RULES,
  REPORT_RULES,
  PHOTO_EDITOR_RULES,
  REVIEW_QUEUE_RULES,
].join("");
