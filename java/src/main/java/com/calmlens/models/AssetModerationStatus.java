package com.calmlens.models;

/**
 * Moderation status filter for {@code assets().search}. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; it can't be sent.
 */
public enum AssetModerationStatus implements ApiEnum {
  /** Still awaiting a moderation decision. */
  PENDING("pending"),
  /** Deliver to anyone with access. */
  ALLOWED("allowed"),
  /** Deliver to anyone with access, but mark it so your app reduces its reach. */
  LIMITED("limited"),
  /** Deliver only through signed URLs or API keys. */
  AGE_RESTRICTED("age-restricted"),
  /** Don't deliver; keep the content. */
  BLOCKED("blocked"),
  /** Don't deliver, and delete the stored content. */
  PURGED("purged"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  AssetModerationStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "allowed"} or {@code "pending"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static AssetModerationStatus fromValue(String value) { return ApiEnum.fromValue(AssetModerationStatus.class, value); }
}
