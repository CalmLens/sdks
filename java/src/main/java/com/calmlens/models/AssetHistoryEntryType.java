package com.calmlens.models;

/**
 * What an entry of an asset's history ({@code classification.moderation.history}) records. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum AssetHistoryEntryType implements ApiEnum {
  /** The automated decision. */
  MODERATED("moderated"),
  /** The asset joined the human review queue. */
  REVIEW_REQUESTED("review-requested"),
  /** A report, sent with {@code assets().requestReview}. */
  REPORTED("reported"),
  /** A reviewer's decision, from the portal, the API or an appeal. */
  DECIDED("decided"),
  /** The stored content was deleted. */
  CONTENT_REMOVED("content-removed"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  AssetHistoryEntryType(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "moderated"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static AssetHistoryEntryType fromValue(String value) { return ApiEnum.fromValue(AssetHistoryEntryType.class, value); }
}
