package com.calmlens.models;

/**
 * Time period kind for project usage summaries. A value this SDK version doesn't know decodes as
 * {@link #UNKNOWN}; the model's {@link CalmLensObject#getRawJsonObject()} still has it.
 */
public enum ProjectUsagePeriodKind implements ApiEnum {
  /** Current billing period (month). */
  MONTH("month"),
  /** Past year. */
  YEAR("year"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  ProjectUsagePeriodKind(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "month"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static ProjectUsagePeriodKind fromValue(String value) { return ApiEnum.fromValue(ProjectUsagePeriodKind.class, value); }
}
