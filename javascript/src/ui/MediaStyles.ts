/** Styles for `CalmLensImage`, `CalmLensVideo` and the media picker, part of `CALMLENS_STYLES`. */
export const MEDIA_STYLES = `
/* The placeholder shows behind the image until it loads, then goes, so transparent images show the page. */
[data-cl-widget="image"] { max-width: 100%; height: auto; }
[data-cl-widget="image"]:not([data-cl-loaded]) {
  background: var(--calmlens-placeholder) center / cover no-repeat;
}
[data-cl-widget="video"] { display: block; max-width: 100%; height: auto; background: #000; border-radius: var(--calmlens-media-radius, 0); }

`;

export const PICKER_STYLES = `
[data-cl-widget="picker"] { display: grid; gap: 12px; min-width: 0; }
[data-cl-widget="picker"] *::before { box-sizing: border-box; }
[data-cl-widget="picker"] [hidden] { display: none !important; }
[data-cl-part="picker-search"] { width: 100%; padding: 8px 12px; font-size: max(1rem, 1em); }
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
[data-cl-part="picker-folder"]:hover { border-color: var(--calmlens-accent); }
[data-cl-part="picker-grid"] {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--calmlens-picker-tile, 120px), 1fr)); gap: 8px;
}
[data-cl-part="picker-item"] {
  position: relative; display: grid; gap: 6px; padding: 6px; cursor: pointer; min-width: 0;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius); background: var(--calmlens-surface);
  content-visibility: auto; contain-intrinsic-size: auto 156px;
}
[data-cl-part="picker-item"]:hover { border-color: color-mix(in srgb, var(--calmlens-accent) 50%, var(--calmlens-border)); }
[data-cl-part="picker-item"][aria-selected="true"] {
  border-color: var(--calmlens-accent); box-shadow: inset 0 0 0 1px var(--calmlens-accent);
  background: color-mix(in srgb, var(--calmlens-accent) 8%, var(--calmlens-surface));
}
[data-cl-part="picker-thumb"] {
  display: grid; place-items: center; width: 100%; aspect-ratio: 1; object-fit: cover;
  border-radius: var(--calmlens-control-radius); background: var(--calmlens-surface);
}
[data-cl-part="picker-check"] {
  position: absolute; inset-block-start: 10px; inset-inline-end: 10px; display: none; place-items: center; width: 24px; height: 24px;
  border-radius: 50%; background: var(--calmlens-accent); color: var(--calmlens-accent-text);
}
[data-cl-part="picker-check"] svg { width: 14px; height: 14px; stroke-width: 3; }
[data-cl-part="picker-item"][aria-selected="true"] [data-cl-part="picker-check"] { display: grid; }
[data-cl-part="picker-name"] { font-size: 0.8125em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* Placeholder tiles while a page loads: the tiles' own box, with a bar for the name. */
[data-cl-part="picker-grid"][data-cl-placeholder] [data-cl-part="picker-item"] { cursor: default; border-color: var(--calmlens-border); }
[data-cl-part="picker-grid"][data-cl-placeholder] [data-cl-part="picker-name"] {
  inline-size: 70%; border-radius: 999px; background: var(--calmlens-border);
}
[data-cl-part="picker-more"] { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: center; }
[data-cl-part="picker-status"] { margin: 0; color: var(--calmlens-muted); font-size: 0.875em; }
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
`;
