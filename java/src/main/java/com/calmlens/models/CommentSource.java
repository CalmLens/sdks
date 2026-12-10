package com.calmlens.models;

/**
 * Where a comment came from. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum CommentSource implements ApiEnum {
  /** Posted through the comments widget. */
  POSTED("posted"),
  /** Imported from another comment system. */
  IMPORTED("imported"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  CommentSource(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "posted"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static CommentSource fromValue(String value) { return ApiEnum.fromValue(CommentSource.class, value); }
}
