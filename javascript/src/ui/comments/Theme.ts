// The site's saved theme arrives with each thread. Its colours are worked out for contrast
// (`ThemeColors.ts`) and set on the widget as `--calmlens-site-*` custom properties, which the
// stylesheet's zero-specificity `--calmlens-*` defaults read, so a page's own `--calmlens-*`
// values still win. An `auto` theme follows the reader's light or dark setting as it changes.
// A theme with a font loads that font's Google Fonts stylesheet; one without loads nothing and
// keeps the page's font.

import type { WidgetCommentPage } from "./Api";
import {
  COMMENT_THEME_PROPERTY_NAMES,
  type CommentColorScheme,
  commentThemeProperties,
} from "./ThemeColors";

export type CommentTheme = WidgetCommentPage["thread"]["settings"]["theme"];
export type CommentFont = WidgetCommentPage["thread"]["settings"]["font"];

/**
 * Adds a font's stylesheet to the page once. It goes in the document's head, not the widget:
 * fonts a shadow root's styles declare don't load.
 */
const loadCommentFont = (font: NonNullable<CommentFont>) => {
  const head = globalThis.document?.head;
  if (!head) return;
  for (const link of head.querySelectorAll<HTMLLinkElement>("link[data-calmlens-font]"))
    if (link.getAttribute("href") === font.stylesheet) return;
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = font.stylesheet;
  link.dataset.calmlensFont = font.family;
  head.append(link);
};

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** The scheme `theme` is drawn in for this reader. */
export const commentColorScheme = (
  theme: Pick<CommentTheme, "colorScheme">,
): CommentColorScheme => {
  if (theme.colorScheme !== "auto") return theme.colorScheme;
  return globalThis.matchMedia?.(DARK_QUERY).matches ? "dark" : "light";
};

/** Stops following the reader's scheme, per element. */
const stopFollowing = new WeakMap<HTMLElement, () => void>();

const setProperties = (element: HTMLElement, theme: CommentTheme, font: CommentFont) => {
  const scheme = commentColorScheme(theme);
  for (const name of COMMENT_THEME_PROPERTY_NAMES) element.style.removeProperty(name);
  for (const [name, value] of Object.entries(commentThemeProperties(theme, scheme, font))) {
    element.style.setProperty(name, value);
  }
  element.dataset.colorScheme = scheme;
};

/**
 * Applies a theme and its font to the widget's element, replacing the ones before; `undefined`
 * clears them.
 */
export const applyCommentTheme = (
  element: HTMLElement,
  theme: CommentTheme | undefined,
  font: CommentFont = null,
) => {
  stopFollowing.get(element)?.();
  stopFollowing.delete(element);
  if (!theme) {
    for (const name of COMMENT_THEME_PROPERTY_NAMES) element.style.removeProperty(name);
    delete element.dataset.colorScheme;
    return;
  }
  if (font) loadCommentFont(font);
  setProperties(element, theme, font);
  const query = theme.colorScheme === "auto" ? globalThis.matchMedia?.(DARK_QUERY) : undefined;
  if (!query) return;
  const follow = () => setProperties(element, theme, font);
  query.addEventListener("change", follow);
  stopFollowing.set(element, () => query.removeEventListener("change", follow));
};
