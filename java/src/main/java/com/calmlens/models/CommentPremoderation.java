package com.calmlens.models;

/**
 * Which comments wait for a moderator before they appear. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum CommentPremoderation implements ApiEnum {
  /** None: comments appear at once, unless moderation holds them. */
  OFF("off"),
  /** New commenters' comments wait for a moderator. */
  NEW_COMMENTERS("new-commenters"),
  /** Every comment waits for a moderator. */
  ALL("all"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  CommentPremoderation(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "off"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static CommentPremoderation fromValue(String value) { return ApiEnum.fromValue(CommentPremoderation.class, value); }
}
