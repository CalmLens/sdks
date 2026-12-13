package com.calmlens.app;

import com.google.gson.JsonObject;

/**
 * The theme of an uploader's or comment thread's project, for views that look like the project. Each
 * colour is {@code #rrggbb} or null for the default.
 *
 * @param colorScheme which palette readers see: {@code light}, {@code dark}, or {@code auto} to follow the system setting
 * @param light the colours in light mode
 * @param dark the colours in dark mode
 * @param radius corner radius in points, or null
 * @param fontFamily the project's Google Fonts family, or null for the app's font
 */
public record UploaderTheme(String colorScheme, Palette light, Palette dark, Integer radius, String fontFamily) {
  /** The default theme: the system's colour scheme and the app's colours. */
  public static final UploaderTheme DEFAULT = new UploaderTheme("auto", Palette.DEFAULT, Palette.DEFAULT, null, null);

  /**
   * A theme's colours for one colour scheme.
   *
   * @param primary buttons, links and highlights
   * @param surface behind each comment, the comment box, the uploader's files and menus
   */
  public record Palette(String primary, String surface) {
    /** The app's colours. */
    public static final Palette DEFAULT = new Palette(null, null);

    static Palette from(JsonObject palette) {
      return palette == null ? DEFAULT : new Palette(JsonValues.string(palette, "primary"), JsonValues.string(palette, "surface"));
    }
  }

  /**
   * @param dark whether the view is drawn in dark mode
   * @return the palette for that scheme
   */
  public Palette palette(boolean dark) { return dark ? this.dark : light; }

  static UploaderTheme from(JsonObject theme) {
    if (theme == null) return DEFAULT;
    Long radius = JsonValues.optionalNumber(theme, "radius");
    String scheme = JsonValues.string(theme, "colorScheme");
    return new UploaderTheme(scheme == null ? "auto" : scheme, Palette.from(JsonValues.object(theme, "light")), Palette.from(JsonValues.object(theme, "dark")),
        radius == null ? null : radius.intValue(), JsonValues.string(theme, "fontFamily"));
  }
}
