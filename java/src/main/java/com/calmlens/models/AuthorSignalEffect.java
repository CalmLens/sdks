package com.calmlens.models;

/**
 * What a bot or spam signal does to the author. A value this SDK version doesn't know decodes as
 * {@link #UNKNOWN}; the model's {@link CalmLensObject#getRawJsonObject()} still has it.
 */
public enum AuthorSignalEffect implements ApiEnum {
  /** Give the author a strike, which the author rule counts. */
  STRIKE("strike"),
  /** Watch the author for the signal's {@code durationDays}. */
  WATCH("watch"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  AuthorSignalEffect(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "watch"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static AuthorSignalEffect fromValue(String value) { return ApiEnum.fromValue(AuthorSignalEffect.class, value); }
}
