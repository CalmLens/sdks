package com.calmlens.models;

import java.util.Optional;

/** A theme's colours for one colour scheme. Each value left empty keeps the default. */
public final class SiteThemePalette extends CalmLensObject {
  private String primary;
  private String surface;

  private SiteThemePalette() {}

  /** @return the colour of buttons, links and highlights, such as {@code #5b4cf5}; empty for the default */
  public Optional<String> getPrimary() { return Optional.ofNullable(primary); }

  /** @return the colour behind each comment, the comment box, the uploader's files and menus; empty for the default */
  public Optional<String> getSurface() { return Optional.ofNullable(surface); }
}
