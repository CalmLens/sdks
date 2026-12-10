// The uploader's look in every web binding: the site theme given as `theme`, or else the uploader's
// own (`GET /v1/uploaders/:id/theme`), applied through the shared site theme module, so a page
// that themes the comments widget themes the uploader the same way. Its human check is drawn in
// the colour scheme the theme applied.

import { applySiteTheme, type SiteTheme, type SiteThemeFont } from "./SiteTheme";
import type { UploaderTheme } from "./UploadController";

export interface UploaderThemeOptions {
  /**
   * The site's theme. Leave it out for the uploader's own, which it reads once mounted, or pass
   * `null` for none, keeping only your page's `--calmlens-*` styles.
   */
  theme?: SiteTheme | null;
  /** The theme's font (`null` for the page's own), in place of the one read with the theme. */
  font?: SiteThemeFont;
}

/**
 * Applies the uploader's theme to `element`: `theme` with `font` when given, or the theme `load`
 * reads, unless the component has moved on by then. Returns the cleanup, which removes it.
 */
export const syncUploaderTheme = (
  element: HTMLElement,
  { theme, font }: UploaderThemeOptions,
  load: () => Promise<UploaderTheme | undefined>,
): (() => void) => {
  let current = true;
  if (theme) applySiteTheme(element, theme, font ?? null);
  else if (theme === null) applySiteTheme(element, undefined);
  else {
    load().then(
      (loaded) => {
        if (current && loaded) {
          applySiteTheme(element, loaded.theme, font === undefined ? loaded.font : font);
        }
      },
      // Without its theme the uploader keeps its own look; its uploads report their own errors.
      () => {},
    );
  }
  return () => {
    current = false;
    applySiteTheme(element, undefined);
  };
};

/** A stable key for the theme options, so a component applies them again only when they change. */
export const uploaderThemeKey = ({ theme, font }: UploaderThemeOptions): string =>
  JSON.stringify([theme === undefined ? "own" : theme, font === undefined ? "own" : font]);

/**
 * The colour scheme an uploader's theme applied to `element`, for its human check: `undefined`
 * without a theme, which leaves the visitor's own.
 */
export const uploaderColorScheme =
  (element: () => HTMLElement | null | undefined) => (): "light" | "dark" | undefined => {
    const scheme = element()?.dataset.colorScheme;
    return scheme === "dark" || scheme === "light" ? scheme : undefined;
  };
