import { inComponentLayer } from "../StyleLayer";
import { TIMELINE_RULES } from "../timeline/Styles";
import { WIDGET_STYLES } from "../WidgetStyles";

export const FILMSTRIP_RULES = /* @__PURE__ */ inComponentLayer(`
[data-cl-part="filmstrip-frames"] {
  position: absolute; inset: 0; display: flex; overflow: hidden; border-radius: 4px; pointer-events: none;
  background: color-mix(in srgb, currentColor 10%, transparent);
}
[data-cl-part="filmstrip-frame"] { flex: 1 1 0; min-width: 0; height: 100%; object-fit: cover; opacity: 0; }
[data-cl-part="filmstrip-frame"][data-cl-drawn] { opacity: 1; }
@media (prefers-reduced-motion: no-preference) {
  [data-cl-part="filmstrip-frame"] { transition: opacity 200ms; }
}
/* White with a dark edge shows over any frame. */
[data-cl-widget="filmstrip"] :is([data-cl-part="timeline-playhead"], [data-cl-part="timeline-cursor"]) {
  background: #fff; box-shadow: 0 0 0 1px rgb(0 0 0 / 0.7);
}
`);

export const FILMSTRIP_STYLES = /* @__PURE__ */ [
  WIDGET_STYLES,
  TIMELINE_RULES,
  FILMSTRIP_RULES,
].join("");
