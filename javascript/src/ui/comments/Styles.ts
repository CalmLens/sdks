import { CALMLENS_THEME } from "../Theme";
import { SCHEME_COLORS } from "../ThemeColors";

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
  /* Buttons and fields: two thirds of the radius, 8px with the default 12px. */
  --calmlens-control-radius: calc(var(--calmlens-radius) * 2 / 3);
  --calmlens-comments-background: transparent;
  --calmlens-comments-text: var(--calmlens-site-text, inherit);
  --calmlens-comments-font: var(--calmlens-site-font, inherit);
  --calmlens-border: var(--calmlens-site-border, color-mix(in srgb, currentColor 18%, transparent));
  --calmlens-surface: var(--calmlens-site-surface, color-mix(in srgb, currentColor 4%, transparent));
  --calmlens-muted: var(--calmlens-site-muted, color-mix(in srgb, currentColor 72%, transparent));
  --calmlens-link: var(--calmlens-site-link, var(--calmlens-accent));
  --calmlens-danger: var(--calmlens-site-danger, ${CALMLENS_THEME.danger});
  --calmlens-comments-branding-color: var(--calmlens-muted);
  --calmlens-focus-ring: var(--calmlens-accent);
  --calmlens-focus-width: 2px;
  --calmlens-focus-offset: 2px;
  display: block; box-sizing: border-box;
  font-family: var(--calmlens-comments-font); color: var(--calmlens-comments-text);
  background: var(--calmlens-comments-background);
}
/* A fixed scheme gives the widget its own text colour when the site's theme leaves it unset; the
   widget never paints a background of its own, so it sits on the page's. */
:where(.calmlens-comments[data-color-scheme="light"]) {
  color-scheme: light;
  --calmlens-comments-text: var(--calmlens-site-text, ${SCHEME_COLORS.light.text});
}
:where(.calmlens-comments[data-color-scheme="dark"]) {
  color-scheme: dark;
  --calmlens-comments-text: var(--calmlens-site-text, ${SCHEME_COLORS.dark.text});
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
.calmlens-comments__select, .calmlens-comments__field input, .calmlens-comments__input, .calmlens-comments__box {
  font: inherit; color: inherit; background: var(--calmlens-surface);
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-control-radius);
}
.calmlens-comments__select { padding-block: 4px; padding-inline: 8px; }
@supports (appearance: base-select) and selector(::picker(select)) {
  .calmlens-comments__select, .calmlens-comments__select::picker(select) {
    appearance: base-select;
  }
  .calmlens-comments__select {
    align-items: center; gap: 12px; min-block-size: 32px; padding-inline: 10px; cursor: pointer;
  }
  .calmlens-comments__select::picker-icon {
    content: ""; inline-size: 0.45em; block-size: 0.45em; margin-block-start: -0.2em;
    color: inherit; border-inline-end: 1.5px solid; border-block-end: 1.5px solid; transform: rotate(45deg);
  }
  .calmlens-comments__select:open::picker-icon { margin-block-start: 0.2em; transform: rotate(225deg); }
  .calmlens-comments__select::picker(select) {
    position-area: block-end span-inline-start;
    min-inline-size: 10em; margin-block: 6px; padding: 4px;
    font: inherit; color: inherit; background: var(--calmlens-background, var(--calmlens-site-background, Canvas));
    border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius);
    box-shadow: 0 4px 12px light-dark(rgb(0 0 0 / 0.08), rgb(0 0 0 / 0.32));
  }
  .calmlens-comments__select option {
    display: flex; align-items: center; gap: 12px; padding: 8px 10px; cursor: pointer;
    border-radius: var(--calmlens-control-radius);
  }
  .calmlens-comments__select option:checked {
    font-weight: 600; background: color-mix(in srgb, var(--calmlens-accent) 10%, transparent);
  }
  .calmlens-comments__select option::checkmark {
    order: 1; margin-inline-start: auto; color: var(--calmlens-link);
  }
  .calmlens-comments__select option:is(:hover, :focus-visible) {
    background: color-mix(in srgb, var(--calmlens-accent) 18%, transparent);
    outline-offset: -2px;
  }
}
.calmlens-comments__notice, .calmlens-comments__empty { margin: 0; color: var(--calmlens-muted); }
.calmlens-comments__notice { display: grid; gap: 8px; justify-items: start; }
.calmlens-comments__notice p { margin: 0; }
.calmlens-comments__account { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.calmlens-comments__signed-in { font-weight: 500; }
.calmlens-comments__account-menu { position: relative; margin-inline-start: auto; }
.calmlens-comments__account-toggle {
  display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 0.875em; font-weight: 500;
  margin: 0; padding-block: 4px; padding-inline: 10px; min-block-size: 32px; cursor: pointer; color: inherit;
  background: var(--calmlens-surface); border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-control-radius);
}
.calmlens-comments__account-toggle::after {
  content: ""; inline-size: 0.45em; block-size: 0.45em; margin-block-start: -0.2em;
  border-inline-end: 1.5px solid currentColor; border-block-end: 1.5px solid currentColor; transform: rotate(45deg);
}
.calmlens-comments__account-toggle[aria-expanded="true"]::after { margin-block-start: 0.2em; transform: rotate(225deg); }
.calmlens-comments__account-toggle:hover { background: color-mix(in srgb, var(--calmlens-accent) 8%, var(--calmlens-surface)); }
/* The panel drops down over the thread instead of pushing it down, so it needs an opaque ground:
   the widget's surface over the site theme's background, or the system's for its colour scheme. */
