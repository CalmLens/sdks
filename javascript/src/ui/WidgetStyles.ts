import { BUTTON_STYLES } from "./Button";
import { CALMLENS_THEME } from "./Theme";
import { SCHEME_COLORS } from "./ThemeColors";

/** Shared by the standalone stylesheets and included once on pages with multiple widgets. */
export const WIDGET_STYLES = `
/* Zero specificity, so a page's own --calmlens-* values win even on the same element. A site's
   theme sets the --calmlens-site-* values, worked out for contrast, which come first. */
:where(.calmlens-uploader, .calmlens-asset, .calmlens-picker, .calmlens-image, .calmlens-video, .calmlens-comments, .calmlens-composer-host, .calmlens-composer, .calmlens-viewer) {
  --calmlens-accent: var(--calmlens-site-primary, ${CALMLENS_THEME.accent});
  --calmlens-accent-text: var(--calmlens-site-primary-text, ${CALMLENS_THEME.accentText});
  --calmlens-radius: var(--calmlens-site-radius, ${CALMLENS_THEME.radius}px);
  /* Buttons and fields: two thirds of the radius, 8px with the default 12px. */
  --calmlens-control-radius: calc(var(--calmlens-radius) * 2 / 3);
  --calmlens-border: var(--calmlens-site-border, color-mix(in srgb, currentColor 12%, transparent));
  --calmlens-surface: var(--calmlens-site-surface, Canvas);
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
:is(.calmlens-uploader, .calmlens-asset, .calmlens-picker, .calmlens-comments, .calmlens-composer-host, .calmlens-composer, .calmlens-viewer) * { box-sizing: border-box; }
.calmlens-comments__sr, .calmlens-composer__sr, .calmlens-viewer__sr {
  position: absolute; inline-size: 1px; block-size: 1px; padding: 0; margin: -1px;
  overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0;
}
:where(.calmlens-comments__select, .calmlens-comments__field :where(input), .calmlens-comments__input,
.calmlens-comments__box, .calmlens-composer__input, .calmlens-composer__box, .calmlens-picker__search, .calmlens-viewer__page-field) {
  font: inherit; color: inherit; background: var(--calmlens-surface);
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-control-radius);
}
.calmlens-spinner { display: block; width: 1.25em; height: 1.25em; flex: none; stroke-width: 2.5; }
@keyframes calmlens-spin { to { transform: rotate(1turn); } }
@media (prefers-reduced-motion: no-preference) {
  .calmlens-spinner { animation: calmlens-spin 800ms linear infinite; }
}
${BUTTON_STYLES}
:where(.calmlens-comments, .calmlens-composer-host, .calmlens-composer) :where(:focus-visible),
.calmlens-button:focus-visible,
.calmlens-picker__search:focus-visible, .calmlens-picker__crumb:focus-visible,
.calmlens-picker__folder:focus-visible, .calmlens-picker__item:focus-visible,
.calmlens-comments__account-toggle:focus-visible,
.calmlens-comments__select:focus-visible, .calmlens-comments__input:focus-visible,
.calmlens-composer__input:focus-visible,
.calmlens-comments__field input:focus-visible {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset);
}
/* Keep native controls and default text in the same scheme as the site. */
:where(.calmlens-comments, .calmlens-uploader, .calmlens-picker, .calmlens-composer-host, .calmlens-composer):where([data-color-scheme="light"]) {
  color-scheme: light;
  --calmlens-default-text: ${SCHEME_COLORS.light.text};
}
:where(.calmlens-comments, .calmlens-uploader, .calmlens-picker, .calmlens-composer-host, .calmlens-composer):where([data-color-scheme="dark"]) {
  color-scheme: dark;
  --calmlens-default-text: ${SCHEME_COLORS.dark.text};
}
/* With a site's theme, the uploader takes its text and font, as the comments widget does, and sits
   on the page's background. */
.calmlens-uploader[data-color-scheme], .calmlens-picker[data-color-scheme], .calmlens-composer-host[data-color-scheme] {
  color: var(--calmlens-site-text, var(--calmlens-default-text)); font-family: var(--calmlens-site-font, inherit);
}
`;
