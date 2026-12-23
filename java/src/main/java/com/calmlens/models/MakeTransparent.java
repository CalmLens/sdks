package com.calmlens.models;

/**
 * Makes pixels matching a colour transparent.
 *
 * @param color colour to make transparent; top-left pixel colour if unset
 * @param tolerance colour match tolerance percentage, 0 to 100: 10 if unset
 */
public record MakeTransparent(String color, Double tolerance) {
  /** No transparency settings. */
  public MakeTransparent() { this(null, null); }

  /** @param value target colour @return a copy with this colour */
  public MakeTransparent color(String value) { return new MakeTransparent(value, tolerance); }
  /** @param value match tolerance percentage, 0 to 100 @return a copy with this tolerance */
  public MakeTransparent tolerance(Double value) { return new MakeTransparent(color, value); }
}
