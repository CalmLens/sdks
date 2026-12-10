package com.calmlens.models;

/**
 * An author's status. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum AuthorStatus implements ApiEnum {
  /** No restriction. */
  ACTIVE("active"),
  /** The author's uploads are held for review. */
  WATCHED("watched"),
  /** Refuse the author's new content in your app until {@code statusUntil}. */
  SUSPENDED("suspended"),
  /** Refuse the author's new content in your app. */
  BANNED("banned"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  AuthorStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "watched"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static AuthorStatus fromValue(String value) { return ApiEnum.fromValue(AuthorStatus.class, value); }
}
