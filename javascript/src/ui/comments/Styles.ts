import { CALMLENS_THEME } from "../Theme";
import { COMMENT_SCHEME_COLORS } from "./ThemeColors";

/**
 * The comments widget's styles, part of the components' stylesheet (`calmlens/styles.css`). The
 * site's saved theme arrives as `--calmlens-site-*` properties on the widget, worked out for
 * contrast (`ThemeColors.ts`); each `--calmlens-*` default below reads it, at zero specificity,
 * so a page's own `--calmlens-*` values on `calmlens-comments` (or `.calmlens-comments`) still win.
 */
export const COMMENTS_STYLES = `
:where(.calmlens-comments) {
  --calmlens-accent: var(--calmlens-site-primary, ${CALMLENS_THEME.accent});
  --calmlens-accent-text: var(--calmlens-site-primary-text, ${CALMLENS_THEME.accentText});
  --calmlens-radius: var(--calmlens-site-radius, ${CALMLENS_THEME.radius}px);
  --calmlens-comments-background: var(--calmlens-site-background, transparent);
  --calmlens-comments-text: var(--calmlens-site-text, inherit);
  --calmlens-comments-font: var(--calmlens-site-font, inherit);
  --calmlens-border: var(--calmlens-site-border, color-mix(in srgb, currentColor 18%, transparent));
  --calmlens-surface: var(--calmlens-site-surface, color-mix(in srgb, currentColor 4%, transparent));
  --calmlens-muted: var(--calmlens-site-muted, color-mix(in srgb, currentColor 72%, transparent));
  --calmlens-link: var(--calmlens-site-link, var(--calmlens-accent));
  --calmlens-danger: var(--calmlens-site-danger, ${CALMLENS_THEME.danger});
  --calmlens-focus-ring: var(--calmlens-site-focus, var(--calmlens-accent));
  --calmlens-focus-width: 2px;
  --calmlens-focus-offset: 2px;
  display: block; box-sizing: border-box;
  font-family: var(--calmlens-comments-font); color: var(--calmlens-comments-text);
  background: var(--calmlens-comments-background);
}
/* A fixed scheme gives the widget its own colours when the site's theme leaves them unset. */
:where(.calmlens-comments[data-color-scheme="light"]) {
  color-scheme: light;
  --calmlens-comments-background: var(--calmlens-site-background, ${COMMENT_SCHEME_COLORS.light.background});
  --calmlens-comments-text: var(--calmlens-site-text, ${COMMENT_SCHEME_COLORS.light.text});
}
:where(.calmlens-comments[data-color-scheme="dark"]) {
  color-scheme: dark;
  --calmlens-comments-background: var(--calmlens-site-background, ${COMMENT_SCHEME_COLORS.dark.background});
  --calmlens-comments-text: var(--calmlens-site-text, ${COMMENT_SCHEME_COLORS.dark.text});
}
.calmlens-comments *, .calmlens-comments *::before, .calmlens-comments *::after { box-sizing: border-box; }
.calmlens-comments [hidden] { display: none; }
.calmlens-comments__content { display: grid; gap: 16px; padding: var(--calmlens-comments-padding, 0); }
.calmlens-comments__sr {
  position: absolute; inline-size: 1px; block-size: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap;
}
.calmlens-comments__header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; }
.calmlens-comments__title { margin: 0; font-size: 1.25em; font-weight: 600; }
.calmlens-comments__title:focus { outline: none; }
.calmlens-comments__sort { display: inline-flex; align-items: center; gap: 8px; font-size: 0.875em; }
.calmlens-comments__select, .calmlens-comments__field input, .calmlens-comments__input {
  font: inherit; color: inherit; background: var(--calmlens-surface);
  border: 1px solid var(--calmlens-border); border-radius: calc(var(--calmlens-radius) / 2);
}
.calmlens-comments__select { padding-block: 4px; padding-inline: 8px; }
.calmlens-comments__notice, .calmlens-comments__empty { margin: 0; color: var(--calmlens-muted); }
.calmlens-comments__notice { display: grid; gap: 8px; justify-items: start; }
.calmlens-comments__notice p { margin: 0; }
.calmlens-comments__account { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.calmlens-comments__signed-in { font-weight: 500; }
.calmlens-comments__account-menu { margin-inline-start: auto; }
.calmlens-comments__account-menu summary {
  cursor: pointer; font-size: 0.875em; padding-block: 4px; padding-inline: 8px; border-radius: 8px;
}
.calmlens-comments__account-actions {
  display: grid; gap: 4px; justify-items: start; margin-block-start: 8px; padding: 8px;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius); background: var(--calmlens-surface);
}
.calmlens-comments__sign-in, .calmlens-comments__composer { display: grid; gap: 8px; }
.calmlens-comments__sign-in p { margin: 0; }
/* The human check takes no space unless Cloudflare needs the reader to interact. */
.calmlens-comments__human-check { display: block; border: 0; width: 300px; max-width: 100%; height: 0; }
.calmlens-comments__human-check[data-interactive] { height: 65px; }
.calmlens-comments__field { display: grid; gap: 4px; font-size: 0.875em; max-inline-size: 360px; }
.calmlens-comments__field input { padding-block: 8px; padding-inline: 10px; font-size: 1rem; }
.calmlens-comments__input {
  inline-size: 100%; min-block-size: 3em; padding-block: 10px; padding-inline: 12px; resize: vertical; line-height: 1.5;
}
.calmlens-comments__buttons { display: flex; flex-wrap: wrap; gap: 8px; }
.calmlens-comments__error { margin: 0; font-size: 0.875em; color: var(--calmlens-danger); }
.calmlens-comments__error:focus { outline: none; }
.calmlens-comments__list { list-style: none; margin: 0; padding: 0; display: grid; gap: 16px; }
.calmlens-comments__list .calmlens-comments__list {
  margin-block-start: 12px; padding-inline-start: 16px; border-inline-start: 2px solid var(--calmlens-border);
}
.calmlens-comment {
  display: grid; gap: 6px; padding: 12px; border-radius: var(--calmlens-radius); background: var(--calmlens-surface);
}
.calmlens-comment:focus { outline: none; }
.calmlens-comment:focus-visible { outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset); }
.calmlens-comment[data-featured] { box-shadow: inset 3px 0 0 var(--calmlens-accent); }
.calmlens-comment[data-featured]:dir(rtl) { box-shadow: inset -3px 0 0 var(--calmlens-accent); }
.calmlens-comment[data-status="pending"], .calmlens-comment[data-status="limited"] { border: 1px dashed var(--calmlens-border); }
.calmlens-comment__header { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: 0.875em; }
.calmlens-comment__author { font-weight: 600; }
.calmlens-comment[data-status="removed"] .calmlens-comment__author,
.calmlens-comment[data-status="deleted"] .calmlens-comment__author { font-weight: 400; font-style: italic; }
.calmlens-comment__time, .calmlens-comment__edited { color: var(--calmlens-muted); }
.calmlens-comment__badge {
  padding-block: 1px; padding-inline: 8px; border-radius: 999px; font-size: 0.8125em; font-weight: 500;
  color: var(--calmlens-accent-text); background: var(--calmlens-accent);
}
.calmlens-comment__body { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.55; }
.calmlens-comment__note { margin: 0; font-size: 0.875em; color: var(--calmlens-muted); }
.calmlens-comments__avatar {
  display: inline-grid; place-items: center; inline-size: 32px; block-size: 32px; flex: none; border-radius: 50%;
  object-fit: cover; font-weight: 600; font-size: 0.875rem;
  color: var(--calmlens-accent-text); background: var(--calmlens-accent);
}
.calmlens-comment__actions, .calmlens-comments__confirm { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.calmlens-comments__confirm p { margin: 0; }
.calmlens-comments__action {
  font: inherit; font-size: 0.875em; font-weight: 500; margin: 0; padding-block: 4px; padding-inline: 8px;
  min-block-size: 32px; border-radius: 8px; border: 1px solid transparent; background: none; color: inherit; cursor: pointer;
}
.calmlens-comments__action:hover:not(:disabled) { background: color-mix(in srgb, var(--calmlens-accent) 8%, transparent); }
.calmlens-comments__action[aria-pressed="true"] { color: var(--calmlens-link); }
.calmlens-comments__action[data-tone="danger"] { color: var(--calmlens-danger); }
.calmlens-comments__action:disabled { cursor: not-allowed; border-style: dashed; border-color: var(--calmlens-border); color: var(--calmlens-muted); }
.calmlens-comments__action:focus-visible, .calmlens-comments__account-menu summary:focus-visible,
.calmlens-comments__select:focus-visible, .calmlens-comments__input:focus-visible, .calmlens-comments__field input:focus-visible {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset);
}
.calmlens-comments__more-replies { margin-block-start: 8px; padding-inline-start: 16px; }
.calmlens-comments__more { display: grid; justify-items: center; gap: 8px; }
`;
