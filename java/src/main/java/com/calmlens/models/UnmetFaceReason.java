package com.calmlens.models;

/**
 * Why an image doesn't meet its upload's face rule. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum UnmetFaceReason implements ApiEnum {
  TOO_FEW("too-few"),
  TOO_MANY("too-many"),
  NOT_EVALUATED("not-evaluated"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  UnmetFaceReason(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "too-few"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static UnmetFaceReason fromValue(String value) { return ApiEnum.fromValue(UnmetFaceReason.class, value); }
}
