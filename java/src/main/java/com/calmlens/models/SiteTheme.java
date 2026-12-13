package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Optional;

/**
 * How a project's comments and uploaders look, with a palette for each colour scheme. Each value left
 * empty keeps the default; the widgets work out text and border colours from these so they always read
 * clearly.
 */
public final class SiteTheme extends CalmLensObject {
  @Required private SiteColorScheme colorScheme;
  @Required private SiteThemePalette light;
  @Required private SiteThemePalette dark;
  private Integer radius;
  private String fontFamily;

  private SiteTheme() {}

  /** @return which palette readers see: light, dark, or {@code auto} to follow the page and the visitor's system setting */
  public SiteColorScheme getColorScheme() { return required(colorScheme, "colorScheme"); }

  /** @return the colours in light mode */
  public SiteThemePalette getLight() { return required(light, "light"); }

  /** @return the colours in dark mode */
  public SiteThemePalette getDark() { return required(dark, "dark"); }

  /** @return the corner radius, in pixels; empty for the default */
  public Optional<Integer> getRadius() { return Optional.ofNullable(radius); }

  /** @return a Google Fonts family name, such as {@code Lora}, which visitors' browsers load from Google Fonts; empty for the page's font */
  public Optional<String> getFontFamily() { return Optional.ofNullable(fontFamily); }
}
