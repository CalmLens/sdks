package com.calmlens.models;

/**
 * Where an asset's automatic tagging stands ({@code autoTaggingStatus}). A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum AutoTaggingStatus implements ApiEnum {
  /** Tagging runs once the asset is decided. */
  PENDING("pending"),
  /** The asset has its automatic tags and alt text. */
  DONE("done"),
  /** The asset wasn't tagged: it isn't shown, isn't a type tagging describes, or its content is gone. */
  SKIPPED("skipped"),
  /** Tagging failed. */
  FAILED("failed"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  AutoTaggingStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "pending"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static AutoTaggingStatus fromValue(String value) { return ApiEnum.fromValue(AutoTaggingStatus.class, value); }
}
