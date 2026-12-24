package com.calmlens.models;

/**
 * Whether an image meets its upload's face rule. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum FaceRequirementOutcome implements ApiEnum {
  MET("met"),
  NOT_MET("not-met"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  FaceRequirementOutcome(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "met"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static FaceRequirementOutcome fromValue(String value) { return ApiEnum.fromValue(FaceRequirementOutcome.class, value); }
}
