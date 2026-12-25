import { WIDGET_STYLES } from "../WidgetStyles";

export const REVIEW_QUEUE_RULES = `
[data-cl-widget="queue"] { container-type: inline-size; }
[data-cl-part="queue"] { display: grid; gap: 20px; }
[data-cl-part="queue-header"] { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
[data-cl-part="queue-title"] { margin: 0; font-size: 1.25em; font-weight: 650; line-height: 1.3; }
[data-cl-part="queue-title"]:focus { outline: none; }
[data-cl-part="queue-item"] { display: grid; gap: 20px; }
[data-cl-part="queue-content"] { display: grid; align-content: start; gap: 12px; min-inline-size: 0; }
[data-cl-part="queue-text"], [data-cl-part="queue-cover"] {
  margin: 0; padding: 20px; border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius);
  background: var(--calmlens-surface);
}
[data-cl-part="queue-text"] {
  font-size: 1.125em; line-height: 1.55; white-space: pre-wrap; overflow-wrap: anywhere; max-block-size: 24rem; overflow-y: auto;
}
[data-cl-part="queue-cover"] { display: grid; place-content: center; justify-items: center; gap: 12px; min-block-size: 14rem; text-align: center; }
[data-cl-part="queue-cover"] > p { margin: 0; }
[data-cl-part="queue-cover"] a { color: inherit; }
[data-cl-part="queue-media"] {
  display: block; inline-size: 100%; max-block-size: 28rem; object-fit: contain; background: var(--calmlens-surface);
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius);
}
[data-cl-part="queue-content"] audio { inline-size: 100%; }
[data-cl-part="queue-context"] { font-size: 0.9375em; line-height: 1.5; }
[data-cl-part="queue-context"] h3 { margin: 0 0 4px; font-size: 1em; font-weight: 600; }
[data-cl-part="queue-context"] ol { margin: 0; padding: 0; list-style: none; overflow-wrap: anywhere; }
[data-cl-part="queue-facts"] { display: grid; align-content: start; gap: 12px; margin: 0; }
[data-cl-part="queue-facts"] dt { font-size: 0.875em; color: var(--calmlens-muted); }
[data-cl-part="queue-facts"] dd { margin: 0; overflow-wrap: anywhere; }
[data-cl-part="queue-note"] { display: grid; gap: 4px; }
[data-cl-part="queue-note"] label { font-weight: 600; }
[data-cl-part="queue-note"] p { margin: 0; font-size: 0.875em; color: var(--calmlens-muted); }
[data-cl-part="queue-note"] textarea {
  margin-block-start: 4px; inline-size: 100%; padding: 10px 12px; font: inherit; font-size: max(1rem, 1em); line-height: 1.5; color: inherit;
  resize: vertical; background: var(--calmlens-surface); border: 1px solid var(--calmlens-control-border); border-radius: var(--calmlens-control-radius);
}
[data-cl-part="queue-note"] textarea[aria-invalid="true"] { border-color: var(--calmlens-danger); }
[data-cl-part="queue-error"] { margin: 0; color: var(--calmlens-danger); }
[data-cl-part="queue-decisions"] { display: grid; grid-template-columns: repeat(auto-fit, minmax(8rem, 1fr)); gap: 8px; }
[data-cl-part="queue-decisions"] [data-cl-button] { padding-block: 11px; }
[data-cl-part="queue-status"] { display: grid; justify-items: center; gap: 8px; padding: 48px 16px; text-align: center; }
[data-cl-part="queue-status"] p { margin: 0 0 8px; color: var(--calmlens-muted); }
[data-cl-part="queue"] :is(textarea, video, audio, a):focus-visible, [data-cl-part="queue-media"]:focus-visible {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset);
}
@container (min-width: 40rem) {
  [data-cl-part="queue-item"] { grid-template-columns: minmax(0, 1fr) 15rem; gap: 28px; }
}
`;

export const REVIEW_QUEUE_STYLES = /* @__PURE__ */ [WIDGET_STYLES, REVIEW_QUEUE_RULES].join("");
