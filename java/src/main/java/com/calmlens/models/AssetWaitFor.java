package com.calmlens.models;

/** What {@code assets().retrieve} waits for before it answers. */
public enum AssetWaitFor implements ApiEnum {
  /** The asset's decision: its {@code classification.status} is {@code completed} or {@code failed}. */
  DECISION("decision"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  AssetWaitFor(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "decision"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static AssetWaitFor fromValue(String value) { return ApiEnum.fromValue(AssetWaitFor.class, value); }
}
