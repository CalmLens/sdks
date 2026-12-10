package com.calmlens.models;

/**
 * Whether a comment thread takes new comments. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum CommentThreadStatus implements ApiEnum {
  /** Takes new comments. */
  OPEN("open"),
  /** Closed to new comments; its comments stay. */
  CLOSED("closed"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  CommentThreadStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "open"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static CommentThreadStatus fromValue(String value) { return ApiEnum.fromValue(CommentThreadStatus.class, value); }
}
