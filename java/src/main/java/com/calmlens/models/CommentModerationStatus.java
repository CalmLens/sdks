package com.calmlens.models;

/**
 * The status a moderator gives a comment with {@code comments().update}. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum CommentModerationStatus implements ApiEnum {
  /** Takes the comment down. */
  REMOVED("removed"),
  /** Restores a comment a moderator took down. */
  PUBLISHED("published"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  CommentModerationStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "removed"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static CommentModerationStatus fromValue(String value) { return ApiEnum.fromValue(CommentModerationStatus.class, value); }
}
