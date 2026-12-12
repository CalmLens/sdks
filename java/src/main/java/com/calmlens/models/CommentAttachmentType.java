package com.calmlens.models;

/**
 * What a comment's attachment is. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum CommentAttachmentType implements ApiEnum {
  /** A picture. */
  IMAGE("image"),
  /** A video. */
  VIDEO("video"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  CommentAttachmentType(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "image"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static CommentAttachmentType fromValue(String value) { return ApiEnum.fromValue(CommentAttachmentType.class, value); }
}
