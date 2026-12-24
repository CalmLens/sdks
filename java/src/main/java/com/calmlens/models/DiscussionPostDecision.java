package com.calmlens.models;

/**
 * A reviewer's decision on a post, set with {@code posts().decide}. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum DiscussionPostDecision implements ApiEnum {
  /** Show the post. */
  ALLOWED("allowed"),
  /** Show the post below the others. */
  LIMITED("limited"),
  /** Take the post down; its content is only for people confirmed as adults. */
  AGE_RESTRICTED("age-restricted"),
  /** Take the post down. */
  BLOCKED("blocked"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  DiscussionPostDecision(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "allowed"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static DiscussionPostDecision fromValue(String value) { return ApiEnum.fromValue(DiscussionPostDecision.class, value); }
}
