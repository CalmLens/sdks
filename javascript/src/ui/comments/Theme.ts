// The site's saved theme arrives with each thread. It is set on the widget as `--calmlens-site-*`
// custom properties, which the stylesheet's zero-specificity `--calmlens-*` defaults read, so a
// page's own `--calmlens-*` values still win.

import type { WidgetCommentPage } from "./Api";

export type CommentTheme = WidgetCommentPage["thread"]["settings"]["theme"];

/** Black or white, whichever reads better on `hex` (WCAG relative luminance). */
export const textOnColor = (hex: string): string => {
  const channels = [1, 3, 5].map((start) => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
  // Contrast with white is (1.05)/(L+0.05); with black (L+0.05)/0.05. Pick the larger.
  return 1.05 / (luminance + 0.05) >= (luminance + 0.05) / 0.05 ? "#fff" : "#000";
};

/** The custom properties a theme sets on the widget; values left `null` set none. */
export const commentThemeProperties = (theme: CommentTheme): Record<string, string> => {
  const properties: Record<string, string> = {};
  if (theme.primary) {
    properties["--calmlens-site-primary"] = theme.primary;
    properties["--calmlens-site-primary-text"] = textOnColor(theme.primary);
  }
  if (theme.background) properties["--calmlens-site-background"] = theme.background;
  if (theme.surface) properties["--calmlens-site-surface"] = theme.surface;
  if (theme.text) properties["--calmlens-site-text"] = theme.text;
  if (theme.border) properties["--calmlens-site-border"] = theme.border;
  if (theme.radius !== null) properties["--calmlens-site-radius"] = `${theme.radius}px`;
  if (theme.fontFamily) properties["--calmlens-site-font"] = theme.fontFamily;
  return properties;
};

const THEME_PROPERTIES = [
  "--calmlens-site-primary",
  "--calmlens-site-primary-text",
  "--calmlens-site-background",
  "--calmlens-site-surface",
  "--calmlens-site-text",
  "--calmlens-site-border",
  "--calmlens-site-radius",
  "--calmlens-site-font",
];

/** Applies a theme to the widget's element, replacing the one before. */
export const applyCommentTheme = (element: HTMLElement, theme: CommentTheme | undefined) => {
  for (const name of THEME_PROPERTIES) element.style.removeProperty(name);
  if (!theme) {
    delete element.dataset.colorScheme;
    return;
  }
  for (const [name, value] of Object.entries(commentThemeProperties(theme))) {
    element.style.setProperty(name, value);
  }
  element.dataset.colorScheme = theme.colorScheme;
};
