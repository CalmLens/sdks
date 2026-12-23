package com.calmlens.models;

/**
 * Draws an outline around opaque areas of the image.
 *
 * @param width outline width in pixels, 1 to 100, before {@code dpr}: 5 if unset
 * @param color outline colour: {@code #000000} if unset
 */
public record Outline(Double width, String color) {
  /** No outline settings. */
  public Outline() { this(null, null); }

  /** @param value outline width in pixels @return a copy with this width */
  public Outline width(Double value) { return new Outline(value, color); }
  /** @param value outline colour @return a copy with this colour */
  public Outline color(String value) { return new Outline(width, value); }
}
