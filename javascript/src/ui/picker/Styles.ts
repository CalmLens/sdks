import { inComponentLayer } from "../StyleLayer";

export const PICKER_STYLES = /* @__PURE__ */ inComponentLayer(`
[data-cl-widget="picker"]:where(:not([data-cl-composed])), [data-cl-part="picker-browse"], [data-cl-part="picker-panel"] { display: grid; gap: 12px; min-width: 0; }
[data-cl-part="picker-source"] { display: grid; gap: 12px; min-width: 0; }
[data-cl-part="picker-source"] + [data-cl-part="picker-source"] { margin-block-start: 12px; }
[data-cl-part="picker-source-head"] { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
[data-cl-part="picker-browse"][data-cl-dragging] { outline: 2px dashed var(--calmlens-primary); outline-offset: 6px; border-radius: var(--calmlens-radius); }
[data-cl-part="picker-panel"]:focus { outline: none; }
[data-cl-part="picker-toolbar"] { display: flex; gap: 8px; align-items: center; }
[data-cl-widget="picker"] *::before { box-sizing: border-box; }
[data-cl-widget="picker"] [hidden] { display: none !important; }
[data-cl-part="picker-search"] { flex: 1; width: 100%; min-width: 0; padding: 8px 12px; font-size: max(1rem, 1em); }
[data-cl-part="picker-path"] ol { display: flex; flex-wrap: wrap; gap: 4px; list-style: none; margin: 0; padding: 0; font-size: 0.875em; }
[data-cl-part="picker-path"] li + li::before { content: "/"; margin-inline-end: 4px; color: var(--calmlens-muted); }
[data-cl-part="picker-crumb"] {
  font: inherit; color: var(--calmlens-muted); background: none; border: 0; min-block-size: 32px; min-inline-size: 32px; padding: 4px 8px; border-radius: calc(var(--calmlens-control-radius) / 2); cursor: pointer;
}
[data-cl-part="picker-crumb"][aria-current] { color: inherit; font-weight: 500; }
[data-cl-part="picker-folders"] { display: flex; flex-wrap: wrap; gap: 8px; list-style: none; margin: 0; padding: 0; }
[data-cl-part="picker-folder"] {
  display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 0.875em; color: inherit; cursor: pointer;
  padding: 6px 10px; border-radius: var(--calmlens-control-radius); border: 1px solid var(--calmlens-border); background: var(--calmlens-surface);
}
[data-cl-part="picker-folder"]:hover { border-color: var(--calmlens-hover-border); }
[data-cl-part="picker-grid"] {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--calmlens-picker-tile, 120px), 1fr)); gap: 8px;
}
[data-cl-part="picker-item"] {
  position: relative; display: grid; align-content: start; gap: 6px; padding: 6px; cursor: pointer; min-width: 0;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius); background: var(--calmlens-surface);
  content-visibility: auto; contain-intrinsic-size: auto 156px;
}
[data-cl-part="picker-item"]:hover { border-color: var(--calmlens-hover-border); }
[data-cl-part="picker-item"][aria-selected="true"] {
  border-color: var(--calmlens-primary); box-shadow: inset 0 0 0 1px var(--calmlens-primary);
  background: color-mix(in srgb, var(--calmlens-primary) 8%, var(--calmlens-surface));
}
[data-cl-part="picker-thumb"] {
  display: grid; place-items: center; width: 100%; aspect-ratio: 1; object-fit: cover;
  border-radius: var(--calmlens-control-radius); background: var(--calmlens-surface);
}
[data-cl-part="picker-check"] {
  position: absolute; inset-block-start: 10px; inset-inline-end: 10px; display: none; place-items: center; width: 24px; height: 24px;
  border-radius: 50%; background: var(--calmlens-primary); color: var(--calmlens-primary-text);
}
[data-cl-part="picker-check"] svg { width: 14px; height: 14px; stroke-width: 3; }
[data-cl-part="picker-item"][aria-selected="true"] [data-cl-part="picker-check"] { display: grid; }
[data-cl-part="picker-name"] { font-size: 0.8125em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
[data-cl-part="picker-tag"] { font-size: 0.75em; color: var(--calmlens-muted); }
[data-cl-part="picker-item"][data-cl-state] [data-cl-part="picker-thumb"] { opacity: 0.6; }
[data-cl-part="picker-add"] { flex: none; display: inline-flex; align-items: center; gap: 6px; }
[data-cl-part="picker-uploads"] { display: grid; gap: 8px; list-style: none; margin: 0; padding: 0; }
[data-cl-part="picker-upload"] {
  display: flex; align-items: center; gap: 10px; padding: 8px;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius); background: var(--calmlens-surface);
}
[data-cl-part="picker-upload-thumb"] { flex: none; display: grid; place-items: center; width: 40px; height: 40px; object-fit: cover; border-radius: var(--calmlens-control-radius); }
[data-cl-part="picker-upload-body"] { flex: 1; min-width: 0; display: grid; gap: 4px; }
[data-cl-part="picker-upload-message"] { font-size: 0.8125em; color: var(--calmlens-muted); }
[data-cl-part="picker-upload"][data-cl-outcome="rejected"] [data-cl-part="picker-upload-message"] { color: var(--calmlens-danger); }
[data-cl-part="picker-upload"] progress { width: 100%; height: 4px; accent-color: var(--calmlens-primary); }
[data-cl-part="picker-preview"] { display: block; max-width: 100%; max-height: 200px; border-radius: var(--calmlens-radius); }
[data-cl-part="picker-title"] { margin: 0; font-weight: 600; overflow-wrap: anywhere; }
[data-cl-part="picker-body"], [data-cl-part="picker-error"] { margin: 0; font-size: 0.875em; }
[data-cl-part="picker-error"] { color: var(--calmlens-danger); }
[data-cl-part="picker-field"] { display: grid; gap: 4px; font-size: 0.875em; }
[data-cl-part="picker-input"] { width: 100%; padding: 8px 12px; font-size: max(1rem, 1em); }
textarea[data-cl-part="picker-input"] { resize: vertical; }
[data-cl-part="picker-footer"] [data-cl-tone="danger"] { color: var(--calmlens-danger); border-color: var(--calmlens-danger-border); }
[data-cl-part="picker-more"]:not([data-cl-notice]) { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: center; }
[data-cl-part="picker-more"]:not([data-cl-notice]) > [data-cl-part="picker-status"] { margin: 0; color: var(--calmlens-muted); font-size: 0.875em; }
[data-cl-part="picker-more"] > [data-cl-part="picker-status"][data-cl-state="error"] { color: var(--calmlens-danger); }
[data-cl-part="picker-footer"] { display: flex; gap: 8px; align-items: center; justify-content: flex-end; flex-wrap: wrap; }
[data-cl-part="picker-count"] { margin-inline-end: auto; font-size: 0.875em; }
@media (forced-colors: active) {
  [data-cl-part="picker-item"] { border-color: CanvasText; }
  [data-cl-part="picker-item"][aria-selected="true"] {
    outline: 2px solid Highlight; border-color: Highlight; background: Canvas;
  }
  [data-cl-part="picker-check"] {
    background: Highlight; color: HighlightText; border: 1px solid HighlightText; forced-color-adjust: none;
  }
}
`);
