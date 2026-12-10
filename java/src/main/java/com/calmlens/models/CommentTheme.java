package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Optional;

/**
 * How the comments widget looks. Each value left empty keeps the widget's default.
 */
public final class CommentTheme extends CalmLensObject {
  @Required private CommentColorScheme colorScheme;
  private String primary;
  private String background;
  private String surface;
  private String text;
  private String border;
  private Integer radius;
  private String fontFamily;

  private CommentTheme() {}

  /** @return light, dark, or {@code auto} to follow the reader's system setting */
  public CommentColorScheme getColorScheme() { return required(colorScheme, "colorScheme"); }

  /** @return the colour of buttons, links and highlights, such as {@code #5b4cf5}; empty for the default */
  public Optional<String> getPrimary() { return Optional.ofNullable(primary); }

  /** @return the colour behind the comments; empty for the default */
  public Optional<String> getBackground() { return Optional.ofNullable(background); }

  /** @return the colour behind each comment and the comment box; empty for the default */
  public Optional<String> getSurface() { return Optional.ofNullable(surface); }

  /** @return the text colour; empty for the default */
  public Optional<String> getText() { return Optional.ofNullable(text); }

  /** @return the colour of lines and outlines; empty for the default */
  public Optional<String> getBorder() { return Optional.ofNullable(border); }

  /** @return the corner radius, in pixels; empty for the default */
  public Optional<Integer> getRadius() { return Optional.ofNullable(radius); }

  /** @return a CSS font list, such as {@code Georgia, serif}; empty for the page's font */
  public Optional<String> getFontFamily() { return Optional.ofNullable(fontFamily); }
}
