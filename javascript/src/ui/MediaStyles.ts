/** Styles for `CalmLensAudio`, and for the waveform `CalmLensAsset` shows with audio. */
export const AUDIO_STYLES = `
[data-cl-widget="audio"] { display: grid; gap: 8px; max-width: 100%; }
[data-cl-widget="audio"] > audio { width: 100%; }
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
[data-cl-part="asset-waveform"][hidden] { display: none; }
`;

/** Styles for `CalmLensImage` and `CalmLensVideo`, part of `CALMLENS_STYLES`. */
export const MEDIA_STYLES = `
/* The placeholder shows behind the image until it loads, then goes, so transparent images show the page. */
[data-cl-widget="image"] { max-width: 100%; height: auto; }
[data-cl-widget="image"]:not([data-cl-loaded]) {
  background: var(--calmlens-placeholder) center / cover no-repeat;
}
[data-cl-widget="video"] { display: block; max-width: 100%; height: auto; background: #000; border-radius: var(--calmlens-media-radius, 0); }

`;

/** Pure media stylesheet entries: excludes base widget styles and interactive widget CSS. */
export const mediaSheets = [{ id: "media", css: MEDIA_STYLES }] as const;
