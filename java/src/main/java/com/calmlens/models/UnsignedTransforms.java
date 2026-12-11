package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;

/**
 * The transform options a delivery URL may carry without a signature: these widths and heights,
 * any {@code dpr} of 1, 2 or 3, and options with a fixed list of values, such as {@code format},
 * {@code fit} and a named {@code quality}. Other options need a URL signed with one of the
 * project's API keys.
 */
public final class UnsignedTransforms extends CalmLensObject {
  @Required private List<Integer> widths;
  @Required private List<Integer> heights;

  private UnsignedTransforms() {}

  /** @return the widths in pixels, before {@code dpr}, an unsigned URL may ask for */
  public List<Integer> getWidths() { return required(widths, "widths"); }

  /** @return the heights in pixels, before {@code dpr}, an unsigned URL may ask for */
  public List<Integer> getHeights() { return required(heights, "heights"); }
}
