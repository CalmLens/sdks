package com.calmlens.models;

/**
 * Whether a post was posted or imported. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum DiscussionPostSource implements ApiEnum {
  POSTED("posted"),
  IMPORTED("imported"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  DiscussionPostSource(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "posted"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static DiscussionPostSource fromValue(String value) { return ApiEnum.fromValue(DiscussionPostSource.class, value); }
}
