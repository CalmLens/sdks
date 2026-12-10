package com.calmlens.models;

/**
 * Whether readers see a commenter's profile picture. A value this SDK version doesn't know decodes
 * as {@link #UNKNOWN}; the model's {@link CalmLensObject#getRawJsonObject()} still has it.
 */
public enum CommenterAvatarStatus implements ApiEnum {
  /** Still being checked. */
  PENDING("pending"),
  /** Readers see it. */
  ALLOWED("allowed"),
  /** Readers don't see it. */
  BLOCKED("blocked"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  CommenterAvatarStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "allowed"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static CommenterAvatarStatus fromValue(String value) { return ApiEnum.fromValue(CommenterAvatarStatus.class, value); }
}
