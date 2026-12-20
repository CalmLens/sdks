package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * Aggregate rating summary for visible top-level rated posts on a thread.
 */
public final class RatingSummary extends CalmLensObject {
  @Required private Integer count;
  @Required private Double average;
  @Required private RatingCounts counts;

  private RatingSummary() {}

  /** @return total number of visible top-level rated posts */
  public int getCount() { return required(count, "count"); }

  /** @return average star rating rounded to 1 decimal place (0 when unrated) */
  public double getAverage() { return required(average, "average"); }

  /** @return rating counts across 1 to 5 stars */
  public RatingCounts getCounts() { return required(counts, "counts"); }
}
