package com.calmlens.models;

/**
 * What a bot or spam signal did to its author. A value this SDK version doesn't know decodes as
 * {@link #UNKNOWN}; the model's {@link CalmLensObject#getRawJsonObject()} still has it.
 */
public enum AuthorSignalOutcome implements ApiEnum {
  /** The signal gave the author a strike. */
  STRIKE("strike"),
  /** The signal put the author on watch. */
  WATCH("watch"),
  /** Nothing: the author was already watched, suspended or banned. */
  NONE("none"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  AuthorSignalOutcome(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "watch"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static AuthorSignalOutcome fromValue(String value) { return ApiEnum.fromValue(AuthorSignalOutcome.class, value); }
}
