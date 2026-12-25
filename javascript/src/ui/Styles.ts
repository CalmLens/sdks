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
[data-cl-part="crop-frame"] {
  display: grid; place-items: center; overflow: hidden; border-radius: var(--calmlens-radius);
  background: repeating-conic-gradient(#d4d4d4 0 25%, #fff 0 50%) 0 0 / 16px 16px;
}
[data-cl-part="crop-stage"] { position: relative; overflow: hidden; max-inline-size: 100%; line-height: 0; }
[data-cl-part="crop-image"] {
  display: block; inline-size: auto; block-size: auto; max-inline-size: 100%;
  max-block-size: min(60vh, 400px); user-select: none; pointer-events: none;
}
/* The shadow dims what is left out. */
[data-cl-part="crop-area"] {
  position: absolute; cursor: move; touch-action: none; outline: 2px solid #fff; outline-offset: -2px;
  box-shadow: 0 0 0 9999px rgb(0 0 0 / 0.55);
}
[data-cl-part="crop-area"][data-cl-shape="circle"] { outline: none; border-radius: 50%; border: 2px solid #fff; }
[data-cl-widget="uploader"] [data-cl-part="crop-area"]:focus-visible { outline: 3px solid var(--calmlens-focus-ring); outline-offset: -3px; }
[data-cl-part="crop-corner"] {
  position: absolute; inline-size: 28px; block-size: 28px; touch-action: none;
}
[data-cl-part="crop-corner"]::after {
  content: ""; position: absolute; inset: 6px; border-radius: 50%; background: #fff;
  border: 2px solid var(--calmlens-accent); box-shadow: 0 1px 3px rgb(0 0 0 / 0.4);
}
[data-cl-corner="nw"] { left: 0; top: 0; cursor: nwse-resize; }
[data-cl-corner="ne"] { right: 0; top: 0; cursor: nesw-resize; }
[data-cl-corner="sw"] { left: 0; bottom: 0; cursor: nesw-resize; }
[data-cl-corner="se"] { right: 0; bottom: 0; cursor: nwse-resize; }
[data-cl-part="crop-bar"], [data-cl-part="crop-shapes"], [data-cl-part="crop-actions"] {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
}
[data-cl-part="crop-shapes"] [aria-pressed="true"] {
  border-color: var(--calmlens-accent); background: color-mix(in srgb, var(--calmlens-accent) 10%, transparent);
}
[data-cl-part="crop-size"] { font-size: 0.875em; color: var(--calmlens-muted); font-variant-numeric: tabular-nums; }
[data-cl-part="crop-actions"] { margin-inline-start: auto; }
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
