import { COMPOSER_RULES } from "../composer/Styles";
import { WIDGET_STYLES } from "../WidgetStyles";

/**
 * Styles for `<calmlens-reviews>` (`[data-cl-widget="reviews"]`) and compact summary badges
 * (`[data-calmlens-review-summary]`). Uses the same `--calmlens-*` theme tokens as Comments.
 */
export const REVIEW_RULES = `
:where([data-cl-widget="reviews"]) {
  --calmlens-reviews-background: transparent;
  --calmlens-reviews-text: var(--calmlens-site-text, var(--calmlens-default-text, inherit));
  --calmlens-reviews-font: var(--calmlens-site-font, inherit);
  --calmlens-link: var(--calmlens-site-link, var(--calmlens-accent));
  --calmlens-star: #e59819;
  --calmlens-reviews-branding-color: var(--calmlens-muted);
  display: block;
  font-family: var(--calmlens-reviews-font);
  color: var(--calmlens-reviews-text);
  background: var(--calmlens-reviews-background);
}
[data-cl-widget="reviews"] *::before, [data-cl-widget="reviews"] *::after { box-sizing: border-box; }
[data-cl-widget="reviews"] [hidden] { display: none; }
[data-cl-part="reviews-content"] { display: grid; gap: 20px; padding: var(--calmlens-reviews-padding, 0); }
[data-cl-part="reviews-header"] {
  display: grid;
  grid-template-columns: minmax(140px, auto) minmax(0, 1fr);
  gap: 20px 28px;
  align-items: center;
  padding-block-end: 18px;
  border-block-end: 1px solid var(--calmlens-border);
}
@media (max-width: 560px) {
  [data-cl-part="reviews-header"] { grid-template-columns: 1fr; gap: 16px; }
}
[data-cl-part="reviews-summary"] { display: grid; gap: 6px; align-content: start; }
[data-cl-part="reviews-title"] {
  margin: 0; font-size: 1.05em; font-weight: 600; color: inherit;
}
[data-cl-part="reviews-score-row"] { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
[data-cl-part="reviews-average"] {
  font-size: 2.15em; font-weight: 700; line-height: 1.05; font-variant-numeric: tabular-nums;
}
[data-cl-part="reviews-count"] {
  margin: 0; font-size: 0.875em; color: var(--calmlens-muted); font-variant-numeric: tabular-nums;
}
[data-cl-part="reviews-stars"] {
  display: inline-flex; align-items: center; gap: 2px; vertical-align: middle; line-height: 1;
}
[data-cl-part="reviews-star"] {
  width: 16px; height: 16px; flex: none; color: var(--calmlens-border);
}
[data-cl-part="reviews-star"][data-cl-filled] {
  color: var(--calmlens-star); fill: currentColor;
}
[data-cl-part="reviews-histogram"] {
  display: grid; gap: 6px; margin: 0; padding: 0; list-style: none;
}
[data-cl-part="reviews-bar-row"] {
  display: grid; grid-template-columns: 3.5em minmax(0, 1fr) 2.5em; gap: 8px; align-items: center;
  width: 100%; padding: 2px 4px; border: 0; background: none; color: inherit; font: inherit;
  font-size: 0.8125em; border-radius: var(--calmlens-control-radius); cursor: pointer; text-align: start;
}
[data-cl-part="reviews-bar-row"]:hover {
  background: color-mix(in srgb, var(--calmlens-accent) 6%, transparent);
}
[data-cl-part="reviews-bar-row"][aria-pressed="true"] {
  font-weight: 600; background: color-mix(in srgb, var(--calmlens-accent) 12%, transparent);
}
[data-cl-part="reviews-bar-track"] {
  height: 8px; border-radius: 999px; overflow: hidden;
  background: color-mix(in srgb, var(--calmlens-border) 65%, transparent);
}
[data-cl-part="reviews-bar-fill"] {
  display: block; height: 100%; border-radius: 999px; background: var(--calmlens-star);
}
[data-cl-part="reviews-bar-count"] {
  text-align: end; color: var(--calmlens-muted); font-variant-numeric: tabular-nums;
}
[data-cl-part="reviews-toolbar"] {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px;
}
[data-cl-part="reviews-filters"] { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
[data-cl-part="reviews-chip"] {
  display: inline-flex; align-items: center; gap: 6px; padding: 5px 11px;
  font: inherit; font-size: 0.8125em; color: inherit;
  border: 1px solid var(--calmlens-border); border-radius: 999px;
  background: var(--calmlens-surface); cursor: pointer;
}
[data-cl-part="reviews-chip"]:hover {
  border-color: var(--calmlens-hover-border);
}
[data-cl-part="reviews-chip"][aria-pressed="true"] {
  color: var(--calmlens-link);
  border-color: var(--calmlens-accent);
  background: color-mix(in srgb, var(--calmlens-accent) 10%, var(--calmlens-surface));
  font-weight: 500;
}
[data-cl-part="reviews-controls-right"] {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; margin-inline-start: auto;
}
[data-cl-part="reviews-sort"] { display: inline-flex; align-items: center; gap: 8px; font-size: 0.875em; }
[data-cl-part="reviews-select"] {
  min-block-size: 32px; padding-block: 4px; padding-inline: 8px; font: inherit; font-size: 0.875em;
  color: inherit; background: var(--calmlens-surface); border: 1px solid var(--calmlens-border);
  border-radius: var(--calmlens-control-radius);
}
[data-cl-part="reviews-compose-card"] {
  display: grid; gap: 12px; padding: 16px;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius);
  background: var(--calmlens-surface);
}
[data-cl-part="reviews-form"] { display: grid; gap: 12px; }
[data-cl-part="reviews-field"] { display: grid; gap: 6px; }
[data-cl-part="reviews-label"] { font-size: 0.8125em; font-weight: 600; color: inherit; }
[data-cl-part="reviews-input"] {
  width: 100%; box-sizing: border-box; padding: 8px 10px; font: inherit; font-size: 0.9375em;
  color: inherit; background: var(--calmlens-surface);
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-control-radius);
}
[data-cl-part="reviews-input"]:focus-visible {
  outline: 2px solid var(--calmlens-focus-ring); outline-offset: 1px;
}
[data-cl-part="reviews-picker"] {
  display: inline-flex; align-items: center; gap: 4px; width: fit-content;
}
[data-cl-part="reviews-picker-star"] {
  display: inline-flex; align-items: center; justify-content: center;
  width: 34px; height: 34px; padding: 0; border: 0; background: none; cursor: pointer;
  color: var(--calmlens-border); border-radius: var(--calmlens-control-radius);
}
[data-cl-part="reviews-picker-star"] svg { width: 24px; height: 24px; }
[data-cl-part="reviews-picker-star"][data-cl-active] {
  color: var(--calmlens-star);
}
[data-cl-part="reviews-picker-star"][data-cl-active] svg { fill: currentColor; }
[data-cl-part="reviews-picker-star"]:focus-visible {
  outline: 2px solid var(--calmlens-focus-ring); outline-offset: 1px;
}
[data-cl-part="reviews-own-banner"] {
  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px 16px;
  padding: 12px 16px;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius);
  background: color-mix(in srgb, var(--calmlens-accent) 6%, var(--calmlens-surface));
}
[data-cl-part="reviews-list"] { display: grid; gap: 0; margin: 0; padding: 0; list-style: none; }
[data-cl-part="review"] {
  display: grid; gap: 8px; padding-block: 16px;
  border-block-end: 1px solid var(--calmlens-border);
}
[data-cl-part="review-head"] {
  display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px;
}
[data-cl-part="review-avatar"] {
  display: inline-grid; place-items: center; width: 28px; height: 28px; border-radius: 50%;
  overflow: hidden; flex: none; font-size: 0.75em; font-weight: 600;
  color: var(--calmlens-accent-text); background: var(--calmlens-accent);
}
[data-cl-part="review-avatar"] img { width: 100%; height: 100%; object-fit: cover; }
[data-cl-part="review-author"] { font-weight: 600; font-size: 0.9375em; }
[data-cl-part="review-verified"] {
  display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px;
  font-size: 0.75em; font-weight: 500; border-radius: 999px;
  color: var(--calmlens-success);
  background: color-mix(in srgb, var(--calmlens-success) 10%, transparent);
}
[data-cl-part="review-verified"] svg { width: 13px; height: 13px; }
[data-cl-part="review-badge"] {
  display: inline-flex; align-items: center; padding: 2px 8px;
  font-size: 0.75em; font-weight: 500; border-radius: 999px;
  color: var(--calmlens-link);
  background: color-mix(in srgb, var(--calmlens-accent) 10%, transparent);
}
[data-cl-part="review-date"] { font-size: 0.8125em; color: var(--calmlens-muted); }
[data-cl-part="review-title"] { margin: 0; font-size: 1em; font-weight: 600; }
[data-cl-part="review-body"] {
  margin: 0; font-size: 0.9375em; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere;
}
[data-cl-part="review-note"] { margin: 0; font-size: 0.875em; color: var(--calmlens-muted); }
[data-cl-part="review-attachments"] {
  display: flex; flex-wrap: wrap; gap: 8px; margin-block-start: 4px;
}
[data-cl-part="review-attachment"] {
  display: block; width: 88px; height: 88px; border-radius: var(--calmlens-control-radius);
  overflow: hidden; border: 1px solid var(--calmlens-border); background: var(--calmlens-surface);
}
[data-cl-part="review-attachment"] img,
[data-cl-part="review-attachment"] video {
  width: 100%; height: 100%; object-fit: cover; display: block;
}
[data-cl-part="review-actions"] {
  display: flex; flex-wrap: wrap; align-items: center; gap: 8px 14px; font-size: 0.8125em;
}
[data-cl-part="review-action"] {
  display: inline-flex; align-items: center; gap: 5px; padding: 3px 6px;
  border: 0; background: none; color: var(--calmlens-muted); font: inherit; cursor: pointer;
  border-radius: var(--calmlens-control-radius);
}
[data-cl-part="review-action"]:hover {
  color: inherit; background: color-mix(in srgb, var(--calmlens-accent) 8%, transparent);
}
[data-cl-part="review-action"][aria-pressed="true"] {
  color: var(--calmlens-link); font-weight: 600;
}
[data-cl-part="review-action"] svg { width: 15px; height: 15px; }
[data-cl-part="review-replies"] {
  display: grid; gap: 10px; margin-block-start: 6px; padding-inline-start: 16px;
  list-style: none;
}
[data-cl-part="review-reply"] {
  display: grid; gap: 4px; padding: 10px 12px;
  border-radius: var(--calmlens-control-radius);
  border: 1px solid var(--calmlens-border);
  background: color-mix(in srgb, var(--calmlens-surface) 92%, var(--calmlens-border) 8%);
}
[data-cl-part="reviews-notice"] {
  margin: 0; padding: 12px 14px; font-size: 0.875em;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-control-radius);
  color: var(--calmlens-muted);
}
[data-cl-part="reviews-error"] {
  margin: 0; font-size: 0.875em; color: var(--calmlens-danger);
}
[data-cl-part="reviews-status"] {
  margin: 0; font-size: 0.875em; color: var(--calmlens-success);
}
[data-cl-part="reviews-branding"] {
  display: flex; justify-content: flex-end; font-size: 0.75em;
}
[data-cl-part="reviews-branding"] a {
  display: inline-flex; align-items: center; gap: 5px;
  color: var(--calmlens-reviews-branding-color); text-decoration: none;
}
[data-cl-part="reviews-branding"] a:hover { text-decoration: underline; }
[data-cl-part="reviews-auth-form"] {
  display: grid; gap: 10px; max-width: 340px; padding: 14px;
  border: 1px solid var(--calmlens-border); border-radius: var(--calmlens-radius);
  background: var(--calmlens-surface);
}
[data-cl-part="reviews-auth-row"] { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
[data-calmlens-review-summary] {
  display: inline-flex; align-items: center; gap: 6px; font-variant-numeric: tabular-nums;
}
`;

export const REVIEWS_STYLES = /* @__PURE__ */ [WIDGET_STYLES, COMPOSER_RULES, REVIEW_RULES].join(
  "",
);
