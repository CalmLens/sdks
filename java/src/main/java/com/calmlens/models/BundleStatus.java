package com.calmlens.models;

/**
 * Where a bundle stands ({@code bundle.status}): {@code open} while it takes sub-assets, {@code completed}
 * once it was completed, and {@code expired} when it wasn't completed in time. A value this SDK version
 * doesn't know decodes as {@link #UNKNOWN}; the model's {@link CalmLensObject#getRawJsonObject()} still has it.
 */
public enum BundleStatus implements ApiEnum {
  OPEN("open"),
  COMPLETED("completed"),
  EXPIRED("expired"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  BundleStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "open"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static BundleStatus fromValue(String value) { return ApiEnum.fromValue(BundleStatus.class, value); }
}