.calmlens-comments__account-actions {
  position: absolute; inset-block-start: calc(100% + 6px); inset-inline-end: 0; z-index: 10;
  display: grid; gap: 4px; justify-items: stretch; min-inline-size: 240px; max-inline-size: min(320px, 90vw); padding: 8px;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius);
  background: linear-gradient(var(--calmlens-surface), var(--calmlens-surface)), var(--calmlens-site-background, Canvas);
  color: inherit;
  /* Always a dark shadow, never a light glow: barely there on light pages, a little deeper on dark ones. */
  box-shadow: 0 4px 12px rgb(0 0 0 / 0.08);
  box-shadow: 0 4px 12px light-dark(rgb(0 0 0 / 0.08), rgb(0 0 0 / 0.32));
}
/* The picture row: the picture beside Change picture and Remove, with any note under them. */
.calmlens-comments__avatar-settings { display: flex; align-items: center; gap: 12px; padding: 4px; }
.calmlens-comments__avatar-settings > .calmlens-comments__avatar { inline-size: 44px; block-size: 44px; font-size: 1.125rem; }
.calmlens-comments__avatar-controls { display: grid; gap: 4px; min-inline-size: 0; }
.calmlens-comments__avatar-controls .calmlens-comments__buttons { gap: 4px; }
.calmlens-comments__avatar-controls .calmlens-comments__buttons > :first-child { border-color: var(--calmlens-border); }
.calmlens-comments__avatar-note { margin: 0; font-size: 0.8125em; color: var(--calmlens-muted); }
.calmlens-comments__separator { margin: 4px -8px; border: 0; border-block-start: 1px solid var(--calmlens-border); }
.calmlens-comments__account-actions > .calmlens-comments__action { justify-content: flex-start; text-align: start; }
.calmlens-comments__sign-in, .calmlens-comments__composer { display: grid; gap: 8px; }
.calmlens-comments__sign-in p { margin: 0; }
/* The human check takes no space unless Cloudflare needs the reader to interact. */
.calmlens-comments__human-check { display: block; border: 0; width: 300px; max-width: 100%; height: 0; }
.calmlens-comments__human-check[data-interactive] { height: 65px; }

