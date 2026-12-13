package com.calmlens.models;

/**
 * A discussion post's status. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum DiscussionPostStatus implements ApiEnum {
  PUBLISHED("published"),
  LIMITED("limited"),
  PENDING("pending"),
  REMOVED("removed"),
  DELETED("deleted"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  DiscussionPostStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "published"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static DiscussionPostStatus fromValue(String value) { return ApiEnum.fromValue(DiscussionPostStatus.class, value); }
}
