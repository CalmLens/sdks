import { BUTTON_STYLES } from "./Button";
import { inBaseLayer } from "./StyleLayer";
import { CALMLENS_THEME } from "./Theme";
import { SCHEME_COLORS } from "./ThemeColors";

/** Shared by the standalone stylesheets and included once on pages with multiple widgets. */
export const WIDGET_STYLES = /* @__PURE__ */ inBaseLayer(`
/* Reserve block flow for custom elements before upgrade so they don't collapse inline. */
:where(calmlens-uploader, calmlens-asset, calmlens-comments, calmlens-reviews, calmlens-media-picker, calmlens-composer, calmlens-chat, calmlens-photo-editor, calmlens-review-queue, calmlens-cropper, calmlens-page-strip):not(:defined):not([hidden]) {
  display: block;
}
/* Zero specificity, so a page's own --calmlens-* values win even on the same element. A site's
   theme sets the --calmlens-theme-* values, worked out for contrast, which come first. A widget
   inside another inherits its values, unless it has a theme of its own (data-cl-scheme). */
:where([data-cl-widget]:not([data-cl-widget] [data-cl-widget]), [data-cl-widget][data-cl-scheme]) {
  --calmlens-primary: var(--calmlens-theme-primary, ${CALMLENS_THEME.accent});
  --calmlens-primary-text: var(--calmlens-theme-primary-text, ${CALMLENS_THEME.accentText});
  --calmlens-radius: var(--calmlens-theme-radius, ${CALMLENS_THEME.radius}px);
  /* Buttons and fields: two thirds of the radius, 8px with the default 12px. */
  --calmlens-control-radius: calc(var(--calmlens-radius) * 2 / 3);
  --calmlens-border: var(--calmlens-theme-border, color-mix(in srgb, currentColor 16%, transparent));
  --calmlens-control-border: var(--calmlens-theme-control-border, var(--calmlens-border));
  --calmlens-surface: var(--calmlens-theme-surface, Canvas);
  --calmlens-muted: var(--calmlens-theme-muted, color-mix(in srgb, currentColor 72%, transparent));
  --calmlens-success: ${CALMLENS_THEME.success};
  --calmlens-success: light-dark(${CALMLENS_THEME.success}, #3fb950);
  --calmlens-warning: ${CALMLENS_THEME.warning};
  --calmlens-warning: light-dark(${CALMLENS_THEME.warning}, #f0b429);
  --calmlens-danger: var(--calmlens-theme-danger, ${CALMLENS_THEME.danger});
  --calmlens-danger: var(--calmlens-theme-danger, light-dark(${CALMLENS_THEME.danger}, #ff6369));
  --calmlens-danger-border: color-mix(in srgb, var(--calmlens-danger) 55%, var(--calmlens-border));
  --calmlens-hover-border: color-mix(in srgb, var(--calmlens-primary) 50%, var(--calmlens-border));
  --calmlens-focus-ring: var(--calmlens-theme-focus-ring, var(--calmlens-primary));
  --calmlens-focus-width: 2px;
  --calmlens-focus-offset: 2px;
}
:where([data-cl-widget]) {
  box-sizing: border-box;
  font: inherit;
}
/* A custom element is inline until told otherwise, and an inline box has no width to size by. */
:where([data-cl-widget="chat"], [data-cl-widget="comments"], [data-cl-widget="composer"], [data-cl-widget="photos"], [data-cl-widget="queue"], [data-cl-widget="report"], [data-cl-widget="reviews"]):where(:not([hidden])) {
  display: block;
}
:where([data-cl-widget="uploader"], [data-cl-widget="asset"], [data-cl-widget="picker"], [data-cl-widget="image"], [data-cl-widget="video"]) {
  --calmlens-background: var(--calmlens-theme-background, ${CALMLENS_THEME.background});
}
[data-cl-widget] * { box-sizing: border-box; }
/* A part on an element of the app's own, which is otherwise the app's to style. */
[data-cl-piece][hidden] { display: none !important; }
[data-cl-part="sr"], :where([data-cl-piece="sr"]) {
  position: absolute; inline-size: 1px; block-size: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0;
}
:where(
  [data-cl-widget] [data-cl-part="comments-select"],
  [data-cl-widget] [data-cl-part="comments-field"] input,
  [data-cl-widget] [data-cl-part="comments-input"],
  [data-cl-widget] [data-cl-part="composer-input"],
  [data-cl-widget] [data-cl-part="composer-box"],
  [data-cl-widget] [data-cl-part="picker-search"],
  [data-cl-widget] [data-cl-part="picker-input"],
  [data-cl-widget] [data-cl-part="viewer-page-field"]
) {
  font-size: inherit; line-height: inherit;
}
:where([data-cl-widget]) [data-cl-part="comments-select"],
:where([data-cl-widget]) [data-cl-part="comments-field"] :where(input),
:where([data-cl-widget]) [data-cl-part="comments-input"],
:where([data-cl-widget]) [data-cl-part="composer-input"],
:where([data-cl-widget]) [data-cl-part="composer-box"],
:where([data-cl-widget]) [data-cl-part="picker-search"],
:where([data-cl-widget]) [data-cl-part="picker-input"],
:where([data-cl-widget]) [data-cl-part="viewer-page-field"] {
  font-family: inherit; font-weight: inherit; font-style: inherit; color: inherit; background: var(--calmlens-surface);
  border: 1px solid var(--calmlens-control-border); border-radius: var(--calmlens-control-radius);
}
/* In place of a widget's content while it loads, when it couldn't, or when there's none. */
[data-cl-notice] {
  display: grid; place-content: center; justify-items: center; gap: 12px; margin: 0; min-block-size: 200px;
  padding: 24px 16px; text-align: center; color: var(--calmlens-muted);
}
[data-cl-notice] > p { margin: 0; max-inline-size: 40ch; }
[data-cl-notice="error"] > :is(h2, p) { color: var(--calmlens-danger); font-size: inherit; font-weight: inherit; }
[data-cl-error] { margin: 0; font-size: 0.875em; color: var(--calmlens-danger); }
[data-cl-error]:focus { outline: none; }
[data-cl-avatar] {
  display: inline-grid; place-items: center; inline-size: 32px; block-size: 32px; flex: none; border-radius: 50%;
  object-fit: cover; font-weight: 600; font-size: 0.875rem;
  color: var(--calmlens-primary-text); background: var(--calmlens-primary);
}
[data-cl-part="loading"] {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; color: var(--calmlens-muted);
}
[data-cl-part="spinner"] { display: block; width: 1.25em; height: 1.25em; flex: none; stroke-width: 2.5; }
@keyframes calmlens-spin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: no-preference) {
  [data-cl-part="spinner"] { animation: calmlens-spin 800ms linear infinite; }
}
${BUTTON_STYLES}
:where([data-cl-widget="comments"], [data-cl-widget="composer"]) :where(:focus-visible),
[data-cl-button]:focus-visible,
[data-cl-part="picker-search"]:focus-visible, [data-cl-part="picker-input"]:focus-visible, [data-cl-part="picker-crumb"]:focus-visible,
[data-cl-part="picker-folder"]:focus-visible, [data-cl-part="picker-item"]:focus-visible,
[data-cl-part="comments-account-toggle"]:focus-visible,
[data-cl-part="comments-select"]:focus-visible, [data-cl-part="comments-input"]:focus-visible,
[data-cl-part="composer-input"]:focus-visible,
[data-cl-part="comments-field"] input:focus-visible {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset);
}
@media (forced-colors: active) {
  [data-cl-widget] :focus-visible { outline: 2px solid Highlight; outline-offset: 2px; }
}
/* Keep native controls and default text in the same scheme as the site. */
:where([data-cl-widget]):where([data-cl-scheme="light"]) {
  color-scheme: light;
  --calmlens-default-text: ${SCHEME_COLORS.light.text};
}
:where([data-cl-widget]):where([data-cl-scheme="dark"]) {
  color-scheme: dark;
  --calmlens-default-text: ${SCHEME_COLORS.dark.text};
}
/* With a site's theme, the uploader takes its text and font, as the comments widget does, and sits
   on the page's background. */
:is([data-cl-widget="uploader"], [data-cl-widget="picker"], [data-cl-widget="composer"], [data-cl-widget="chat"], [data-cl-widget="report"], [data-cl-widget="photos"], [data-cl-widget="queue"], [data-cl-widget="cropper"], [data-cl-widget="pages"])[data-cl-scheme] {
  color: var(--calmlens-theme-text, var(--calmlens-default-text)); font-family: var(--calmlens-theme-font, inherit);
}
[data-cl-part="rich-body"] { display: grid; gap: 0.5em; overflow-wrap: anywhere; }
[data-cl-part="rich-body"] > p { margin: 0; }
[data-cl-part="rich-inline-code"] {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.875em;
  padding: 0.1em 0.35em; border-radius: 4px;
  background: color-mix(in srgb, currentColor 8%, transparent);
}
[data-cl-part="rich-code"] {
  margin: 0; padding: 10px 12px; overflow: auto; border-radius: var(--calmlens-control-radius);
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.875em;
  background: color-mix(in srgb, currentColor 6%, transparent);
  border: 1px solid var(--calmlens-border);
}
[data-cl-part="rich-quote"] {
  margin: 0; padding-inline-start: 12px; opacity: 0.85;
  border-inline-start: 2px solid var(--calmlens-border);
}
[data-cl-part="rich-link"] { color: var(--calmlens-primary); text-decoration: underline; }
[data-cl-part="mention"] {
  color: var(--calmlens-primary); font-weight: 500; text-decoration: none;
  background: color-mix(in srgb, var(--calmlens-primary) 10%, transparent);
  padding: 0 0.25em; border-radius: 4px; border: 0; font: inherit; cursor: pointer;
}
span[data-cl-part="mention"] { cursor: default; }
[data-cl-part="mention-menu"] {
  list-style: none; margin: 0; padding: 4px; z-index: 2147483647;
  max-inline-size: min(320px, calc(100vw - 16px));
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-control-radius);
  background: var(--calmlens-surface); display: grid; gap: 2px; max-height: 220px; overflow: auto;
  box-shadow: 0 6px 20px rgb(0 0 0 / 0.14);
}
[data-cl-part="mention-menu"][popover]:not(:popover-open),
[data-cl-part="mention-menu"][hidden] { display: none; }
[data-cl-part="mention-option"] {
  padding: 6px 10px; border-radius: calc(var(--calmlens-control-radius) * 0.75); cursor: pointer;
}
[data-cl-part="mention-option"][aria-selected="true"], [data-cl-part="mention-option"]:hover {
  background: color-mix(in srgb, var(--calmlens-primary) 12%, transparent);
}
`);
