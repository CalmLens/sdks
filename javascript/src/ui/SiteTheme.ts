// A site's saved theme, shared by the comments widget (it arrives with each thread) and the
// uploader (`GET /v1/uploaders/:id/theme`). Its colours are worked out for contrast
// (`ThemeColors.ts`) and set on the component as `--calmlens-site-*` custom properties, which the
// stylesheets' zero-specificity `--calmlens-*` defaults read, so a page's own `--calmlens-*`
// values still win. An `auto` theme follows the visitor's light or dark setting as it changes. A
// theme with a font loads that font's Google Fonts stylesheet; one without loads nothing and keeps
// the page's font.

import type { SiteTheme, SiteThemeFont } from "../contract/SiteTheme";
import {
  type ColorScheme,
  relativeLuminance,
  THEME_PROPERTY_NAMES,
  themeProperties,
} from "./ThemeColors";

export type { SiteTheme, SiteThemeFont };

/**
 * Adds a font's stylesheet to the page once. It goes in the document's head, not the component:
 * fonts a shadow root's styles declare don't load.
 */
const loadFont = (font: NonNullable<SiteThemeFont>) => {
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

/** Luminance above which black text reads better than white: a light background. */
const LIGHT_BACKGROUND_LUMINANCE = 0.179;

/**
 * The scheme an `auto` theme's own background fixes, or undefined when it leaves the background
 * to the scheme: a custom light background stays light under a dark system setting.
 */
const backgroundScheme = (theme: Pick<SiteTheme, "background">): ColorScheme | undefined => {
  const luminance = theme.background ? relativeLuminance(theme.background) : null;
  if (luminance === null) return undefined;
  return luminance > LIGHT_BACKGROUND_LUMINANCE ? "light" : "dark";
};

/**
 * The scheme `theme` is drawn in for this visitor: its own, or for `auto` the one its background
 * sets, else the visitor's light or dark setting.
 */
export const siteColorScheme = (
  theme: Pick<SiteTheme, "colorScheme" | "background">,
): ColorScheme => {
  if (theme.colorScheme !== "auto") return theme.colorScheme;
  return (
    backgroundScheme(theme) ?? (globalThis.matchMedia?.(DARK_QUERY).matches ? "dark" : "light")
  );
};

/** Stops following the visitor's scheme, per element. */
const stopFollowing = new WeakMap<HTMLElement, () => void>();

const setProperties = (element: HTMLElement, theme: SiteTheme, font: SiteThemeFont) => {
  const scheme = siteColorScheme(theme);
  for (const name of THEME_PROPERTY_NAMES) element.style.removeProperty(name);
  for (const [name, value] of Object.entries(themeProperties(theme, scheme, font))) {
    element.style.setProperty(name, value);
  }
  element.dataset.colorScheme = scheme;
};

/**
 * Applies a site theme and its font to a component's element, replacing the ones before;
 * `undefined` clears them.
 */
export const applySiteTheme = (
  element: HTMLElement,
  theme: SiteTheme | undefined,
  font: SiteThemeFont = null,
) => {
  stopFollowing.get(element)?.();
  stopFollowing.delete(element);
  if (!theme) {
    for (const name of THEME_PROPERTY_NAMES) element.style.removeProperty(name);
    delete element.dataset.colorScheme;
    return;
  }
  if (font) loadFont(font);
  setProperties(element, theme, font);
  // Only an `auto` theme whose background the scheme picks follows the visitor's setting.
  const query =
    theme.colorScheme === "auto" && !backgroundScheme(theme)
      ? globalThis.matchMedia?.(DARK_QUERY)
      : undefined;
  if (!query) return;
  const follow = () => setProperties(element, theme, font);
  query.addEventListener("change", follow);
  stopFollowing.set(element, () => query.removeEventListener("change", follow));
};
