import { inComponentLayer } from "../StyleLayer";

/** The stop button of music that started by itself, for any player. */
const STOP_RULES = `
[data-cl-widget="music-stop"] {
  position: fixed; inset-block-end: calc(16px + env(safe-area-inset-bottom, 0px)); inset-inline-end: 16px;
  z-index: 2147483000; box-shadow: 0 2px 12px rgba(0, 0, 0, 0.28);
}
[data-cl-widget="music-stop"], [data-cl-part="music-button"] {
  appearance: none; display: grid; place-items: center; flex: none; width: 48px; height: 48px; padding: 0;
  border: 0; border-radius: 50%; cursor: pointer;
  color: var(--calmlens-music-on-accent, #fff); background: var(--calmlens-music-accent, #1f2937);
}
[data-cl-widget="music-stop"][hidden] { display: none; }
[data-cl-widget="music-stop"] svg, [data-cl-part="music-button"] svg { width: 22px; height: 22px; }
[data-cl-widget="music-stop"]:focus-visible, [data-cl-part="music-button"]:focus-visible {
  outline: 2px solid currentColor; outline-offset: 2px; outline-color: var(--calmlens-music-accent, #1f2937);
}
[aria-pressed="false"] > svg > [data-cl-part="music-icon-pause"],
[aria-pressed="true"] > svg > [data-cl-part="music-icon-play"] { display: none; }
`;

/** Styles for the music player, part of `CALMLENS_STYLES`. */
export const MUSIC_STYLES = /* @__PURE__ */ inComponentLayer(`
[data-cl-widget="music"] { display: flex; align-items: center; gap: 14px; max-width: 100%; }
[data-cl-part="music-track"] { display: grid; gap: 4px; flex: 1 1 auto; min-width: 0; }
[data-cl-part="music-title"] { overflow-wrap: anywhere; font-weight: 600; }
[data-cl-part="music-position"] {
  width: 100%; height: 24px; margin: 0; cursor: pointer; accent-color: var(--calmlens-music-accent, #1f2937);
}
[data-cl-part="music-position"]:disabled { cursor: default; }
${STOP_RULES}`);
