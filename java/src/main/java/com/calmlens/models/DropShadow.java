package com.calmlens.models;

/**
 * Draws a drop shadow behind the image.
 *
 * @param blur shadow blur radius in pixels, 0 to 200, before {@code dpr}
 * @param x horizontal shadow offset in pixels, before {@code dpr}
 * @param y vertical shadow offset in pixels, before {@code dpr}
 * @param color shadow colour: {@code #00000080} if unset
 */
public record DropShadow(Double blur, Integer x, Integer y, String color) {
  /** No drop shadow settings. */
  public DropShadow() { this(null, null, null, null); }

  /** @param value shadow blur radius in pixels @return a copy with this blur */
  public DropShadow blur(Double value) { return new DropShadow(value, x, y, color); }
  /** @param value horizontal offset in pixels @return a copy with this offset */
  public DropShadow x(Integer value) { return new DropShadow(blur, value, y, color); }
  /** @param value vertical offset in pixels @return a copy with this offset */
  public DropShadow y(Integer value) { return new DropShadow(blur, x, value, color); }
  /** @param value shadow colour @return a copy with this colour */
  public DropShadow color(String value) { return new DropShadow(blur, x, y, value); }
}
