package com.calmlens.models;

/**
 * Who made an asset's moderation decision in force ({@code moderation.decidedBy}). A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum ModerationDecider implements ApiEnum {
  /** Automated moderation, as {@link AssetModeration#getAutomated()} records. */
  AUTOMATED("automated"),
  /** A reviewer, as {@link AssetModeration#getReview()} records. */
  REVIEWER("reviewer"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  ModerationDecider(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "reviewer"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static ModerationDecider fromValue(String value) { return ApiEnum.fromValue(ModerationDecider.class, value); }
}
