package com.calmlens.models;

/**
 * Whether a review in the human review queue still waits for a reviewer. A value this SDK version doesn't know decodes as
 * {@link #UNKNOWN}; the model's {@link CalmLensObject#getRawJsonObject()} still has it.
 */
public enum AssetReviewRequestStatus implements ApiEnum {
  /** Waiting for a reviewer. */
  PENDING("pending"),
  /** A reviewer decided it. */
  COMPLETED("completed"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  AssetReviewRequestStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "pending"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static AssetReviewRequestStatus fromValue(String value) { return ApiEnum.fromValue(AssetReviewRequestStatus.class, value); }
}
