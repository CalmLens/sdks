import { inComponentLayer } from "../StyleLayer";
import { WIDGET_STYLES } from "../WidgetStyles";

export const PHOTO_EDITOR_RULES = /* @__PURE__ */ inComponentLayer(`
[data-cl-widget="photos"]:where(:not([data-cl-composed])) { container-type: inline-size; }
[data-cl-part="photos-list"] {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; margin: 0; padding: 0; list-style: none;
  max-inline-size: 36rem;
}
[data-cl-part="photos-slot"] {
  position: relative; aspect-ratio: 4 / 5; overflow: hidden; overflow: clip; display: grid; min-inline-size: 0;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius); background: var(--calmlens-surface);
}
[data-cl-part="photos-slot"]:first-child { grid-column: span 2; grid-row: span 2; }
[data-cl-part="photos-slot"][draggable="true"] { cursor: grab; }
[data-cl-part="photos-slot"][data-cl-dragging] { outline: 2px dashed var(--calmlens-primary); outline-offset: 2px; }
[data-cl-part="photos-slot"][data-cl-empty] { border: 1.5px dashed var(--calmlens-control-border); background: none; }
[data-cl-part="photos-slot"][data-cl-status="refused"] { border-color: var(--calmlens-danger); }
[data-cl-part="photos-slot"] > img {
  position: absolute; inset: 0; inline-size: 100%; block-size: 100%; object-fit: cover;
}
[data-cl-part="photos-slot"][data-cl-status="refused"] > img { filter: blur(12px); }
[data-cl-part="photos-missing"], [data-cl-part="photos-busy"] { place-self: center; color: var(--calmlens-muted); }
[data-cl-part="photos-busy"] {
  position: relative; display: grid; place-items: center; inline-size: 44px; block-size: 44px; border-radius: 50%;
  color: #fff; background: rgb(0 0 0 / 65%);
}
[data-cl-part="photos-add"] {
  display: grid; place-content: center; justify-items: center; gap: 6px; inline-size: 100%; padding: 8px;
  font: inherit; font-size: 0.875em; font-weight: 500; color: inherit; background: none; border: 0; cursor: pointer;
}
[data-cl-part="photos-add"]:hover:not(:disabled) { background: color-mix(in srgb, var(--calmlens-primary) 8%, transparent); }
[data-cl-part="photos-add"]:disabled { color: var(--calmlens-muted); cursor: not-allowed; }
[data-cl-part="photos-main"] {
  position: absolute; inset-block-start: 8px; inset-inline-start: 8px; padding: 3px 9px; font-size: 0.8125em; font-weight: 600;
  color: #111; background: #fff; border-radius: calc(var(--calmlens-control-radius) * 0.75);
}
[data-cl-part="photos-note"] {
  position: absolute; inset-inline: 0; inset-block-end: 0; margin: 0; padding: 8px 10px; font-size: 0.8125em; line-height: 1.35;
  color: #fff; background: rgb(0 0 0 / 78%);
}
[data-cl-part="photos-note"] > p { margin: 0; }
[data-cl-part="photos-note"] > [data-cl-button] { margin-block-start: 6px; color: #fff; border-color: #fff; background: none; }
[data-cl-part="photos-moves"] ~ [data-cl-part="photos-note"], [data-cl-part="photos-slot"]:has(> [data-cl-part="photos-moves"]) > [data-cl-part="photos-note"] {
  padding-block-end: 48px;
}
[data-cl-part="photos-moves"] { position: absolute; inset-block-end: 6px; inset-inline: 6px; display: flex; justify-content: space-between; }
[data-cl-part="photos-action"] {
  display: grid; place-items: center; inline-size: 34px; block-size: 34px; padding: 0; cursor: pointer;
  color: #111; background: #fff; border: 1px solid rgb(0 0 0 / 20%); border-radius: 50%;
}
[data-cl-part="photos-slot"] > [data-cl-part="photos-action"] { position: absolute; inset-block-start: 6px; inset-inline-end: 6px; }
[data-cl-part="photos-action"]:hover:not(:disabled) { background: #e8e8e8; }
[data-cl-part="photos-moves"] > [data-cl-part="photos-action"]:disabled { visibility: hidden; }
:is([data-cl-part="photos-action"], [data-cl-part="photos-add"]):focus-visible {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: -4px;
}
[data-cl-part="photos-action"]:focus-visible { outline-offset: 0; box-shadow: 0 0 0 4px #fff; }
[data-cl-part="photos-error"] { margin-block-start: 12px; }
:dir(rtl) > [data-cl-part="photos-action"] > svg { transform: scaleX(-1); }
@container (max-width: 26rem) {
  [data-cl-part="photos-list"] { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  [data-cl-part="photos-slot"]:first-child { grid-row: auto; }
}
`);

export const PHOTO_EDITOR_STYLES = /* @__PURE__ */ [WIDGET_STYLES, PHOTO_EDITOR_RULES].join("");
