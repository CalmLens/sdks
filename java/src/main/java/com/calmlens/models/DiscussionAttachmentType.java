package com.calmlens.models;

/**
 * Attachment kind on a discussion post. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum DiscussionAttachmentType implements ApiEnum {
  IMAGE("image"),
  VIDEO("video"),
  /** An audio file, such as a voice message, in a private thread. */
  AUDIO("audio"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  DiscussionAttachmentType(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "image"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static DiscussionAttachmentType fromValue(String value) { return ApiEnum.fromValue(DiscussionAttachmentType.class, value); }
}
