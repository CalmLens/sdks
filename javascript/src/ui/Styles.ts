import { COMMENT_RULES } from "./comments/Styles";
import { MEDIA_STYLES, PICKER_STYLES } from "./MediaStyles";
import { VIEWER_RULES } from "./viewers/ViewerStyles";
import { WIDGET_STYLES } from "./WidgetStyles";

export const UPLOADER_STYLES = `
.calmlens-uploader { display: grid; gap: 12px; }
.calmlens-uploader > [hidden],
.calmlens-uploader .calmlens-upload [hidden] { display: none; }
/* A set line height, not the font's own, so the site theme's font arriving after the dropzone is
   drawn doesn't change its height. */
.calmlens-dropzone {
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px;
  padding: 40px 24px; text-align: center; line-height: 1.25;
  border: 1.5px dashed var(--calmlens-border); border-radius: var(--calmlens-radius);
  background: var(--calmlens-surface); cursor: pointer;
  transition: border-color 200ms ease-in-out, background-color 200ms ease-in-out;
}
/* Hover and drag tint the surface rather than replace it, so the dropzone keeps its fill (a dark
   theme's surface on a light page, say) instead of showing the page through. */
.calmlens-dropzone:hover, .calmlens-dropzone:focus-within {
  border-color: color-mix(in srgb, var(--calmlens-accent) 30%, transparent);
  background: linear-gradient(color-mix(in srgb, var(--calmlens-accent) 4%, transparent) 0 0), var(--calmlens-surface);
}
.calmlens-dropzone[data-dragging] {
  border-color: var(--calmlens-accent);
  background: linear-gradient(color-mix(in srgb, var(--calmlens-accent) 9%, transparent) 0 0), var(--calmlens-surface);
}
.calmlens-dropzone[data-disabled] {
  cursor: not-allowed; border-color: var(--calmlens-border); background: none; color: var(--calmlens-muted);
}
.calmlens-dropzone__icon {
  display: grid; place-items: center; width: 48px; height: 48px; border-radius: 50%;
  color: var(--calmlens-accent); background: color-mix(in srgb, var(--calmlens-accent) 10%, transparent);
  transition: transform 200ms;
}
.calmlens-dropzone[data-disabled] .calmlens-dropzone__icon { color: inherit; background: var(--calmlens-surface); }
.calmlens-dropzone[data-dragging] .calmlens-dropzone__icon { transform: scale(1.1); }
.calmlens-dropzone__text { display: grid; gap: 4px; }
.calmlens-dropzone__actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
.calmlens-dropzone__actions .calmlens-button { display: inline-flex; align-items: center; gap: 6px; }
/* The camera button shows only where the main pointer is touch: phones and tablets. */
@media not (pointer: coarse) { .calmlens-camera-button { display: none !important; } }
.calmlens-dropzone__title { font-weight: 500; margin: 0; }
.calmlens-dropzone__hint { font-size: 0.875em; margin: 0; color: var(--calmlens-muted); }
.calmlens-uploads { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.calmlens-upload {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 12px; padding: 12px;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius); background: var(--calmlens-background);
}
/* A finished file's outcome is a dot in its status colour before the message. */
.calmlens-upload[data-outcome] .calmlens-upload__message::before {
  content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 8px; border-radius: 50%;
  vertical-align: 0.05em;
}
.calmlens-upload[data-outcome="accepted"] .calmlens-upload__message::before { background: var(--calmlens-success); }
.calmlens-upload[data-outcome="restricted"] .calmlens-upload__message::before { background: var(--calmlens-warning); }
.calmlens-upload[data-outcome="rejected"] .calmlens-upload__message::before { background: var(--calmlens-danger); }
.calmlens-upload__thumb {
  width: 40px; height: 40px; border-radius: 8px; object-fit: cover; display: grid; place-items: center;
  background: var(--calmlens-surface); border: 1px solid var(--calmlens-border);
  font-size: 0.6875em; font-weight: 700; text-transform: uppercase; overflow: hidden;
}
.calmlens-upload__thumb[data-kind="file"] { background: none; border: none; }
.calmlens-upload[data-outcome="rejected"] img.calmlens-upload__thumb { filter: blur(6px); }
.calmlens-upload__body { min-width: 0; display: grid; gap: 4px; }
.calmlens-upload__name { font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.calmlens-upload__size { font-size: 0.875em; color: var(--calmlens-muted); }
.calmlens-upload__message { font-size: 0.875em; margin: 0; }
.calmlens-progress {
  appearance: none; display: block; inline-size: 100%; block-size: 4px;
  border: 0; border-radius: 2px; overflow: clip; background: var(--calmlens-border);
  container-type: inline-size;
}
.calmlens-progress::-webkit-progress-bar { background: transparent; }
.calmlens-progress::-webkit-progress-value {
  background: var(--calmlens-accent); border-radius: 2px; animation: var(--calmlens-progress-animation, none);
}
.calmlens-progress::-moz-progress-bar {
  background: var(--calmlens-accent); border-radius: 2px; animation: var(--calmlens-progress-animation, none);
}
.calmlens-progress:indeterminate {
  --calmlens-progress-animation: calmlens-indeterminate 1.1s ease-in-out infinite;
}
.calmlens-progress:indeterminate:where(:dir(rtl)) {
  --calmlens-progress-animation: calmlens-indeterminate 1.1s ease-in-out infinite reverse;
}
@keyframes calmlens-indeterminate {
  from, to { inline-size: 35%; margin-right: auto; }
  from { translate: -100%; }
  to { translate: 100cqi; }
}
@keyframes calmlens-indeterminate-still {
  from, to { inline-size: 35%; margin-inline: auto; }
}
.calmlens-upload__actions { display: flex; gap: 8px; align-items: center; }
.calmlens-icon-button {
  display: grid; place-items: center; width: 30px; height: 30px; padding: 0; border-radius: var(--calmlens-control-radius); cursor: pointer;
  border: 1px solid transparent; background: none; color: inherit;
}
.calmlens-icon-button:hover { background: color-mix(in srgb, var(--calmlens-accent) 8%, transparent); border-color: var(--calmlens-border); }
@media (prefers-reduced-motion: reduce) {
  .calmlens-dropzone, .calmlens-dropzone__icon { transition: none; }
  .calmlens-progress:indeterminate {
    --calmlens-progress-animation: calmlens-indeterminate-still 1s both;
  }
}

`;

