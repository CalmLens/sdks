package com.calmlens.models;

/**
 * Who took a removed post down. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum DiscussionPostRemovedBy implements ApiEnum {
  MODERATION("moderation"),
  MODERATOR("moderator"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  DiscussionPostRemovedBy(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "moderation"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static DiscussionPostRemovedBy fromValue(String value) { return ApiEnum.fromValue(DiscussionPostRemovedBy.class, value); }
}
