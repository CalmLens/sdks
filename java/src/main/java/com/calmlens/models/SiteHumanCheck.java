package com.calmlens.models;

/**
 * How a site checks visitors are people before they post a comment or start an upload through one
 * of its uploaders. Server uploads with an API key are never checked. A value this SDK version
 * doesn't know decodes as {@link #UNKNOWN}; the model's {@link CalmLensObject#getRawJsonObject()}
 * still has it.
 */
public enum SiteHumanCheck implements ApiEnum {
  /** Visitors aren't checked. */
  OFF("off"),
  /** The check runs in the background and asks for a click only when needed. */
  INVISIBLE("invisible"),
  /** Every visitor is asked to complete the check. */
  ALWAYS("always"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  SiteHumanCheck(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "invisible"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static SiteHumanCheck fromValue(String value) { return ApiEnum.fromValue(SiteHumanCheck.class, value); }
}