export const ASSET_STYLES = `
.calmlens-asset {
  position: relative; display: block; overflow: hidden; margin: 0; border-radius: var(--calmlens-media-radius, 0);
  background: var(--calmlens-surface);
}
/* The average colour stands in while the content loads; transparent content and notices show the surface. */
.calmlens-asset:not([data-state="loaded"], [data-state="error"], [data-kind="unavailable"]) { background-color: var(--calmlens-average-color, var(--calmlens-surface)); }
.calmlens-asset__placeholder, .calmlens-asset__content {
  position: absolute; inset: 0; width: 100%; height: 100%; object-fit: var(--calmlens-fit, contain);
  object-position: var(--calmlens-position, center);
}
.calmlens-asset:not([data-sized]) .calmlens-asset__content { position: relative; height: auto; }
.calmlens-asset:not([data-sized])[data-kind="age-restricted"], .calmlens-asset:not([data-sized])[data-kind="unavailable"],
.calmlens-asset:not([data-sized])[data-state="error"] { min-height: 160px; }
.calmlens-asset__placeholder { transform: scale(1.1); filter: blur(12px); opacity: 1; pointer-events: none; }
.calmlens-asset__content { opacity: 0; }
.calmlens-asset[data-state="loaded"] .calmlens-asset__content { opacity: 1; }
.calmlens-asset[data-state="loaded"]:not([data-kind="age-restricted"]) .calmlens-asset__placeholder { opacity: 0; visibility: hidden; }
@media (prefers-reduced-motion: no-preference) {
  .calmlens-asset[data-state="loaded"]:not([data-instant]) { transition: background-color 250ms; }
  .calmlens-asset[data-state="loaded"]:not([data-instant]) .calmlens-asset__content { transition: opacity 250ms; }
  .calmlens-asset[data-state="loaded"]:not([data-kind="age-restricted"], [data-instant]) .calmlens-asset__placeholder {
    transition: opacity 250ms, visibility 0s linear 250ms;
  }
}
.calmlens-asset[data-kind="video"] .calmlens-asset__content, .calmlens-asset[data-kind="audio"] .calmlens-asset__content { opacity: 1; }
/* Documents, text and spreadsheets fill the box with their viewer; a document shows its first
   page's still and an open link until the viewer loads. */
.calmlens-asset__viewer { position: absolute; inset: 0; }
/* A default height only: any height the page gives the element (a class, a style) wins. */
:where(.calmlens-asset:not([data-sized]):is([data-kind="document"], [data-kind="text"], [data-kind="spreadsheet"])) { height: 480px; }
.calmlens-asset[data-kind="document"] .calmlens-asset__content { opacity: 1; }
.calmlens-asset__open { position: absolute; right: 8px; bottom: 8px; text-decoration: none; }
/* A website's screenshot scrolls beneath the link to its page. */
.calmlens-asset[data-kind="website"] { display: flex; flex-direction: column; }
.calmlens-asset__bar { position: relative; z-index: 1; padding: 8px; }
.calmlens-asset__scroll { position: relative; flex: 1; overflow: auto; }
.calmlens-asset[data-kind="website"] .calmlens-asset__content { position: relative; height: auto; object-fit: initial; }
.calmlens-asset__file { position: absolute; inset: 0; display: grid; place-items: center; }
.calmlens-asset:not([data-sized])[data-kind="file"], .calmlens-asset:not([data-sized])[data-kind="pending"] { min-height: 160px; }
.calmlens-asset[data-kind="audio"] { background: none; display: grid; gap: 8px; }
.calmlens-asset[data-kind="audio"] .calmlens-asset__content { position: static; height: auto; }
/* Audio's waveform: the preview still, with the played part of its peaks in the accent colour. */
.calmlens-asset__waveform {
  position: relative; height: var(--calmlens-waveform-height, 64px); border-radius: var(--calmlens-media-radius, 0);
  overflow: hidden; background: var(--calmlens-surface);
}
.calmlens-asset__wave { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; }
.calmlens-asset__progress, .calmlens-asset__peaks { position: absolute; inset: 0; pointer-events: none; }
.calmlens-asset__peaks { display: flex; align-items: center; gap: 1px; }
.calmlens-asset__peaks > span { flex: 1 1 0; min-width: 1px; border-radius: 1px; background: var(--calmlens-border); }
.calmlens-asset__wave ~ .calmlens-asset__progress .calmlens-asset__peaks:not([data-played]) { visibility: hidden; }
.calmlens-asset__peaks[data-played] { clip-path: inset(0 calc(100% - var(--calmlens-played, 0%)) 0 0); }
.calmlens-asset__peaks[data-played] > span { background: var(--calmlens-accent); }
.calmlens-asset__notice {
  position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; gap: 6px;
  padding: 12px; text-align: center; color: #fff; background: rgba(0, 0, 0, 0.45);
}
.calmlens-asset__notice p { margin: 0; display: flex; gap: 6px; align-items: center; }
/* Thumbnails keep the notice's icon and leave its text to screen readers. */
/* A notice has no content of its own to size the box, so it can always measure its width. */
.calmlens-asset[data-sized], .calmlens-asset[data-kind="unavailable"], .calmlens-asset[data-kind="age-restricted"],
.calmlens-asset[data-state="error"] { container-type: inline-size; }
@container (max-width: 119px) {
  .calmlens-asset__label, .calmlens-asset__notice > strong, .calmlens-asset__notice > p:not(:has(svg)) {
    position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
  }
}
.calmlens-asset__notice strong { font-weight: 600; }
.calmlens-asset__notice .calmlens-button { margin-top: 4px; border-color: #fff; background: #fff; color: #111; }
.calmlens-asset__notice .calmlens-button:hover:not(:disabled) { filter: brightness(0.92); }
.calmlens-asset[data-state="error"] .calmlens-asset__notice, .calmlens-asset[data-kind="unavailable"] .calmlens-asset__notice {
  color: inherit; background: var(--calmlens-surface);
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
  COMMENT_RULES,
].join("");
