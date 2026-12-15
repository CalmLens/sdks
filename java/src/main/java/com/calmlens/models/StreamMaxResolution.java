package com.calmlens.models;

/**
 * Maximum resolution rung for adaptive streams. A value this SDK version doesn't know decodes as
 * {@link #UNKNOWN}; the model's {@link CalmLensObject#getRawJsonObject()} still has it.
 */
public enum StreamMaxResolution implements ApiEnum {
  /** Up to 1080p. */
  P1080("1080p"),
  /** Up to 1440p. */
  P1440("1440p"),
  /** Up to 2160p (4K). */
  P2160("2160p"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  StreamMaxResolution(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "2160p"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static StreamMaxResolution fromValue(String value) { return ApiEnum.fromValue(StreamMaxResolution.class, value); }
}
