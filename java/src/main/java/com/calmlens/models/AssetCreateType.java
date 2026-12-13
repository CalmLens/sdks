package com.calmlens.models;

/**
 * The kind of asset {@code assets().create} makes without content ({@code type}): {@code bundle},
 * an open bundle whose sub-assets are uploaded next with its ID as their {@code parentId}. A value this
 * SDK version doesn't know decodes as {@link #UNKNOWN}.
 */
public enum AssetCreateType implements ApiEnum {
  BUNDLE("bundle"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  AssetCreateType(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "bundle"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static AssetCreateType fromValue(String value) { return ApiEnum.fromValue(AssetCreateType.class, value); }
}