.calmlens-comments__human-check-prompt p { margin: 0 0 0.5em; font-size: 0.875em; }
.calmlens-comments__human-check-space { height: 65px; max-width: 300px; }
.calmlens-comments__field { display: grid; gap: 4px; font-size: 0.875em; max-inline-size: 360px; }
.calmlens-comments__field input { padding-block: 8px; padding-inline: 10px; font-size: 1rem; }
.calmlens-comments__input {
  inline-size: 100%; min-block-size: 3em; padding-block: 10px; padding-inline: 12px; resize: vertical; line-height: 1.5;
}
.calmlens-comments__buttons { display: flex; flex-wrap: wrap; gap: 8px; }
/* Keep actions in flow so a longer posting label or a wrapped reply toolbar grows the box. */
.calmlens-comments__box { min-inline-size: 0; }
.calmlens-comments__box > .calmlens-comments__input {
  display: block; border: 0; background: transparent;
  field-sizing: content; min-block-size: calc(2lh + 20px); max-block-size: 14lh;
}
@supports (field-sizing: content) {
  .calmlens-comments__box > .calmlens-comments__input { resize: none; }
}
.calmlens-comments__box:has(> .calmlens-comments__input:focus-visible) > .calmlens-comments__input { outline: none; }
.calmlens-comments__box:has(> .calmlens-comments__input:focus-visible) {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset);
}
.calmlens-comments__footer {
  display: flex; flex-wrap: wrap; align-items: flex-end; justify-content: flex-end; gap: 8px;
  padding: 8px; padding-block-start: 0;
}
.calmlens-comments__footer .calmlens-comments__buttons { justify-content: flex-end; min-inline-size: 0; }
.calmlens-comments__footer .calmlens-comments__attachments { margin-inline-end: auto; min-inline-size: 0; }
.calmlens-comments__footer .calmlens-button { max-inline-size: 100%; white-space: normal; overflow-wrap: anywhere; }
.calmlens-comments__attachments { display: grid; gap: 8px; justify-items: start; }
.calmlens-comments__attachment-list { list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 8px; }
.calmlens-comments__attachment {
  display: inline-flex; align-items: center; gap: 6px; padding: 4px 8px; font-size: 0.875em;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-control-radius); background: var(--calmlens-surface);
}
.calmlens-comments__attachment img { display: block; object-fit: cover; border-radius: calc(var(--calmlens-control-radius) / 2); }
.calmlens-comments__note { margin: 0; font-size: 0.875em; color: var(--calmlens-muted); }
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
.calmlens-comment__attachments { display: flex; flex-wrap: wrap; gap: 8px; }
.calmlens-comment__attachment { display: block; max-inline-size: 100%; border-radius: var(--calmlens-control-radius); overflow: hidden; }
.calmlens-comment__attachment img, video.calmlens-comment__attachment { display: block; max-inline-size: min(240px, 100%); max-block-size: 200px; object-fit: cover; }
.calmlens-comment__note { margin: 0; font-size: 0.875em; color: var(--calmlens-muted); }
/* While a thread loads: its layout in grey shapes, so nothing moves when it arrives. The widget made
   again for a thread it showed before keeps that thread's height. */
