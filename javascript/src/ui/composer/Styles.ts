import { inComponentLayer } from "../StyleLayer";
import { WIDGET_STYLES } from "../WidgetStyles";

/**
 * Shared styles for `CalmLensComposer` and the composers inside `CalmLensComments`.
 */
export const COMPOSER_RULES = /* @__PURE__ */ inComponentLayer(`
[data-cl-part="composer"] { display: grid; gap: 8px; }
[data-cl-part="composer-input"] {
  inline-size: 100%; min-block-size: 3em; padding-block: 10px; padding-inline: 12px;
  resize: vertical; line-height: 1.5; font-size: max(1rem, 1em);
}
[data-cl-part="composer-buttons"] { display: flex; flex-wrap: wrap; gap: 8px; }
/* Keep actions in flow so a longer submitting label or a wrapped toolbar grows the box. */
[data-cl-part="composer-box"] {
  min-inline-size: 0;
  transition: border-color 150ms, background-color 150ms;
}
[data-cl-part="composer-box"][data-cl-dragging] {
  border-color: var(--calmlens-primary);
  background: linear-gradient(color-mix(in srgb, var(--calmlens-primary) 6%, transparent) 0 0), var(--calmlens-surface);
}
[data-cl-part="composer-box"] > [data-cl-part="composer-input"] {
  display: block; border: 0; background: transparent;
  field-sizing: content; min-block-size: calc(var(--calmlens-composer-rows, 2) * 1lh + 20px); max-block-size: 14lh;
}
[data-cl-part="composer-input"][rows="1"] { --calmlens-composer-rows: 1; }
[data-cl-part="composer-input"][rows="3"] { --calmlens-composer-rows: 3; }
[data-cl-part="composer-input"][rows="4"] { --calmlens-composer-rows: 4; }
[data-cl-part="composer-input"][rows="5"] { --calmlens-composer-rows: 5; }
[data-cl-part="composer-input"][rows="6"] { --calmlens-composer-rows: 6; }
[data-cl-part="composer-input"][rows="7"] { --calmlens-composer-rows: 7; }
[data-cl-part="composer-input"][rows="8"] { --calmlens-composer-rows: 8; }
@supports (field-sizing: content) {
  [data-cl-part="composer-box"] > [data-cl-part="composer-input"] { resize: none; }
}
[data-cl-part="composer-box"]:has(> [data-cl-part="composer-input"]:focus-visible) > [data-cl-part="composer-input"] { outline: none; }
[data-cl-part="composer-box"]:has(> [data-cl-part="composer-input"]:focus-visible) {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset);
}
[data-cl-part="composer-footer"] {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px;
  padding: 8px; padding-block-start: 0;
}
[data-cl-part="composer-footer"] [data-cl-part="composer-buttons"] { justify-content: flex-end; min-inline-size: 0; }
[data-cl-part="composer-footer"] [data-cl-part="composer-attachments"] { margin-inline-end: auto; min-inline-size: 0; }
[data-cl-part="composer-footer"] [data-cl-button] { max-inline-size: 100%; white-space: normal; overflow-wrap: anywhere; }
[data-cl-part="composer-attachments"] { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; max-inline-size: 100%; }
[data-cl-button][data-cl-part="composer-attach"] {
  display: inline-grid; place-items: center; inline-size: 36px; block-size: 36px;
  padding: 0; color: var(--calmlens-muted); border-radius: var(--calmlens-control-radius);
}
[data-cl-part="composer-attach"] svg { width: 20px; height: 20px; }
[data-cl-button][data-cl-part="composer-attach"]:hover:not(:disabled) { color: var(--calmlens-primary); }
[data-cl-part="composer-box"] > [data-cl-part="composer-attachment-list"] {
  padding: 0 12px 8px;
}
[data-cl-part="composer-attachment-list"] {
  list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px;
  max-inline-size: 100%; min-inline-size: 0;
}
[data-cl-part="composer-attachment"] {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 6px;
  padding: 4px; font-size: 0.875em; max-inline-size: min(100%, 14rem); min-inline-size: 0;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-control-radius);
  background: var(--calmlens-surface);
}
[data-cl-part="composer-thumbnail"] { display: grid; place-items: center; position: relative; border-radius: 50%; }
[data-cl-part="composer-attachment"] [data-cl-part="composer-thumbnail"] {
  inline-size: 40px; block-size: 40px; overflow: hidden; overflow: clip; isolation: isolate;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  border: 1px solid var(--calmlens-border);
  border-radius: calc(var(--calmlens-control-radius) / 2);
  color: var(--calmlens-muted); background: color-mix(in srgb, currentColor 5%, var(--calmlens-surface));
}
[data-cl-part="composer-thumbnail"] > * { grid-area: 1 / 1; }
[data-cl-part="composer-attachment"] img {
  display: block; inline-size: 100%; block-size: 100%; min-inline-size: 0; min-block-size: 0;
  object-fit: cover; border-radius: inherit;
}
[data-cl-part="composer-thumbnail"]:has([data-cl-part="spinner"])::before {
  content: ""; position: absolute; inset: 0; background: rgb(0 0 0 / 55%); border-radius: inherit;
}
[data-cl-part="composer-thumbnail"] [data-cl-part="spinner"] { position: relative; color: white; font-size: 1rem; }
[data-cl-part="composer-filename"] { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-cl-part="composer-attachment"] > [data-cl-part="composer-action"] { grid-area: 1 / 3; }
[data-cl-part="composer-attachment-actions"] { grid-area: 1 / 3; display: inline-flex; align-items: center; gap: 2px; }
[data-cl-part="composer-attachment"] [data-cl-part="composer-action"] { padding: 6px; }
[data-cl-part="composer-attachment"] [data-cl-part="composer-error"] { grid-column: 1 / -1; overflow-wrap: anywhere; }
[data-cl-part="composer-attachment"][data-cl-stage="failed"] {
  border-color: var(--calmlens-danger-border);
  background: linear-gradient(color-mix(in srgb, var(--calmlens-danger) 4%, transparent) 0 0), var(--calmlens-surface);
}
[data-cl-part="composer-attachment"][data-cl-stage="failed"] [data-cl-part="composer-error"] {
  display: flex; align-items: flex-start; gap: 6px;
}
[data-cl-part="composer-attachment"][data-cl-stage="failed"] [data-cl-part="status-icon"] {
  flex: none; width: 14px; height: 14px; margin-top: 0.16em; color: var(--calmlens-danger);
}
[data-cl-part="composer-attachment"][data-cl-stage="failed"] [data-cl-part="composer-thumbnail"] > img {
  position: absolute; inset: -14px; inline-size: calc(100% + 28px); block-size: calc(100% + 28px);
  max-inline-size: none; max-block-size: none; border-radius: 0; filter: blur(6px);
}
[data-cl-part="composer-box"]:has(> [data-cl-part="composer-input"][aria-invalid="true"]) { border-color: var(--calmlens-danger-border); }
span[data-cl-part="composer-error"] { margin: 0; font-size: 0.875em; color: var(--calmlens-danger); }
@media (prefers-reduced-motion: reduce) {
  [data-cl-part="composer-box"] { transition: none; }
}
`);

export const COMPOSER_STYLES = /* @__PURE__ */ [WIDGET_STYLES, COMPOSER_RULES].join("");
