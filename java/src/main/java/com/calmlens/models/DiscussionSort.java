package com.calmlens.models;

/**
 * Default sort order for discussion threads. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum DiscussionSort implements ApiEnum {
  NEWEST("newest"),
  OLDEST("oldest"),
  TOP("top"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  DiscussionSort(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "newest"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static DiscussionSort fromValue(String value) { return ApiEnum.fromValue(DiscussionSort.class, value); }
}
