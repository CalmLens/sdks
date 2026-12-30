import { inComponentLayer } from "./StyleLayer";

/** Styles for `CalmLensAudio`, around its waveform. */
export const AUDIO_STYLES = /* @__PURE__ */ inComponentLayer(`
[data-cl-widget="audio"] { display: grid; gap: 8px; max-width: 100%; }
[data-cl-widget="audio"] > audio[controls] { width: 100%; }
`);

/** Styles for `CalmLensImage` and `CalmLensVideo`, part of `CALMLENS_STYLES`. */
export const MEDIA_STYLES = /* @__PURE__ */ inComponentLayer(`
/* The placeholder shows behind the image until it loads, then goes, so transparent images show the page. */
[data-cl-widget="image"] { max-width: 100%; height: auto; }
[data-cl-widget="image"]:not([data-cl-loaded]) {
  background: var(--calmlens-placeholder) center / cover no-repeat;
}
[data-cl-widget="video"] { display: block; max-width: 100%; height: auto; background: #000; border-radius: var(--calmlens-media-radius, 0); }
[data-cl-part="video-frame"] { position: relative; display: block; max-width: 100%; background: #000; border-radius: var(--calmlens-media-radius, 0); overflow: hidden; }
[data-cl-part="video-frame"] > video { display: block; width: 100%; height: auto; }
[data-cl-part="video-controls"] {
  display: flex; align-items: center; gap: 8px; padding: 8px 12px;
  color: #fff; background: rgba(0, 0, 0, 0.78); font-size: 0.8125rem;
}
[data-cl-part="video-controls"] button {
  appearance: none; border: 0; border-radius: 4px; padding: 4px 6px;
  display: inline-flex; align-items: center; justify-content: center; flex: none;
  background: transparent; color: inherit; font: inherit; cursor: pointer;
}
[data-cl-part="video-controls"] button svg { display: block; width: 18px; height: 18px; }
[data-cl-part="video-controls"] button:hover,
[data-cl-part="video-controls"] button:focus-visible { background: rgba(255, 255, 255, 0.16); outline: none; }
[data-cl-part="video-controls"] button[aria-pressed="true"] { background: rgba(255, 255, 255, 0.22); }
[data-cl-part="video-controls"] [hidden] { display: none; }
[data-cl-part="video-scrubber"] {
  position: relative; flex: 1 1 auto; height: 6px; border-radius: 999px;
  background: rgba(255, 255, 255, 0.28); cursor: pointer;
}
[data-cl-part="video-buffered"], [data-cl-part="video-played"] {
  position: absolute; inset-block: 0; inset-inline-start: 0; border-radius: 999px; pointer-events: none;
}
[data-cl-part="video-buffered"] { background: rgba(255, 255, 255, 0.35); }
[data-cl-part="video-played"] { background: var(--calmlens-video-primary, #2563eb); }
[data-cl-part="video-thumb"] {
  position: absolute; bottom: calc(100% + 10px); transform: translateX(-50%);
  padding: 4px; border-radius: 6px; background: rgba(0, 0, 0, 0.9);
  display: grid; justify-items: center; gap: 4px; pointer-events: none; z-index: 2;
}
[data-cl-part="video-thumb"][hidden] { display: none; }
[data-cl-part="video-thumb-image"] { background-repeat: no-repeat; border-radius: 4px; }
[data-cl-part="video-thumb-time"] { font-variant-numeric: tabular-nums; font-size: 0.75rem; color: #fff; }
[data-cl-part="video-time"] { font-variant-numeric: tabular-nums; white-space: nowrap; }
[data-cl-part="video-volume"] { width: 64px; accent-color: var(--calmlens-video-primary, #2563eb); }

`);

/** Pure media stylesheet entries: excludes base widget styles and interactive widget CSS. */
export const mediaSheets = [{ id: "media", css: MEDIA_STYLES }] as const;
