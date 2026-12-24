package com.calmlens.models;

/**
 * What a face rule does with a photo that couldn't be checked. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum IfNotEvaluated implements ApiEnum {
  REFUSE("refuse"),
  ACCEPT("accept"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  IfNotEvaluated(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "refuse"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static IfNotEvaluated fromValue(String value) { return ApiEnum.fromValue(IfNotEvaluated.class, value); }
}
