import { COMPOSER_RULES } from "../composer/Styles";
import { WIDGET_STYLES } from "../WidgetStyles";

/**
 * The comments widget's styles, part of the components' stylesheet (`calmlens/styles.css`). The
 * site's saved theme arrives as `--calmlens-site-*` properties on the widget, worked out for
 * contrast (`ThemeColors.ts`); each `--calmlens-*` default below reads it, at zero specificity,
 * so a page's own `--calmlens-*` values on `calmlens-comments` (or `[data-cl-widget="comments"]`) still win.
 */
export const COMMENT_RULES = `
:where([data-cl-widget="comments"]) {
  --calmlens-comments-background: transparent;
  --calmlens-comments-text: var(--calmlens-site-text, var(--calmlens-default-text, inherit));
  --calmlens-comments-font: var(--calmlens-site-font, inherit);
  --calmlens-link: var(--calmlens-site-link, var(--calmlens-accent));
  --calmlens-comments-branding-color: var(--calmlens-muted);
  display: block;
  font-family: var(--calmlens-comments-font); color: var(--calmlens-comments-text);
  background: var(--calmlens-comments-background);
}
[data-cl-widget="comments"] *::before, [data-cl-widget="comments"] *::after { box-sizing: border-box; }
[data-cl-widget="comments"] [hidden] { display: none; }
[data-cl-part="comments-content"] { display: grid; gap: 16px; padding: var(--calmlens-comments-padding, 0); }
[data-cl-part="comments-body"] { display: contents; }
[data-cl-part="comments-header"] {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px 16px;
  padding-block-end: 10px; border-block-end: 1px solid var(--calmlens-border);
}
[data-cl-part="comments-title"] {
  margin: 0; font-size: 0.875em; font-weight: 600; color: var(--calmlens-muted);
  font-variant-numeric: tabular-nums;
}
[data-cl-part="comments-title"]:focus { outline: none; }
[data-cl-part="comments-header-controls"] {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-inline-start: auto;
}
[data-cl-part="comments-header-controls"]:not(:has([data-cl-part="comments-sort"], [data-cl-part="comments-account"])) {
  display: none;
}
[data-cl-part="comments-header-account"] { display: contents; }
[data-cl-part="comments-sort"] { display: inline-flex; align-items: center; gap: 8px; font-size: 0.875em; }
[data-cl-part="comments-select"] { padding-block: 4px; padding-inline: 8px; font-size: max(1rem, 1em); }
@supports (appearance: base-select) and selector(::picker(select)) {
  [data-cl-part="comments-select"], [data-cl-part="comments-select"]::picker(select) {
    appearance: base-select;
  }
  [data-cl-part="comments-select"] {
    align-items: center; gap: 12px; min-block-size: 32px; min-inline-size: 7em; padding-inline: 10px; cursor: pointer;
  }
  [data-cl-part="comments-select"]::picker-icon {
    content: ""; inline-size: 0.45em; block-size: 0.45em; margin-block-start: -0.2em;
    color: inherit; border-inline-end: 1.5px solid; border-block-end: 1.5px solid; transform: rotate(45deg);
  }
  [data-cl-part="comments-select"]:open::picker-icon { margin-block-start: 0.2em; transform: rotate(225deg); }
  [data-cl-part="comments-select"]::picker(select) {
    position-area: block-end span-inline-start;
    min-inline-size: 10em; margin-block: 6px; padding: 4px;
    font: inherit; color: inherit; background: linear-gradient(var(--calmlens-surface), var(--calmlens-surface)), var(--calmlens-site-background, Canvas);
    border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius);
    box-shadow: 0 4px 12px light-dark(rgb(0 0 0 / 0.08), rgb(0 0 0 / 0.32));
  }
  [data-cl-part="comments-select"] option {
    display: flex; align-items: center; gap: 12px; padding: 8px 10px; cursor: pointer;
    border-radius: var(--calmlens-control-radius);
  }
  [data-cl-part="comments-select"] option:checked {
    font-weight: 600; background: color-mix(in srgb, var(--calmlens-accent) 10%, transparent);
  }
  [data-cl-part="comments-select"] option::checkmark { display: none; }
  [data-cl-part="comments-select-check"] {
    inline-size: 16px; block-size: 16px; flex: none; margin-inline-start: auto;
    color: var(--calmlens-link); visibility: hidden;
  }
  [data-cl-part="comments-select"] option:checked [data-cl-part="comments-select-check"] {
    visibility: visible;
  }
  [data-cl-part="comments-select"] option:is(:hover, :focus-visible) {
    background: color-mix(in srgb, var(--calmlens-accent) 18%, transparent);
    outline-offset: -2px;
  }
}
[data-cl-part="comments-notice"], [data-cl-part="comments-empty"] { margin: 0; color: var(--calmlens-muted); }
[data-cl-part="comments-notice"] { display: grid; gap: 8px; justify-items: start; }
[data-cl-part="comments-notice"] p { margin: 0; }
[data-cl-part="comments-notice"][role="alert"] > p { color: var(--calmlens-danger); }
[data-cl-part="comments-account"] { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
[data-cl-part="comments-header"] [data-cl-part="comments-account"] { gap: 8px; font-size: 0.875em; }
[data-cl-part="comments-header"] [data-cl-part="comments-account-menu"] { margin-inline-start: 0; }
[data-cl-part="comments-header"] [data-cl-part="comments-account-toggle"] { padding-inline: 6px 10px; font-size: 1em; }
[data-cl-part="comments-header"] [data-cl-part="comments-account-toggle"] > [data-cl-part="comments-avatar"] {
  inline-size: 22px; block-size: 22px; font-size: 0.7rem;
}
[data-cl-part="comments-header"] [data-cl-part="comments-account"] > [data-cl-button] {
  min-block-size: 32px; padding-block: 4px; padding-inline: 12px; font-size: 1em;
}
[data-cl-part="comments-signed-in"] {
  font-weight: 500; max-inline-size: 12em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
[data-cl-part="comments-account-menu"] { position: relative; margin-inline-start: auto; }
[data-cl-part="comments-account-toggle"] {
  display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 0.875em; font-weight: 500;
  margin: 0; padding-block: 4px; padding-inline: 10px; min-block-size: 32px; cursor: pointer; color: inherit;
  background: var(--calmlens-surface); border: 1px solid var(--calmlens-control-border); border-radius: var(--calmlens-control-radius);
}
[data-cl-part="comments-account-toggle"]::after {
  content: ""; inline-size: 0.45em; block-size: 0.45em; margin-block-start: -0.2em;
  border-inline-end: 1.5px solid currentColor; border-block-end: 1.5px solid currentColor; transform: rotate(45deg);
}
[data-cl-part="comments-account-toggle"][aria-expanded="true"]::after { margin-block-start: 0.2em; transform: rotate(225deg); }
[data-cl-part="comments-account-toggle"]:hover { background: color-mix(in srgb, var(--calmlens-accent) 8%, var(--calmlens-surface)); }
/* The panel drops down over the thread instead of pushing it down, so it needs an opaque ground:
   the widget's surface over the site theme's background, or the system's for its colour scheme. */
[data-cl-part="comments-account-actions"] {
  position: fixed; inset-block-start: 0; inset-inline-start: 0; margin: 0; z-index: 2147483646;
  display: grid; gap: 4px; justify-items: stretch; min-inline-size: 240px; max-inline-size: min(320px, 90vw); padding: 8px;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius);
  background: linear-gradient(var(--calmlens-surface), var(--calmlens-surface)), var(--calmlens-site-background, Canvas);
  color: inherit;
  /* Always a dark shadow, never a light glow: barely there on light pages, a little deeper on dark ones. */
  box-shadow: 0 4px 12px rgb(0 0 0 / 0.08);
  box-shadow: 0 4px 12px light-dark(rgb(0 0 0 / 0.08), rgb(0 0 0 / 0.32));
}
[data-cl-part="comments-account-actions"][popover]:not(:popover-open) { display: none; }
/* The picture row: the picture beside Change picture and Remove, with any note under them. */
[data-cl-part="comments-avatar-settings"] { display: flex; align-items: center; gap: 12px; padding: 4px; }
[data-cl-part="comments-avatar-settings"] > [data-cl-part="comments-avatar"] { inline-size: 44px; block-size: 44px; font-size: 1.125rem; }
[data-cl-part="comments-avatar-controls"] { display: grid; gap: 4px; min-inline-size: 0; }
[data-cl-part="comments-avatar-controls"] [data-cl-part="comments-buttons"] { gap: 4px; }
[data-cl-part="comments-avatar-note"] { margin: 0; font-size: 0.8125em; color: var(--calmlens-muted); }
[data-cl-part="comments-separator"] { margin: 4px -8px; border: 0; border-block-start: 1px solid var(--calmlens-border); }
[data-cl-part="comments-account-option"] {
  display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 6px 8px;
  font-size: 0.875em; cursor: pointer; border-radius: var(--calmlens-control-radius);
}
[data-cl-part="comments-account-option"]:hover { background: color-mix(in srgb, var(--calmlens-accent) 8%, transparent); }
[data-cl-part="comments-account-actions"] > [data-cl-part="comments-action"] { justify-content: flex-start; text-align: start; }
[data-cl-part="comments-sign-in"], [data-cl-part="comments-composer"] { display: grid; gap: 8px; }
[data-cl-part="comments-sign-in"] p { margin: 0; }
/* The human check takes no space unless Cloudflare needs the reader to interact. */
[data-cl-part="comments-human-check"] { display: block; border: 0; width: 300px; max-width: 100%; height: 0; }
[data-cl-part="comments-human-check"][data-cl-interactive] { height: 65px; }

[data-cl-part="comments-human-check-prompt"] p { margin: 0 0 0.5em; font-size: 0.875em; }
[data-cl-part="comments-human-check-row"] { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-block-end: 0.5em; }
[data-cl-part="comments-human-check-row"] p { margin: 0; }
[data-cl-part="comments-human-check-space"] { height: 65px; max-width: 300px; }
[data-cl-part="comments-field"] { display: grid; gap: 4px; font-size: 0.875em; max-inline-size: 360px; }
[data-cl-part="comments-field"] input { padding-block: 8px; padding-inline: 10px; font-size: 1rem; }
[data-cl-part="comments-input"] {
  inline-size: 100%; min-block-size: 3em; padding-block: 10px; padding-inline: 12px; resize: vertical; line-height: 1.5; font-size: max(1rem, 1em);
}
[data-cl-part="comments-buttons"] { display: flex; flex-wrap: wrap; gap: 8px; }
[data-cl-part="comments-note"] { margin: 0; font-size: 0.875em; color: var(--calmlens-muted); }
[data-cl-part="comments-error"] { margin: 0; font-size: 0.875em; color: var(--calmlens-danger); }
[data-cl-part="comments-error"]:focus { outline: none; }
[data-cl-part="comments-input"][aria-invalid="true"],
[data-cl-part="comments-field"] input[aria-invalid="true"] { border-color: var(--calmlens-danger-border); }
[data-cl-part="comments-list"] { list-style: none; margin: 0; padding: 0; min-inline-size: 0; }
[data-cl-part="comments-list"] > li + li { border-block-start: 1px solid var(--calmlens-border); }
[data-cl-part="comments-list"] [data-cl-part="comments-list"] { padding-inline-start: min(3rem, 12%); }
[data-cl-part="comment"] { display: grid; grid-template-columns: minmax(0, 1fr); gap: 5px; padding-block: 16px; }
[data-cl-part="comments-list"] > li:first-child > [data-cl-part="comment"] { padding-block-start: 0; }
[data-cl-part="comment"]:focus { outline: none; }
[data-cl-part="comment"]:focus-visible { outline: var(--calmlens-focus-width) solid var(--calmlens-focus-ring); outline-offset: var(--calmlens-focus-offset); }
[data-cl-part="comment-header"] { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin: 0; padding: 0; border: 0; background: transparent; box-shadow: none; font-size: 0.875em; }
[data-cl-part="comment-author"] { font-weight: 600; overflow-wrap: anywhere; }
/* Keep text, media and actions on one reading edge beside the avatar. */
[data-cl-part="comment"]:has(> [data-cl-part="comment-header"] > [data-cl-part="comments-avatar"]) {
  --calmlens-avatar-size: 36px; padding-inline-start: calc(var(--calmlens-avatar-size) + 12px);
}
[data-cl-part="comment-header"] { position: relative; }
[data-cl-part="comment-header"] > [data-cl-part="comments-avatar"] {
  position: absolute; inset-inline-end: calc(100% + 12px); inset-block-start: 0;
  inline-size: var(--calmlens-avatar-size); block-size: var(--calmlens-avatar-size);
}
[data-cl-part="comments-list"] [data-cl-part="comments-list"] [data-cl-part="comment"]:has(> [data-cl-part="comment-header"] > [data-cl-part="comments-avatar"]) { --calmlens-avatar-size: 26px; }
[data-cl-part="comments-list"] [data-cl-part="comments-list"] [data-cl-part="comments-avatar"] { font-size: 0.75rem; }
[data-cl-part="comment-time"], [data-cl-part="comment-edited"] { font-size: 0.9em; }
[data-cl-part="comment"][data-cl-status="removed"] [data-cl-part="comment-author"],
[data-cl-part="comment"][data-cl-status="deleted"] [data-cl-part="comment-author"] { font-weight: 400; font-style: italic; }
[data-cl-part="comment-time"], [data-cl-part="comment-edited"] { color: var(--calmlens-muted); }
[data-cl-part="comment-badge"] {
  padding-block: 1px; padding-inline: 8px; border-radius: 999px; font-size: 0.8125em; font-weight: 500;
  color: var(--calmlens-accent-text); background: var(--calmlens-accent);
}
[data-cl-part="comment-badge"][data-cl-tone="warning"] {
  color: light-dark(color-mix(in srgb, var(--calmlens-warning) 85%, black), color-mix(in srgb, var(--calmlens-warning) 40%, #fef3c7));
  background: light-dark(color-mix(in srgb, var(--calmlens-warning) 14%, transparent), color-mix(in srgb, var(--calmlens-warning) 24%, transparent));
}
[data-cl-part="comment-body"] { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.55; }
[data-cl-part="comment-attachments"] {
  display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; max-inline-size: 32rem;
}
[data-cl-part="comment-attachment"] {
  display: block; inline-size: 100%; min-inline-size: 0; aspect-ratio: 4 / 3; overflow: hidden;
  background: color-mix(in srgb, currentColor 4%, var(--calmlens-surface)); border-radius: var(--calmlens-control-radius);
}
[data-cl-part="comment-attachment"] img { display: block; inline-size: 100%; block-size: 100%; object-fit: cover; }
[data-cl-part="comment-attachment"]:only-child, [data-cl-part="comment-attachment"]:first-child:nth-last-child(3) {
  grid-column: 1 / -1; aspect-ratio: 16 / 9;
}
[data-cl-part="comment-attachment"]:only-child { aspect-ratio: auto; inline-size: fit-content; max-inline-size: 100%; }
[data-cl-part="comment-attachment"]:only-child img, video[data-cl-part="comment-attachment"]:only-child {
  inline-size: auto; block-size: auto; max-inline-size: 100%; max-block-size: 22rem; object-fit: contain;
}
[data-cl-part="comment-note"] { margin: 0; font-size: 0.875em; color: var(--calmlens-muted); }
/* While a thread loads: its layout in grey shapes, so nothing moves when it arrives. The widget made
   again for a thread it showed before keeps that thread's height. */
[data-cl-part="comments-content"][data-cl-reserved] { block-size: var(--calmlens-comments-reserved); overflow: clip; }
[data-cl-part="comments-skeleton"] { display: grid; gap: 16px; }
[data-cl-part="comments-bone"] {
  display: block; flex: none; inline-size: 100%; block-size: 0.875em; margin-block: 0.34em; border-radius: 999px;
  background: var(--calmlens-border);
}
[data-cl-part="comments-bone"][data-cl-shape="avatar"] { inline-size: 32px; block-size: 32px; margin: 0; border-radius: 50%; }
[data-cl-part="comments-bone"][data-cl-shape="name"] { inline-size: 8em; }
[data-cl-part="comments-bone"][data-cl-shape="text"] { inline-size: 12em; max-inline-size: 50%; }
[data-cl-part="comments-bone"][data-cl-shape="toggle"] {
  inline-size: 7em; block-size: 32px; margin: 0; margin-inline-start: auto; border-radius: var(--calmlens-control-radius);
}
[data-cl-part="comments-bone"][data-cl-shape="last-line"] { inline-size: 60%; }
[data-cl-part="comment"][data-cl-skeleton] { gap: 0; }
[data-cl-part="comment"][data-cl-skeleton] [data-cl-part="comment-header"] { margin-block-end: 6px; }
[data-cl-part="comments-input"][data-cl-skeleton] { display: block; block-size: calc(4.5em + 22px); }
[data-cl-button][data-cl-skeleton] { display: inline-block; inline-size: 5em; border-color: transparent; background: var(--calmlens-border); }
[data-cl-part="comments-more-replies"] > [data-cl-skeleton] { margin-block-end: 8px; }
@media (prefers-reduced-motion: no-preference) {
  [data-cl-part="comments-bone"], [data-cl-button][data-cl-skeleton] {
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
[data-cl-part="comments-avatar"] {
  display: inline-grid; place-items: center; inline-size: 32px; block-size: 32px; flex: none; border-radius: 50%;
  object-fit: cover; font-weight: 600; font-size: 0.875rem;
  color: var(--calmlens-accent-text); background: var(--calmlens-accent);
}
[data-cl-part="comment-actions"], [data-cl-part="comments-confirm"] { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
[data-cl-part="comment-more-menu"] { position: relative; display: inline-flex; }
[data-cl-part="comment-more-actions"] {
  position: fixed; z-index: 2147483646;
  display: grid; gap: 2px; justify-items: stretch; min-inline-size: 140px; max-inline-size: min(240px, 90vw); padding: 4px;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius);
  background: linear-gradient(var(--calmlens-surface), var(--calmlens-surface)), var(--calmlens-site-background, Canvas);
  color: inherit;
  box-shadow: 0 4px 12px rgb(0 0 0 / 0.08);
  box-shadow: 0 4px 12px light-dark(rgb(0 0 0 / 0.08), rgb(0 0 0 / 0.32));
}
[data-cl-part="comment-more-actions"][popover]:not(:popover-open) { display: none; }
[data-cl-part="comment-more-actions"] > [data-cl-part="comments-action"] { justify-content: flex-start; text-align: start; }
@supports (position-area: block-end) and (position-try-fallbacks: flip-block) {
  [data-cl-part="comment-more-actions"][popover] {
    inset: auto; margin: 0; margin-block-start: 6px;
    position-area: block-end span-inline-end;
    position-try-fallbacks: flip-block, flip-inline, flip-block flip-inline;
  }
}
@media (prefers-reduced-motion: no-preference) {
  [data-cl-part="comment-more-actions"][popover] {
    opacity: 0; transition: opacity, translate, display, overlay; transition-duration: 0.14s; transition-behavior: allow-discrete;
  }
  @supports selector(:popover-open) {
    [data-cl-part="comment-more-actions"][popover] { translate: 0 -0.25rem; }
  }
  [data-cl-part="comment-more-actions"][popover]:popover-open {
    opacity: 1; translate: 0 0; transition-duration: 0.1s;
    @starting-style { opacity: 0; translate: 0 -0.25rem; }
  }
}
[data-cl-part="comments-confirm"] p { margin: 0; }
[data-cl-part="comments-action"][aria-pressed="true"] { color: var(--calmlens-link); }
[data-cl-part="comments-action"][data-cl-tone="danger"] { color: var(--calmlens-danger); }
[data-cl-part="comments-branding"] { margin: 0; font-size: 0.75em; text-align: end; }
[data-cl-part="comments-branding"] a {
  display: inline-flex; align-items: center; gap: 0.4em;
  color: var(--calmlens-comments-branding-color); text-decoration: none;
}
[data-cl-part="comments-branding"] a:hover { color: var(--calmlens-comments-text); }
[data-cl-part="brand-logo"] { display: inline-block; block-size: 1.15em; inline-size: auto; flex: none; }
[data-cl-part="comment-actions"] { margin-inline-start: -8px; }
[data-cl-part="comment-actions"] > [data-cl-part="comments-action"],
[data-cl-part="comment-actions"] [data-cl-part="comment-more-toggle"],
[data-cl-part="comments-more-replies"] [data-cl-part="comments-action"] {
  display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; font-weight: 600;
}
[data-cl-part="comment-actions"] [data-cl-part="comment-more-toggle"] { justify-content: center; padding-inline: 6px; }
[data-cl-part="comment-more-toggle"][aria-expanded="true"] { background: color-mix(in srgb, var(--calmlens-accent) 10%, transparent); }
[data-cl-part="comment-actions"] > [data-cl-button][aria-pressed]:disabled { border-color: transparent; cursor: default; }
[data-cl-part="comment-actions"] > [aria-pressed="true"] svg { fill: currentColor; }
[data-cl-part="comments-more-replies"] { padding-inline-start: min(2.5rem, 10%); padding-block-end: 12px; }
[data-cl-part="comments-more-replies"] [data-cl-part="comments-action"] { color: var(--calmlens-link); }
[data-cl-part="comments-more"] { display: grid; justify-items: center; gap: 8px; }
@media (forced-colors: active) {
  [data-cl-part="comments-select"],
  [data-cl-part="comments-account-toggle"],
  [data-cl-part="comments-account-actions"],
  [data-cl-part="comment-more-actions"],
  [data-cl-part="comments-input"],
  [data-cl-part="comments-field"] input { border-color: CanvasText; }
  [data-cl-part="comments-action"][aria-pressed="true"] { color: Highlight; }
}
`;

export const COMMENTS_STYLES = /* @__PURE__ */ [WIDGET_STYLES, COMPOSER_RULES, COMMENT_RULES].join(
  "",
);
