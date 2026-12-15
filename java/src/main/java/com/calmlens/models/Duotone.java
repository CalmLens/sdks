package com.calmlens.models;

import java.util.Objects;

/**
 * Maps luminance from {@code dark} (shadows) to {@code light} (highlights).
 *
 * @param dark shadow colour
 * @param light highlight colour
 */
public record Duotone(String dark, String light) {
  /**
   * @param dark shadow colour
   * @param light highlight colour
   */
  public Duotone {
    Objects.requireNonNull(dark, "dark");
    Objects.requireNonNull(light, "light");
  }
}
