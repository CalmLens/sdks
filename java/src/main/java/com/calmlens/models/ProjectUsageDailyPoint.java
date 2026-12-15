package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * Usage recorded on a single UTC day ({@code YYYY-MM-DD}).
 */
public final class ProjectUsageDailyPoint extends CalmLensObject {
  @Required private String date;
  @Required private Double quantity;

  private ProjectUsageDailyPoint() {}

  /** @return UTC day in {@code YYYY-MM-DD} format */
  public String getDate() { return required(date, "date"); }

  /** @return usage recorded on this UTC day */
  public double getQuantity() { return required(quantity, "quantity"); }
}
