package com.calmlens.app;

import com.google.gson.JsonObject;

/**
 * The theme of an uploader's or comment thread's project, for views that look like the project. Each
 * colour is {@code #rrggbb} or null for the default.
 *
 * @param colorScheme {@code auto}, {@code light} or {@code dark}
 * @param primary buttons, links and highlights
 * @param background behind the view
 * @param surface behind each comment, the comment box and the uploader's files
 * @param radius corner radius in points, or null
 * @param fontFamily the project's Google Fonts family, or null for the app's font
 */
public record UploaderTheme(String colorScheme, String primary, String background, String surface, Integer radius, String fontFamily) {
  /** The default theme: the system's colour scheme and the app's colours. */
  public static final UploaderTheme DEFAULT = new UploaderTheme("auto", null, null, null, null, null);

  static UploaderTheme from(JsonObject theme) {
    if (theme == null) return DEFAULT;
    Long radius = JsonValues.optionalNumber(theme, "radius");
    String scheme = JsonValues.string(theme, "colorScheme");
    return new UploaderTheme(scheme == null ? "auto" : scheme, JsonValues.string(theme, "primary"), JsonValues.string(theme, "background"),
        JsonValues.string(theme, "surface"), radius == null ? null : radius.intValue(), JsonValues.string(theme, "fontFamily"));
  }
}
