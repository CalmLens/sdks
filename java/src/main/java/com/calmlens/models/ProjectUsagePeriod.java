package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * The period covered by a {@link ProjectUsage} summary.
 */
public final class ProjectUsagePeriod extends CalmLensObject {
  @Required private ProjectUsagePeriodKind kind;
  @Required private Double start;
  @Required private Double end;

  private ProjectUsagePeriod() {}

  /** @return period kind: {@code month} or {@code year} */
  public ProjectUsagePeriodKind getKind() { return required(kind, "kind"); }

  /** @return start of the period, in milliseconds since the Unix epoch */
  public double getStart() { return required(start, "start"); }

  /** @return end of the period, in milliseconds since the Unix epoch */
  public double getEnd() { return required(end, "end"); }
}
