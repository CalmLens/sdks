package com.calmlens.models;

import java.util.Objects;

/**
 * Replaces pixels matching one colour with another.
 *
 * @param from source colour to replace
 * @param to replacement colour
 * @param tolerance colour match tolerance percentage, 0 to 100: 20 if unset
 */
public record ReplaceColor(String from, String to, Double tolerance) {
  /** Validates required colours. */
  public ReplaceColor {
    Objects.requireNonNull(from, "from");
    Objects.requireNonNull(to, "to");
  }

  /** @param from source colour @param to replacement colour */
  public ReplaceColor(String from, String to) { this(from, to, null); }

  /** @param value match tolerance percentage, 0 to 100 @return a copy with this tolerance */
  public ReplaceColor tolerance(Double value) { return new ReplaceColor(from, to, value); }
}
