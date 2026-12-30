import { inComponentLayer } from "../StyleLayer";

// Parts, whether the widget drew their element or the app did.
const TRACK = ':is([data-cl-part="timeline-track"], [data-cl-piece="timeline-track"])';
const PLAY = ':is([data-cl-part="timeline-play"], [data-cl-piece="timeline-play"])';

/** The control waveforms and filmstrips share. */
export const TIMELINE_RULES = /* @__PURE__ */ inComponentLayer(`
:is([data-cl-widget="waveform"], [data-cl-widget="filmstrip"]) {
  /* What hasn't played is grey with at least 3:1 on the page, in light and dark. */
  --calmlens-timeline-line: var(--calmlens-waveform-color, color-mix(in srgb, currentColor 47%, transparent));
}
:is([data-cl-widget="waveform"], [data-cl-widget="filmstrip"]):not([hidden]):where(:not([data-cl-composed])) {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; column-gap: 12px; row-gap: 4px;
  max-width: 100%; direction: ltr;
}
:is([data-cl-widget="waveform"], [data-cl-widget="filmstrip"])[data-cl-track-only] { grid-template-columns: minmax(0, 1fr); }
[data-cl-button][data-cl-part="timeline-play"] {
  display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border-radius: 50%;
}
[data-cl-part="timeline-play"] svg { grid-area: 1 / 1; }
${PLAY} [data-cl-solid]:not([data-cl-icon="spinner"]) { fill: currentColor; }
${PLAY} [data-cl-icon="pause"][data-cl-solid] { stroke-width: 4; stroke-linecap: butt; }
[data-cl-part="timeline-play"] svg:not([data-cl-shown]) { display: none; }
@media (prefers-reduced-motion: no-preference) {
  ${PLAY} [data-cl-icon="spinner"] { animation: calmlens-spin 800ms linear infinite; }
}
[data-cl-button][data-cl-part="timeline-unmute"] { width: 44px; height: 44px; }
[data-cl-part="timeline-unmute"][hidden] { display: none; }
[data-cl-part="timeline-track"] {
  position: relative; min-width: 0; height: var(--calmlens-timeline-height, var(--calmlens-waveform-height, 64px));
  container: calmlens-timeline / inline-size; cursor: pointer; border-radius: 4px;
  touch-action: pan-y; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent;
}
/* What the track can't work without, on an element the app places. */
:where([data-cl-piece="timeline-track"]) {
  position: relative; min-width: 0; height: var(--calmlens-timeline-height, var(--calmlens-waveform-height, 64px));
  container: calmlens-timeline / inline-size; cursor: pointer; touch-action: pan-y; user-select: none; -webkit-user-select: none;
}
:where([data-cl-piece="timeline-track"][data-cl-trims]) { margin-inline: 12px; }
[data-cl-part="timeline-track"][data-cl-disabled] { cursor: default; }
/* The handles stand outside the clip, so there's room for them at both ends. */
[data-cl-part="timeline-track"][data-cl-trims] { margin-inline: 12px; }
[data-cl-part="timeline-playhead"], [data-cl-part="timeline-cursor"] {
  position: absolute; inset-block: 0; left: var(--calmlens-played, 0%); width: 2px; margin-left: -1px;
  border-radius: 1px; background: currentColor; pointer-events: none;
}
[data-cl-part="timeline-cursor"] { left: var(--calmlens-pointer, 0%); opacity: 0; background: var(--calmlens-timeline-line); }
${TRACK}[data-cl-hover]:not([data-cl-dragging]) [data-cl-part="timeline-cursor"] { opacity: 1; }
/* Outside the clip, what's drawn is faint. */
${TRACK}[data-cl-ranged] > [data-cl-art] {
  mask-image: linear-gradient(to right, rgb(0 0 0 / 0.35) var(--calmlens-clip-start, 0%), #000 0 var(--calmlens-clip-end, 100%), rgb(0 0 0 / 0.35) 0);
}
[data-cl-part="timeline-clip"] {
  position: absolute; inset-block: 0; left: var(--calmlens-clip-start, 0%); right: calc(100% - var(--calmlens-clip-end, 100%));
  border-block: 2px solid var(--calmlens-primary); pointer-events: none;
}
[data-cl-part="timeline-handle"] {
  position: absolute; inset-block: 0; width: 12px; background: var(--calmlens-primary); cursor: ew-resize;
}
[data-cl-part="timeline-handle"][data-cl-edge="start"] { left: calc(var(--calmlens-clip-start, 0%) - 12px); border-radius: 4px 0 0 4px; }
[data-cl-part="timeline-handle"][data-cl-edge="end"] { left: var(--calmlens-clip-end, 100%); border-radius: 0 4px 4px 0; }
[data-cl-part="timeline-handle"]::after {
  content: ""; position: absolute; inset: 35% 5px; border-radius: 1px; background: var(--calmlens-primary-text);
}
/* The browser's own sliders, unseen: they take the keyboard and speak to assistive technology. */
${TRACK} input {
  position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; padding: 0; border: 0; opacity: 0;
  appearance: none; pointer-events: none;
}
${TRACK}:not([data-cl-pointed]):has(> input:focus-visible),
${TRACK}:not([data-cl-pointed]) [data-cl-part="timeline-handle"]:has(input:focus-visible) {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset);
}
[data-cl-part="timeline-times"] {
  grid-column: 2; display: flex; justify-content: space-between; gap: 12px; min-height: 1.4em;
  font-size: 0.8125em; line-height: 1.4; font-variant-numeric: tabular-nums; color: var(--calmlens-muted);
}
[data-cl-part="timeline-error"] { color: var(--calmlens-danger); }
[data-cl-part="timeline-error"]:empty { display: none; }
[data-cl-part="timeline-error"]:not(:empty) ~ [data-cl-part="timeline-time"], [data-cl-part="timeline-time"]:has(~ [data-cl-part="timeline-error"]:not(:empty)) { display: none; }
@media (forced-colors: active) {
  [data-cl-part="timeline-playhead"] { background: CanvasText; forced-color-adjust: none; }
  [data-cl-part="timeline-handle"] { background: Highlight; forced-color-adjust: none; }
}
`);
