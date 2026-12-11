/** Styles for `CalmLensImage`, `CalmLensVideo` and the media picker, part of `CALMLENS_STYLES`. */
export const MEDIA_STYLES = `
/* The placeholder shows behind the image until it loads, then goes, so transparent images show the page. */
.calmlens-image { max-width: 100%; height: auto; }
.calmlens-image:not([data-loaded]) {
  background: var(--calmlens-placeholder) center / cover no-repeat;
}
.calmlens-video { display: block; max-width: 100%; height: auto; background: #000; border-radius: var(--calmlens-media-radius, 0); }

.calmlens-picker { display: grid; gap: 12px; min-width: 0; }
.calmlens-picker *, .calmlens-picker *::before { box-sizing: border-box; }
.calmlens-picker [hidden] { display: none !important; }
.calmlens-picker__search {
  width: 100%; font: inherit; color: inherit; padding: 8px 12px; border-radius: 8px;
  border: 1px solid var(--calmlens-border); background: var(--calmlens-background);
}
.calmlens-picker__search:focus-visible, .calmlens-picker__crumb:focus-visible, .calmlens-picker__folder:focus-visible,
.calmlens-picker__item:focus-visible {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset);
}
.calmlens-picker__path ol { display: flex; flex-wrap: wrap; gap: 4px; list-style: none; margin: 0; padding: 0; font-size: 0.875em; }
.calmlens-picker__path li + li::before { content: "/"; margin-right: 4px; color: var(--calmlens-muted); }
.calmlens-picker__crumb {
  font: inherit; color: var(--calmlens-muted); background: none; border: 0; padding: 2px 4px; border-radius: 4px; cursor: pointer;
}
.calmlens-picker__crumb[aria-current] { color: inherit; font-weight: 500; }
.calmlens-picker__folders { display: flex; flex-wrap: wrap; gap: 8px; list-style: none; margin: 0; padding: 0; }
.calmlens-picker__folder {
  display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 0.875em; color: inherit; cursor: pointer;
  padding: 6px 10px; border-radius: 8px; border: 1px solid var(--calmlens-border); background: var(--calmlens-surface);
}
.calmlens-picker__folder:hover { border-color: var(--calmlens-accent); }
.calmlens-picker__grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(var(--calmlens-picker-tile, 120px), 1fr)); gap: 8px;
}
.calmlens-picker__item {
  position: relative; display: grid; gap: 6px; padding: 6px; cursor: pointer; min-width: 0;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius); background: var(--calmlens-background);
}
.calmlens-picker__item:hover { border-color: color-mix(in srgb, var(--calmlens-accent) 50%, var(--calmlens-border)); }
.calmlens-picker__item[aria-selected="true"] {
  border-color: var(--calmlens-accent); box-shadow: inset 0 0 0 1px var(--calmlens-accent);
  background: color-mix(in srgb, var(--calmlens-accent) 8%, var(--calmlens-background));
}
.calmlens-picker__thumb {
  display: grid; place-items: center; width: 100%; aspect-ratio: 1; object-fit: cover;
  border-radius: calc(var(--calmlens-radius) - 4px); background: var(--calmlens-surface);
}
.calmlens-picker__check {
  position: absolute; top: 10px; right: 10px; display: none; place-items: center; width: 24px; height: 24px;
  border-radius: 50%; background: var(--calmlens-accent); color: var(--calmlens-accent-text);
}
.calmlens-picker__check svg { width: 14px; height: 14px; stroke-width: 3; }
.calmlens-picker__item[aria-selected="true"] .calmlens-picker__check { display: grid; }
.calmlens-picker__name { font-size: 0.8125em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
/* Placeholder tiles while a page loads: the tiles' own box, with a bar for the name. */
.calmlens-picker__grid[data-placeholder] .calmlens-picker__item { cursor: default; border-color: var(--calmlens-border); }
.calmlens-picker__grid[data-placeholder] .calmlens-picker__name {
  inline-size: 70%; border-radius: 999px; background: var(--calmlens-border);
}
.calmlens-picker__more { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: center; }
.calmlens-picker__status { margin: 0; color: var(--calmlens-muted); font-size: 0.875em; }
.calmlens-picker__footer { display: flex; gap: 8px; align-items: center; justify-content: flex-end; flex-wrap: wrap; }
.calmlens-picker__count { margin-right: auto; font-size: 0.875em; }
`;
