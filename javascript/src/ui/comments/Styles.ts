import { WIDGET_STYLES } from "../WidgetStyles";

/**
 * The comments widget's styles, part of the components' stylesheet (`calmlens/styles.css`). The
 * site's saved theme arrives as `--calmlens-site-*` properties on the widget, worked out for
 * contrast (`ThemeColors.ts`); each `--calmlens-*` default below reads it, at zero specificity,
 * so a page's own `--calmlens-*` values on `calmlens-comments` (or `.calmlens-comments`) still win.
 */
export const COMMENT_RULES = `
:where(.calmlens-comments) {
  --calmlens-comments-background: transparent;
  --calmlens-comments-text: var(--calmlens-site-text, var(--calmlens-default-text, inherit));
  --calmlens-comments-font: var(--calmlens-site-font, inherit);
  --calmlens-link: var(--calmlens-site-link, var(--calmlens-accent));
  --calmlens-comments-branding-color: var(--calmlens-muted);
  display: block;
  font-family: var(--calmlens-comments-font); color: var(--calmlens-comments-text);
  background: var(--calmlens-comments-background);
}
.calmlens-comments *::before, .calmlens-comments *::after { box-sizing: border-box; }
.calmlens-comments [hidden] { display: none; }
.calmlens-comments__content { display: grid; gap: 16px; padding: var(--calmlens-comments-padding, 0); }
.calmlens-comments__body { display: contents; }
.calmlens-comments__header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px; }
.calmlens-comments__title { margin: 0; font-size: 1.25em; font-weight: 600; }
.calmlens-comments__title:focus { outline: none; }
.calmlens-comments__sort { display: inline-flex; align-items: center; gap: 8px; font-size: 0.875em; }
.calmlens-comments__select { padding-block: 4px; padding-inline: 8px; }
@supports (appearance: base-select) and selector(::picker(select)) {
  .calmlens-comments__select, .calmlens-comments__select::picker(select) {
    appearance: base-select;
  }
  .calmlens-comments__select {
    align-items: center; gap: 12px; min-block-size: 32px; min-inline-size: 7em; padding-inline: 10px; cursor: pointer;
  }
  .calmlens-comments__select::picker-icon {
    content: ""; inline-size: 0.45em; block-size: 0.45em; margin-block-start: -0.2em;
    color: inherit; border-inline-end: 1.5px solid; border-block-end: 1.5px solid; transform: rotate(45deg);
  }
  .calmlens-comments__select:open::picker-icon { margin-block-start: 0.2em; transform: rotate(225deg); }
  .calmlens-comments__select::picker(select) {
    position-area: block-end span-inline-start;
    min-inline-size: 10em; margin-block: 6px; padding: 4px;
    font: inherit; color: inherit; background: linear-gradient(var(--calmlens-surface), var(--calmlens-surface)), var(--calmlens-site-background, Canvas);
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
.calmlens-comments__attachments { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; max-inline-size: 100%; }
.calmlens-comments__action.calmlens-comments__attach {
  display: inline-grid; place-items: center; inline-size: 36px; block-size: 36px;
  padding: 0; color: var(--calmlens-muted); border-radius: var(--calmlens-control-radius);
}
.calmlens-comments__attach svg { width: 20px; height: 20px; }
.calmlens-comments__attach:hover:not(:disabled) { color: var(--calmlens-accent); }
.calmlens-comments__attachment-list {
  list-style: none; margin: 0; padding: 0; display: flex; flex-wrap: wrap; gap: 6px; min-inline-size: 0;
}
.calmlens-comments__attachment {
  display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 6px;
  padding: 4px; font-size: 0.875em; max-inline-size: min(100%, 14rem); min-inline-size: 0;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-control-radius);
  background: var(--calmlens-surface);
}
.calmlens-comments__thumbnail { display: grid; place-items: center; position: relative; border-radius: 50%; }
.calmlens-comments__attachment .calmlens-comments__thumbnail {
  inline-size: 40px; block-size: 40px; border-radius: calc(var(--calmlens-control-radius) / 2);
  color: var(--calmlens-muted); background: color-mix(in srgb, currentColor 5%, var(--calmlens-surface));
}
.calmlens-comments__thumbnail > * { grid-area: 1 / 1; }
.calmlens-comments__attachment img { display: block; inline-size: 100%; block-size: 100%; object-fit: cover; border-radius: inherit; }
.calmlens-comments__thumbnail:has(.calmlens-spinner)::before {
  content: ""; position: absolute; inset: 0; background: rgb(0 0 0 / 55%); border-radius: inherit;
}
.calmlens-comments__thumbnail .calmlens-spinner { position: relative; color: white; font-size: 1rem; }
.calmlens-comments__filename { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.calmlens-comments__attachment .calmlens-comments__action { grid-area: 1 / 3; padding: 6px; }
.calmlens-comments__attachment .calmlens-comments__error { grid-column: 1 / -1; overflow-wrap: anywhere; }
.calmlens-comments__attachment[data-stage="failed"] { border-color: var(--calmlens-danger); }
.calmlens-comments__note { margin: 0; font-size: 0.875em; color: var(--calmlens-muted); }
.calmlens-comments__error { margin: 0; font-size: 0.875em; color: var(--calmlens-danger); }
.calmlens-comments__error:focus { outline: none; }
.calmlens-comments__list { list-style: none; margin: 0; padding: 0; min-inline-size: 0; }
.calmlens-comments__list > li + li { border-block-start: 1px solid var(--calmlens-border); }
.calmlens-comments__list .calmlens-comments__list { padding-inline-start: min(3rem, 12%); }
.calmlens-comment { display: grid; grid-template-columns: minmax(0, 1fr); gap: 5px; padding-block: 16px; }
.calmlens-comments__list > li:first-child > .calmlens-comment { padding-block-start: 0; }
.calmlens-comment:focus { outline: none; }
.calmlens-comment:focus-visible { outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset); }
.calmlens-comment__header { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; font-size: 0.875em; }
.calmlens-comment__author { font-weight: 600; overflow-wrap: anywhere; }
/* Keep text, media and actions on one reading edge beside the avatar. */
.calmlens-comment:has(> .calmlens-comment__header > .calmlens-comments__avatar) {
  --avatar-size: 36px; padding-inline-start: calc(var(--avatar-size) + 12px);
}
.calmlens-comment__header { position: relative; }
.calmlens-comment__header > .calmlens-comments__avatar {
  position: absolute; inset-inline-end: calc(100% + 12px); inset-block-start: 0;
  inline-size: var(--avatar-size); block-size: var(--avatar-size);
}
.calmlens-comments__list .calmlens-comments__list .calmlens-comment:has(> .calmlens-comment__header > .calmlens-comments__avatar) { --avatar-size: 26px; }
.calmlens-comments__list .calmlens-comments__list .calmlens-comments__avatar { font-size: 0.75rem; }
.calmlens-comment__time, .calmlens-comment__edited { font-size: 0.9em; }
.calmlens-comment[data-status="removed"] .calmlens-comment__author,
.calmlens-comment[data-status="deleted"] .calmlens-comment__author { font-weight: 400; font-style: italic; }
.calmlens-comment__time, .calmlens-comment__edited { color: var(--calmlens-muted); }
.calmlens-comment__badge {
  padding-block: 1px; padding-inline: 8px; border-radius: 999px; font-size: 0.8125em; font-weight: 500;
  color: var(--calmlens-accent-text); background: var(--calmlens-accent);
}
.calmlens-comment__body { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.55; }
.calmlens-comment__attachments {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; max-inline-size: 32rem;
}
.calmlens-comment__attachment {
  display: block; inline-size: 100%; min-inline-size: 0; aspect-ratio: 4 / 3; overflow: hidden;
  background: color-mix(in srgb, currentColor 4%, var(--calmlens-surface)); border-radius: var(--calmlens-control-radius);
}
.calmlens-comment__attachment img { display: block; inline-size: 100%; block-size: 100%; object-fit: cover; }
.calmlens-comment__attachment:only-child, .calmlens-comment__attachment:first-child:nth-last-child(3) {
  grid-column: 1 / -1; aspect-ratio: 16 / 9;
}
.calmlens-comment__attachment:only-child { aspect-ratio: auto; inline-size: fit-content; max-inline-size: 100%; }
.calmlens-comment__attachment:only-child img, video.calmlens-comment__attachment:only-child {
  inline-size: auto; block-size: auto; max-inline-size: 100%; max-block-size: 22rem; object-fit: contain;
}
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
.calmlens-comments__action[aria-pressed="true"] { color: var(--calmlens-link); }
.calmlens-comments__action[data-tone="danger"] { color: var(--calmlens-danger); }
.calmlens-comments__branding { margin: 0; font-size: 0.75em; text-align: end; }
.calmlens-comments__branding a { color: var(--calmlens-comments-branding-color); text-decoration: none; }
.calmlens-comments__branding a:hover { text-decoration: underline; }
.calmlens-comment__actions { margin-inline-start: -8px; }
.calmlens-comment__actions > .calmlens-comments__action, .calmlens-comments__more-replies .calmlens-comments__action {
  display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; font-weight: 600;
}
.calmlens-comment__actions > .calmlens-button[aria-pressed]:disabled { border-color: transparent; cursor: default; }
.calmlens-comment__actions > [aria-pressed="true"] svg { fill: currentColor; }
.calmlens-comments__more-replies { padding-inline-start: min(2.5rem, 10%); padding-block-end: 12px; }
.calmlens-comments__more-replies .calmlens-comments__action { color: var(--calmlens-link); }
.calmlens-comments__more { display: grid; justify-items: center; gap: 8px; }
`;

export const COMMENTS_STYLES = /* @__PURE__ */ [WIDGET_STYLES, COMMENT_RULES].join("");
