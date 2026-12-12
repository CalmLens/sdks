import { CALMLENS_THEME } from "./Theme";
import { SCHEME_COLORS } from "./ThemeColors";

/** Shared by the standalone stylesheets and included once on pages with multiple widgets. */
export const WIDGET_STYLES = `
/* Zero specificity, so a page's own --calmlens-* values win even on the same element. A site's
   theme sets the --calmlens-site-* values, worked out for contrast, which come first. */
:where(.calmlens-uploader, .calmlens-asset, .calmlens-picker, .calmlens-image, .calmlens-video, .calmlens-comments, .calmlens-viewer) {
  --calmlens-accent: var(--calmlens-site-primary, ${CALMLENS_THEME.accent});
  --calmlens-accent-text: var(--calmlens-site-primary-text, ${CALMLENS_THEME.accentText});
  --calmlens-radius: var(--calmlens-site-radius, ${CALMLENS_THEME.radius}px);
  /* Buttons and fields: two thirds of the radius, 8px with the default 12px. */
  --calmlens-control-radius: calc(var(--calmlens-radius) * 2 / 3);
  --calmlens-border: var(--calmlens-site-border, color-mix(in srgb, currentColor 18%, transparent));
  --calmlens-surface: var(--calmlens-site-surface, color-mix(in srgb, currentColor 4%, transparent));
  --calmlens-muted: var(--calmlens-site-muted, color-mix(in srgb, currentColor 72%, transparent));
  --calmlens-success: ${CALMLENS_THEME.success};
  --calmlens-warning: ${CALMLENS_THEME.warning};
  --calmlens-danger: var(--calmlens-site-danger, ${CALMLENS_THEME.danger});
  --calmlens-focus-ring: var(--calmlens-accent);
  --calmlens-focus-width: 2px;
  --calmlens-focus-offset: 2px;
  box-sizing: border-box;
  font: inherit;
}
:where(.calmlens-uploader, .calmlens-asset, .calmlens-picker, .calmlens-image, .calmlens-video) {
  --calmlens-background: var(--calmlens-site-background, ${CALMLENS_THEME.background});
}
:is(.calmlens-uploader, .calmlens-asset, .calmlens-picker, .calmlens-comments, .calmlens-viewer) * { box-sizing: border-box; }
.calmlens-comments__sr, .calmlens-viewer__sr {
  position: absolute; inline-size: 1px; block-size: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0;
}
.calmlens-comments__select, .calmlens-comments__field input, .calmlens-comments__input,
.calmlens-comments__box, .calmlens-picker__search, .calmlens-viewer__page-field {
  font: inherit; color: inherit; background: var(--calmlens-surface);
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-control-radius);
}
.calmlens-button, .calmlens-icon-button { margin: 0; width: auto; text-transform: none; letter-spacing: normal; }
.calmlens-button {
  font: inherit; font-weight: 500; font-size: 0.875em; padding: 7px 14px; border-radius: var(--calmlens-control-radius); cursor: pointer;
  border: 1px solid var(--calmlens-accent); background: var(--calmlens-accent); color: var(--calmlens-accent-text);
  white-space: nowrap; transition: background-color 150ms, border-color 150ms;
}
:where(.calmlens-comments) :where(:focus-visible),
.calmlens-button:focus-visible, .calmlens-icon-button:focus-visible,
.calmlens-picker__search:focus-visible, .calmlens-picker__crumb:focus-visible,
.calmlens-picker__folder:focus-visible, .calmlens-picker__item:focus-visible,
.calmlens-comments__action:focus-visible, .calmlens-comments__account-toggle:focus-visible,
.calmlens-comments__select:focus-visible, .calmlens-comments__input:focus-visible,
.calmlens-comments__field input:focus-visible {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset);
}
.calmlens-button:hover:not(:disabled) { background: var(--calmlens-accent); filter: brightness(1.08); }
.calmlens-button[data-variant="outline"] { background: none; color: inherit; border-color: var(--calmlens-border); }
.calmlens-button[data-variant="outline"]:hover:not(:disabled) {
  filter: none; background: color-mix(in srgb, var(--calmlens-accent) 8%, transparent); border-color: var(--calmlens-accent);
}
.calmlens-button[data-size="small"] { padding: 4px 10px; }
.calmlens-button:disabled {
  cursor: not-allowed; border-style: dashed; background: none; color: var(--calmlens-muted); border-color: var(--calmlens-border);
}
/* Keep native controls and default text in the same scheme as the site. */
:where(.calmlens-comments, .calmlens-uploader, .calmlens-picker):where([data-color-scheme="light"]) {
  color-scheme: light;
  --calmlens-default-text: ${SCHEME_COLORS.light.text};
}
:where(.calmlens-comments, .calmlens-uploader, .calmlens-picker):where([data-color-scheme="dark"]) {
  color-scheme: dark;
  --calmlens-default-text: ${SCHEME_COLORS.dark.text};
}
/* With a site's theme, the uploader takes its text and font, as the comments widget does, and sits
   on the page's background. */
.calmlens-uploader[data-color-scheme], .calmlens-picker[data-color-scheme] {
  color: var(--calmlens-site-text, var(--calmlens-default-text)); font-family: var(--calmlens-site-font, inherit);
}
`;
