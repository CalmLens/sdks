package com.calmlens.models;

/**
 * A project theme's colour scheme. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum SiteColorScheme implements ApiEnum {
  /** Follows the visitor's system setting. */
  AUTO("auto"),
  /** Light. */
  LIGHT("light"),
  /** Dark. */
  DARK("dark"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  SiteColorScheme(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "auto"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static SiteColorScheme fromValue(String value) { return ApiEnum.fromValue(SiteColorScheme.class, value); }
}
