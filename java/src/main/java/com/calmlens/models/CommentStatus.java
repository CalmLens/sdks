package com.calmlens.models;

/**
 * A comment's status. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum CommentStatus implements ApiEnum {
  /** Shown. */
  PUBLISHED("published"),
  /** Shown, with reduced reach. */
  LIMITED("limited"),
  /** Waiting for moderation or a moderator. */
  PENDING("pending"),
  /** Taken down by moderation or a moderator. */
  REMOVED("removed"),
  /** Deleted by its author, or its commenter was erased: a placeholder without text. */
  DELETED("deleted"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  CommentStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "published"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static CommentStatus fromValue(String value) { return ApiEnum.fromValue(CommentStatus.class, value); }
}
