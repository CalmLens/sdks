// The site's saved theme arrives with each thread. Its colours are worked out for contrast
// (`ThemeColors.ts`) and set on the widget as `--calmlens-site-*` custom properties, which the
// stylesheet's zero-specificity `--calmlens-*` defaults read, so a page's own `--calmlens-*`
// values still win. An `auto` theme follows the reader's light or dark setting as it changes.

import type { WidgetCommentPage } from "./Api";
import {
  COMMENT_THEME_PROPERTY_NAMES,
  type CommentColorScheme,
  commentThemeProperties,
} from "./ThemeColors";

export type CommentTheme = WidgetCommentPage["thread"]["settings"]["theme"];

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

const setProperties = (element: HTMLElement, theme: CommentTheme) => {
  const scheme = commentColorScheme(theme);
  for (const name of COMMENT_THEME_PROPERTY_NAMES) element.style.removeProperty(name);
  for (const [name, value] of Object.entries(commentThemeProperties(theme, scheme))) {
    element.style.setProperty(name, value);
  }
  element.dataset.colorScheme = scheme;
};

/** Applies a theme to the widget's element, replacing the one before; `undefined` clears it. */
export const applyCommentTheme = (element: HTMLElement, theme: CommentTheme | undefined) => {
  stopFollowing.get(element)?.();
  stopFollowing.delete(element);
  if (!theme) {
    for (const name of COMMENT_THEME_PROPERTY_NAMES) element.style.removeProperty(name);
    delete element.dataset.colorScheme;
    return;
  }
  setProperties(element, theme);
  const query = theme.colorScheme === "auto" ? globalThis.matchMedia?.(DARK_QUERY) : undefined;
  if (!query) return;
  const follow = () => setProperties(element, theme);
  query.addEventListener("change", follow);
  stopFollowing.set(element, () => query.removeEventListener("change", follow));
};
