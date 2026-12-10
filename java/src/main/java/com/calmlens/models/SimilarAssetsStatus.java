package com.calmlens.models;

/**
 * Whether {@code assets().findSimilar} could compare the asset: {@link #READY}, {@link #INDEXING}
 * while it is still being indexed, {@link #NOT_SUPPORTED} for an asset the mode can't compare, or
 * {@link #UNAVAILABLE}. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the
 * model's {@link CalmLensObject#getRawJsonObject()} still has it.
 */
public enum SimilarAssetsStatus implements ApiEnum {
  READY("ready"),
  INDEXING("indexing"),
  NOT_SUPPORTED("not-supported"),
  UNAVAILABLE("unavailable"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  SimilarAssetsStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "ready"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static SimilarAssetsStatus fromValue(String value) { return ApiEnum.fromValue(SimilarAssetsStatus.class, value); }
}
