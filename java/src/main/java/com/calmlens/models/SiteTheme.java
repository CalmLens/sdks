package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Optional;

/**
 * How a project's comments and uploaders look. Each value left empty keeps the default; the widgets work
 * out text and border colours from these so they always read clearly.
 */
public final class SiteTheme extends CalmLensObject {
  @Required private SiteColorScheme colorScheme;
  private String primary;
  private String background;
  private String surface;
  private Integer radius;
  private String fontFamily;

  private SiteTheme() {}

  /** @return light, dark, or {@code auto} to follow the visitor's system setting */
  public SiteColorScheme getColorScheme() { return required(colorScheme, "colorScheme"); }

  /** @return the colour of buttons, links and highlights, such as {@code #5b4cf5}; empty for the default */
  public Optional<String> getPrimary() { return Optional.ofNullable(primary); }

  /** @return the colour behind the comments and the uploader; empty for the default */
  public Optional<String> getBackground() { return Optional.ofNullable(background); }

  /** @return the colour behind each comment, the comment box and the uploader's files; empty for the default */
  public Optional<String> getSurface() { return Optional.ofNullable(surface); }

  /** @return the corner radius, in pixels; empty for the default */
  public Optional<Integer> getRadius() { return Optional.ofNullable(radius); }

  /** @return a Google Fonts family name, such as {@code Lora}, which visitors' browsers load from Google Fonts; empty for the page's font */
  public Optional<String> getFontFamily() { return Optional.ofNullable(fontFamily); }
}
