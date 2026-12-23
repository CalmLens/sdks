package com.calmlens.models;

import java.util.Objects;

/**
 * Blends the image towards a colour.
 *
 * @param color target colour
 * @param strength blend strength percentage, 0 to 100: 50 if unset
 */
public record Colorize(String color, Double strength) {
  /** Validates required colour. */
  public Colorize {
    Objects.requireNonNull(color, "color");
  }

  /** @param color target colour */
  public Colorize(String color) { this(color, null); }

  /** @param value blend strength percentage, 0 to 100 @return a copy with this strength */
  public Colorize strength(Double value) { return new Colorize(color, value); }
}
