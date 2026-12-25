package com.calmlens.models;

/**
 * Who can read a discussion thread and post in it. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum DiscussionThreadVisibility implements ApiEnum {
  /** Everyone. */
  PUBLIC("public"),
  /** Only the thread's members; to everyone else it doesn't exist. */
  PRIVATE("private"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  DiscussionThreadVisibility(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "public"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static DiscussionThreadVisibility fromValue(String value) { return ApiEnum.fromValue(DiscussionThreadVisibility.class, value); }
}
