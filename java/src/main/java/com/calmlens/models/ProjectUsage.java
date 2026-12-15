package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;

/**
 * A project's usage totals and daily counts for the requested period.
 */
public final class ProjectUsage extends CalmLensObject {
  @Required private String projectId;
  @Required private ProjectUsagePeriod period;
  @Required private Double updatedAt;
  @Required private List<ProjectUsageMeter> meters;

  private ProjectUsage() {}

  /** @return the project ID */
  public String getProjectId() { return required(projectId, "projectId"); }

  /** @return the requested period and its UTC bounds */
  public ProjectUsagePeriod getPeriod() { return required(period, "period"); }

  /** @return when the totals were read, in milliseconds since the Unix epoch */
  public double getUpdatedAt() { return required(updatedAt, "updatedAt"); }

  /** @return usage totals and daily counts by meter */
  public List<ProjectUsageMeter> getMeters() { return required(meters, "meters"); }
}
