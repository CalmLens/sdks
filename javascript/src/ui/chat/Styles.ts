import { COMPOSER_RULES } from "../composer/Styles";
import { inComponentLayer } from "../StyleLayer";
import { WIDGET_STYLES } from "../WidgetStyles";

export const CHAT_RULES = /* @__PURE__ */ inComponentLayer(`
/* A log starts from its end wherever the app puts it. */
:where([data-cl-piece="chat-log"]) { display: flex; flex-direction: column-reverse; overflow-y: auto; overflow-anchor: none; }
[data-cl-widget="chat"]:where(:not([data-cl-composed])) {
  display: flex; flex-direction: column; min-block-size: 0; block-size: var(--calmlens-chat-height, 32rem);
}
[data-cl-part="chat-frame"] { position: relative; flex: 1; min-block-size: 0; }
[data-cl-part="chat-log"] {
  block-size: 100%; overflow-y: auto; overscroll-behavior: contain; overflow-anchor: none;
  /* It starts from the end, with no script to scroll it there. */
  display: flex; flex-direction: column-reverse; padding: 4px;
}
/* The newest message sits by the message box, even in a short conversation. */
[data-cl-part="chat-scroll"] { margin-block-start: auto; }
[data-cl-part="chat-older"] { display: grid; justify-items: center; padding-block: 8px; }
[data-cl-part="chat-list"] { list-style: none; margin: 0; padding: 0; }
[data-cl-part="chat-day"] {
  padding-block: 20px 8px; text-align: center; font-size: 0.875em; color: var(--calmlens-muted);
}
[data-cl-part="chat-item"] { display: flex; gap: 8px; padding-block-start: 14px; max-inline-size: 100%; }
[data-cl-part="chat-item"][data-cl-grouped] { padding-block-start: 4px; }
[data-cl-part="chat-item"][data-cl-mine] { justify-content: flex-end; }
[data-cl-part="chat-avatar"] { inline-size: 32px; block-size: 32px; border-radius: 50%; object-fit: cover; flex: none; }
[data-cl-grouped] > [data-cl-part="chat-avatar"] { visibility: hidden; block-size: 0; }
[data-cl-part="chat-content"] { display: grid; justify-items: start; gap: 4px; min-inline-size: 0; max-inline-size: min(85%, 36rem); }
[data-cl-mine] > [data-cl-part="chat-content"] { justify-items: end; }
[data-cl-part="chat-author"] { font-size: 0.875em; font-weight: 600; }
[data-cl-part="chat-row"] { display: flex; align-items: center; gap: 4px; max-inline-size: 100%; }
[data-cl-part="chat-row"][hidden] { display: none; }
[data-cl-part="chat-bubble"] {
  display: grid; gap: 8px; min-inline-size: 0; padding: 9px 14px; overflow-wrap: anywhere; line-height: 1.45;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius); background: var(--calmlens-surface);
}
[data-cl-part="chat-bubble"] > p { margin: 0; white-space: pre-line; }
[data-cl-part="chat-bubble"] a { color: inherit; }
[data-cl-part="chat-bubble"] > [data-cl-button] { justify-self: start; }
[data-cl-mine] [data-cl-part="chat-bubble"] {
  color: var(--calmlens-primary-text); background: var(--calmlens-primary); border-color: var(--calmlens-primary);
}
/* A message that hasn't been delivered is an outline, so it doesn't look sent. */
:is([data-cl-status="sending"], [data-cl-status="held"]) [data-cl-part="chat-bubble"],
:is([data-cl-status="refused"], [data-cl-status="failed"]) [data-cl-part="chat-bubble"],
[data-cl-part="chat-bubble"][data-cl-covered] {
  color: inherit; background: none; border: 1px dashed var(--calmlens-control-border);
}
:is([data-cl-status="refused"], [data-cl-status="failed"]) [data-cl-part="chat-bubble"] {
  border: 1px solid var(--calmlens-danger);
}
[data-cl-part="chat-media"] {
  display: block; max-inline-size: 100%; block-size: auto; max-block-size: 20rem; object-fit: contain;
  border-radius: calc(var(--calmlens-radius) / 2);
}
[data-cl-part="chat-bubble"] audio { max-inline-size: 100%; inline-size: 16rem; block-size: 40px; }
[data-cl-part="chat-reaction-choices"], [data-cl-part="chat-reactions"] { display: flex; flex-wrap: wrap; gap: 4px; margin: 0; padding: 0; list-style: none; }
[data-cl-part="chat-reaction-choices"][popover] {
  margin: 0; padding: 4px; z-index: 2147483647;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius);
  background: var(--calmlens-surface); box-shadow: 0 6px 20px rgb(0 0 0 / 0.14);
}
[data-cl-part="chat-reaction-choices"][popover]:not(:popover-open) { display: none; }
[data-cl-part="chat-reaction-choices"] [data-cl-button] { font-size: 1.25em; }
[data-cl-part="chat-reaction-choices"] [aria-pressed="true"],
[data-cl-part="chat-reactions"] > [data-cl-mine-reaction] { border-color: var(--calmlens-primary); }
[data-cl-part="chat-reactions"] > li {
  padding: 1px 8px; font-size: 0.875em; border: 1px solid var(--calmlens-border); border-radius: 999px; background: var(--calmlens-surface);
}
[data-cl-part="chat-meta"] {
  display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; font-size: 0.8125em; color: var(--calmlens-muted);
}
[data-cl-mine] [data-cl-part="chat-meta"] { justify-content: flex-end; }
[data-cl-part="chat-note"] { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 4px; margin: 0; }
[data-cl-mine] [data-cl-part="chat-note"] { justify-content: flex-end; text-align: end; }
[data-cl-part="chat-note"][data-cl-tone="problem"] { color: var(--calmlens-danger); }
[data-cl-part="chat-note"] [data-cl-button] { font-size: 1em; text-decoration: underline; }
[data-cl-button]:is([data-cl-part="chat-report"], [data-cl-part="chat-react"]) { flex: none; color: var(--calmlens-muted); }
@media (hover: hover) {
  /* Out of sight, but still there for the keyboard. */
  [data-cl-button]:is([data-cl-part="chat-report"], [data-cl-part="chat-react"]) { opacity: 0; }
  [data-cl-part="chat-item"]:is(:hover, :focus-within) :is([data-cl-part="chat-report"], [data-cl-part="chat-react"]) { opacity: 1; }
}
[data-cl-part="chat-jump"] {
  position: absolute; inset-block-end: 8px; inset-inline: 0; display: grid; justify-items: center; pointer-events: none;
}
[data-cl-part="chat-jump"] > * { pointer-events: auto; }
[data-cl-part="chat-typing"] { margin: 0; min-block-size: 1.75em; padding: 4px; font-size: 0.875em; color: var(--calmlens-muted); }
[data-cl-part="chat-log"]:focus-visible, [data-cl-part="chat-bubble"]:focus-visible {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: calc(-1 * var(--calmlens-focus-width));
}
/* A message box one line high has its button beside it. */
[data-cl-widget="chat"] [data-cl-part="composer-box"]:not(:has([data-cl-part="composer-attachment-list"])) {
  display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end;
}
[data-cl-widget="chat"] [data-cl-part="composer-footer"] { padding: 6px; }
`);

export const CHAT_STYLES = /* @__PURE__ */ [WIDGET_STYLES, COMPOSER_RULES, CHAT_RULES].join("");
