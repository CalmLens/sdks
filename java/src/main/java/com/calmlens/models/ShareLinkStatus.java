package com.calmlens.models;

/**
 * Whether a share link still opens. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum ShareLinkStatus implements ApiEnum {
  /** The link opens. */
  ACTIVE("active"),
  /** Its {@link ShareLink#getExpiresAt() expiry} has passed. */
  EXPIRED("expired"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  ShareLinkStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "active"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static ShareLinkStatus fromValue(String value) { return ApiEnum.fromValue(ShareLinkStatus.class, value); }
}
