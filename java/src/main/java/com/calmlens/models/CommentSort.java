package com.calmlens.models;

/**
 * The order a project's threads open in. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum CommentSort implements ApiEnum {
  /** Newest first. */
  NEWEST("newest"),
  /** Oldest first. */
  OLDEST("oldest"),
  /** Most liked first. */
  TOP("top"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  CommentSort(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "newest"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static CommentSort fromValue(String value) { return ApiEnum.fromValue(CommentSort.class, value); }
}
