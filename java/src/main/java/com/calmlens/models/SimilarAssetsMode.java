package com.calmlens.models;

/**
 * How {@code assets().findSimilar} compares assets: {@link #SIMILAR} by what the content shows or
 * says, {@link #DUPLICATES} by the image's perceptual hash. A value this SDK version doesn't know
 * decodes as {@link #UNKNOWN}; the model's {@link CalmLensObject#getRawJsonObject()} still has it.
 */
public enum SimilarAssetsMode implements ApiEnum {
  SIMILAR("similar"),
  DUPLICATES("duplicates"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  SimilarAssetsMode(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "similar"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static SimilarAssetsMode fromValue(String value) { return ApiEnum.fromValue(SimilarAssetsMode.class, value); }
}
