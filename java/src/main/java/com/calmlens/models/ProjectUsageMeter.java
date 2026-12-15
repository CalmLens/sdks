package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;

/**
 * Total and daily counts for one usage meter.
 */
public final class ProjectUsageMeter extends CalmLensObject {
  @Required private UsageMeter meter;
  @Required private Double quantity;
  @Required private List<ProjectUsageDailyPoint> daily;

  private ProjectUsageMeter() {}

  /** @return the usage meter */
  public UsageMeter getMeter() { return required(meter, "meter"); }

  /** @return total usage for this meter over the period */
  public double getQuantity() { return required(quantity, "quantity"); }

  /** @return daily usage counts within the period */
  public List<ProjectUsageDailyPoint> getDaily() { return required(daily, "daily"); }
}
