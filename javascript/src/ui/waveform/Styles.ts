import { inComponentLayer } from "../StyleLayer";
import { TIMELINE_RULES } from "../timeline/Styles";
import { WIDGET_STYLES } from "../WidgetStyles";

export const WAVEFORM_RULES = /* @__PURE__ */ inComponentLayer(`
/* Room above and below for the segments' round ends. */
[data-cl-part="waveform-shape"] { position: absolute; inset: 0; box-sizing: border-box; padding-block: 3px; pointer-events: none; }
/* Clear of the clip's outline. */
[data-cl-trims] [data-cl-part="waveform-shape"] { padding-block: 9px; }
[data-cl-part="waveform-shape"] svg {
  display: none; width: 100%; height: 100%; overflow: visible; fill: none;
  stroke: var(--calmlens-timeline-line); stroke-width: 5px; stroke-linecap: round;
}
[data-cl-part="waveform-shape"] path { vector-effect: non-scaling-stroke; }
[data-cl-part="waveform-shape"]:not([data-cl-played]) { clip-path: inset(0 0 0 var(--calmlens-played, 0%)); }
[data-cl-part="waveform-shape"][data-cl-played] { clip-path: inset(0 calc(100% - var(--calmlens-played, 0%)) 0 0); }
[data-cl-part="waveform-shape"][data-cl-played] svg { stroke: var(--calmlens-primary); }
[data-cl-part="waveform-shape"] [data-cl-size="28"] { display: block; }
@container calmlens-timeline (min-width: 300px) {
  [data-cl-part="waveform-shape"] [data-cl-size="28"] { display: none; }
  [data-cl-part="waveform-shape"] [data-cl-size="40"] { display: block; }
}
@container calmlens-timeline (min-width: 440px) {
  [data-cl-part="waveform-shape"] [data-cl-size="40"] { display: none; }
  [data-cl-part="waveform-shape"] [data-cl-size="58"] { display: block; }
}
@container calmlens-timeline (min-width: 640px) {
  [data-cl-part="waveform-shape"] [data-cl-size="58"] { display: none; }
  [data-cl-part="waveform-shape"] [data-cl-size="84"] { display: block; }
}
@container calmlens-timeline (min-width: 920px) {
  [data-cl-part="waveform-shape"] [data-cl-size="84"] { display: none; }
  [data-cl-part="waveform-shape"] [data-cl-size="120"] { display: block; }
}
@media (prefers-reduced-motion: no-preference) {
  [data-cl-part="timeline-track"][data-cl-arrived] [data-cl-part="waveform-shape"] { animation: calmlens-waveform-arrive 300ms cubic-bezier(0.2, 0.8, 0.2, 1); }
}
@keyframes calmlens-waveform-arrive { from { transform: scaleY(0.02); } }
[data-cl-part="waveform-image"] { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; pointer-events: none; }
[data-cl-part="waveform-image"] ~ [data-cl-part="waveform-shape"] { display: none; }
@media (forced-colors: active) {
  [data-cl-part="waveform-shape"] svg { stroke: GrayText; forced-color-adjust: none; }
  [data-cl-part="waveform-shape"][data-cl-played] svg { stroke: Highlight; }
}
`);

export const WAVEFORM_STYLES = /* @__PURE__ */ [WIDGET_STYLES, TIMELINE_RULES, WAVEFORM_RULES].join(
  "",
);
