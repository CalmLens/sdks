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

`);

/** Pure media stylesheet entries: excludes base widget styles and interactive widget CSS. */
export const mediaSheets = [{ id: "media", css: MEDIA_STYLES }] as const;
