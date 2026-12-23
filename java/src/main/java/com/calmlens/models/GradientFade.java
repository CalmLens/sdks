package com.calmlens.models;

/**
 * Fades one edge of the image smoothly to transparent.
 *
 * @param strength fade span percentage, 0 to 100: 50 if unset
 * @param direction edge to fade: {@code bottom} if unset
 */
public record GradientFade(Double strength, String direction) {
  /** No gradient fade settings. */
  public GradientFade() { this(null, null); }

  /** @param value fade span percentage, 0 to 100 @return a copy with this strength */
  public GradientFade strength(Double value) { return new GradientFade(value, direction); }
  /** @param value edge to fade ({@code top}, {@code bottom}, {@code left}, or {@code right}) @return a copy with this direction */
  public GradientFade direction(String value) { return new GradientFade(strength, value); }
}
