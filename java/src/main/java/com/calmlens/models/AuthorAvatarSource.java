package com.calmlens.models;

/**
 * Where a reader's profile picture came from. A value this SDK version doesn't know decodes as
 * {@link #UNKNOWN}; the model's {@link CalmLensObject#getRawJsonObject()} still has it.
 */
public enum AuthorAvatarSource implements ApiEnum {
  /** The reader uploaded it. */
  UPLOAD("upload"),
  /** Imported from your commenter token's {@code avatarUrl}. */
  SSO("sso"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  AuthorAvatarSource(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "upload"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static AuthorAvatarSource fromValue(String value) { return ApiEnum.fromValue(AuthorAvatarSource.class, value); }
}
