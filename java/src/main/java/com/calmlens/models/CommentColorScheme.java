package com.calmlens.models;

/**
 * The comments widget's colour scheme. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum CommentColorScheme implements ApiEnum {
  /** Follows the reader's system setting. */
  AUTO("auto"),
  /** Light. */
  LIGHT("light"),
  /** Dark. */
  DARK("dark"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  CommentColorScheme(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "auto"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static CommentColorScheme fromValue(String value) { return ApiEnum.fromValue(CommentColorScheme.class, value); }
}