.calmlens-comments__content[data-reserved] { block-size: var(--calmlens-comments-reserved); overflow: clip; }
.calmlens-comments__skeleton { display: grid; gap: 16px; }
.calmlens-comments__bone {
  display: block; flex: none; inline-size: 100%; block-size: 0.875em; margin-block: 0.34em; border-radius: 999px;
  background: var(--calmlens-border);
}
.calmlens-comments__bone[data-shape="avatar"] { inline-size: 32px; block-size: 32px; margin: 0; border-radius: 50%; }
.calmlens-comments__bone[data-shape="name"] { inline-size: 8em; }
.calmlens-comments__bone[data-shape="text"] { inline-size: 12em; max-inline-size: 50%; }
.calmlens-comments__bone[data-shape="toggle"] {
  inline-size: 7em; block-size: 32px; margin: 0; margin-inline-start: auto; border-radius: var(--calmlens-control-radius);
}
.calmlens-comments__bone[data-shape="last-line"] { inline-size: 60%; }
.calmlens-comment[data-skeleton] { gap: 0; }
.calmlens-comment[data-skeleton] .calmlens-comment__header { margin-block-end: 6px; }
.calmlens-comments__input[data-skeleton] { display: block; block-size: calc(4.5em + 22px); }
.calmlens-button[data-skeleton] { display: inline-block; inline-size: 5em; border-color: transparent; background: var(--calmlens-border); }
.calmlens-comments__more-replies > [data-skeleton] { margin-block-end: 8px; }
@media (prefers-reduced-motion: no-preference) {
  .calmlens-comments__bone, .calmlens-button[data-skeleton] {
    background: linear-gradient(90deg, transparent 35%, color-mix(in srgb, var(--calmlens-surface) 70%, transparent) 50%, transparent 65%)
      var(--calmlens-border);
    background-size: 300% 100%;
    animation: calmlens-comments-shimmer 1.6s linear infinite;
  }
}
@keyframes calmlens-comments-shimmer { from { background-position: 100% 0; } to { background-position: 0 0; } }
/* Comment counts (fillCommentCounts): digits of one width, and an empty element keeps room for a
   count such as "12 comments" (ten figure spaces) until it's filled. */
:where([data-calmlens-comment-count]) { font-variant-numeric: tabular-nums; }
:where([data-calmlens-comment-count]:empty)::before { content: "\\2007\\2007\\2007\\2007\\2007\\2007\\2007\\2007\\2007\\2007"; }
.calmlens-comments__avatar {
  display: inline-grid; place-items: center; inline-size: 32px; block-size: 32px; flex: none; border-radius: 50%;
  object-fit: cover; font-weight: 600; font-size: 0.875rem;
  color: var(--calmlens-accent-text); background: var(--calmlens-accent);
}
.calmlens-comment__actions, .calmlens-comments__confirm { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
.calmlens-comments__confirm p { margin: 0; }
.calmlens-comments__action {
  font: inherit; font-size: 0.875em; font-weight: 500; margin: 0; padding-block: 4px; padding-inline: 8px;
  min-block-size: 32px; border-radius: var(--calmlens-control-radius); border: 1px solid transparent; background: none; color: inherit; cursor: pointer;
}
.calmlens-comments__action:hover:not(:disabled) { background: color-mix(in srgb, var(--calmlens-accent) 8%, transparent); }
.calmlens-comments__action[aria-pressed="true"] { color: var(--calmlens-link); }
.calmlens-comments__action[data-tone="danger"] { color: var(--calmlens-danger); }
.calmlens-comments__action:disabled { cursor: not-allowed; border-style: dashed; border-color: var(--calmlens-border); color: var(--calmlens-muted); }
/* Every control in the widget, the site's own fields and links included, gets the theme's ring; at
   zero specificity, so the rules below and a page's own styles still win. */
:where(.calmlens-comments) :where(:focus-visible) {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset);
}
.calmlens-comments__action:focus-visible, .calmlens-comments__account-toggle:focus-visible,
.calmlens-comments__select:focus-visible, .calmlens-comments__input:focus-visible, .calmlens-comments__field input:focus-visible {
  outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset);
}
.calmlens-comments__branding { margin: 0; font-size: 0.75em; text-align: end; }
.calmlens-comments__branding a { color: var(--calmlens-comments-branding-color); text-decoration: none; }
.calmlens-comments__branding a:hover { text-decoration: underline; }
.calmlens-comments__more-replies { margin-block-start: 8px; padding-inline-start: 16px; }
.calmlens-comments__more { display: grid; justify-items: center; gap: 8px; }
`;
