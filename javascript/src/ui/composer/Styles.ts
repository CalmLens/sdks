import { WIDGET_STYLES } from "../WidgetStyles";

/**
 * Shared styles for `CalmLensComposer` and the composers inside `CalmLensComments`.
 */
export const COMPOSER_RULES = `
.calmlens-composer { display: grid; gap: 8px; }
.calmlens-composer__sr {
  position: absolute; inline-size: 1px; block-size: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0;
}
.calmlens-composer__input {
  inline-size: 100%; min-block-size: 3em; padding-block: 10px; padding-inline: 12px;
  resize: vertical; line-height: 1.5; font-size: max(1rem, 1em);
}
.calmlens-composer__buttons { display: flex; flex-wrap: wrap; gap: 8px; }
/* Keep actions in flow so a longer submitting label or a wrapped toolbar grows the box. */
.calmlens-composer__box {
  min-inline-size: 0;
  transition: border-color 150ms, background-color 150ms;
}
.calmlens-composer__box[data-dragging] {
  border-color: var(--calmlens-accent);
  background: linear-gradient(color-mix(in srgb, var(--calmlens-accent) 6%, transparent) 0 0), var(--calmlens-surface);
}
.calmlens-composer__box > .calmlens-composer__input {
  display: block; border: 0; background: transparent;
  field-sizing: content; min-block-size: calc(var(--calmlens-composer-rows, 2) * 1lh + 20px); max-block-size: 14lh;
}
@supports (field-sizing: content) {
  .calmlens-composer__box > .calmlens-composer__input { resize: none; }
}
.calmlens-composer__box:has(> .calmlens-composer__input:focus-visible) > .calmlens-composer__input { outline: none; }
.calmlens-composer__box:has(> .calmlens-composer__input:focus-visible) {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset);
}
.calmlens-composer__footer {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 8px;
  padding: 8px; padding-block-start: 0;
}
.calmlens-composer__footer .calmlens-composer__buttons { justify-content: flex-end; min-inline-size: 0; }
.calmlens-composer__footer .calmlens-composer__attachments { margin-inline-end: auto; min-inline-size: 0; }
.calmlens-composer__footer .calmlens-button { max-inline-size: 100%; white-space: normal; overflow-wrap: anywhere; }
.calmlens-composer__attachments { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; max-inline-size: 100%; }
.calmlens-composer__action.calmlens-composer__attach {
  display: inline-grid; place-items: center; inline-size: 36px; block-size: 36px;
  padding: 0; color: var(--calmlens-muted); border-radius: var(--calmlens-control-radius);
}
.calmlens-composer__attach svg { width: 20px; height: 20px; }
.calmlens-composer__attach:hover:not(:disabled) { color: var(--calmlens-accent); }
.calmlens-composer__box > .calmlens-composer__attachment-list {
  padding: 0 12px 8px;
}
.calmlens-composer__attachment-list {
  list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px;
  max-inline-size: 100%; min-inline-size: 0;
}
.calmlens-composer__attachment {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 6px;
  padding: 4px; font-size: 0.875em; max-inline-size: min(100%, 14rem); min-inline-size: 0;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-control-radius);
  background: var(--calmlens-surface);
}
.calmlens-composer__thumbnail { display: grid; place-items: center; position: relative; border-radius: 50%; }
.calmlens-composer__attachment .calmlens-composer__thumbnail {
  inline-size: 40px; block-size: 40px; overflow: hidden;
  grid-template: minmax(0, 1fr) / minmax(0, 1fr);
  border-radius: calc(var(--calmlens-control-radius) / 2);
  color: var(--calmlens-muted); background: color-mix(in srgb, currentColor 5%, var(--calmlens-surface));
}
.calmlens-composer__thumbnail > * { grid-area: 1 / 1; }
.calmlens-composer__attachment img {
  display: block; inline-size: 100%; block-size: 100%; min-inline-size: 0; min-block-size: 0;
  object-fit: cover; border-radius: inherit;
}
.calmlens-composer__thumbnail:has(.calmlens-spinner)::before {
  content: ""; position: absolute; inset: 0; background: rgb(0 0 0 / 55%); border-radius: inherit;
}
.calmlens-composer__thumbnail .calmlens-spinner { position: relative; color: white; font-size: 1rem; }
.calmlens-composer__filename { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.calmlens-composer__attachment .calmlens-composer__action { grid-area: 1 / 3; padding: 6px; }
.calmlens-composer__attachment .calmlens-composer__error { grid-column: 1 / -1; overflow-wrap: anywhere; }
.calmlens-composer__attachment[data-stage="failed"] { border-color: var(--calmlens-danger); }
.calmlens-composer__error { margin: 0; font-size: 0.875em; color: var(--calmlens-danger); }
.calmlens-composer__error:focus { outline: none; }
@media (prefers-reduced-motion: reduce) {
  .calmlens-composer__box { transition: none; }
}
`;

export const COMPOSER_STYLES = /* @__PURE__ */ [WIDGET_STYLES, COMPOSER_RULES].join("");
