package com.calmlens.models;

import com.calmlens.internal.Required;
import com.google.gson.annotations.SerializedName;

/**
 * Counts of visible top-level rated posts for each star value from 1 to 5.
 */
public final class RatingCounts extends CalmLensObject {
  @SerializedName("1") @Required private Integer one;
  @SerializedName("2") @Required private Integer two;
  @SerializedName("3") @Required private Integer three;
  @SerializedName("4") @Required private Integer four;
  @SerializedName("5") @Required private Integer five;

  private RatingCounts() {}

  /** @return count of 1-star ratings */
  public int getOne() { return required(one, "1"); }

  /** @return count of 2-star ratings */
  public int getTwo() { return required(two, "2"); }

  /** @return count of 3-star ratings */
  public int getThree() { return required(three, "3"); }

  /** @return count of 4-star ratings */
  public int getFour() { return required(four, "4"); }

  /** @return count of 5-star ratings */
  public int getFive() { return required(five, "5"); }
}
