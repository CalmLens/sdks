package com.calmlens.models;

/**
 * The kind of bot or spam signal CalmLens recorded on an author. A value this SDK version doesn't
 * know decodes as {@link #UNKNOWN}; the model's {@link CalmLensObject#getRawJsonObject()} still has
 * it.
 */
public enum AuthorSignalKind implements ApiEnum {
  /** The author posted faster than a person could. */
  VELOCITY("velocity"),
  /** The author posted the same content again and again. */
  REPETITION("repetition"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  AuthorSignalKind(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "velocity"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static AuthorSignalKind fromValue(String value) { return ApiEnum.fromValue(AuthorSignalKind.class, value); }
}
