package com.calmlens.models;

/**
 * An imported comment's status in the system it came from. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum CommentImportStatus implements ApiEnum {
  /** Shown. */
  PUBLISHED("published"),
  /** Taken down by a moderator. */
  REMOVED("removed"),
  /** Deleted: kept as a placeholder without text. */
  DELETED("deleted"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  CommentImportStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "published"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static CommentImportStatus fromValue(String value) { return ApiEnum.fromValue(CommentImportStatus.class, value); }
}
