package com.calmlens.models;

/**
 * Why a reviewer restricts an asset or post, when no moderation category says it. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum DecisionReason implements ApiEnum {
  /** Fake, such as a review by someone who wasn't a customer. */
  FAKE("fake"),
  /** Not about the subject. */
  OFF_TOPIC("off-topic"),
  /** Posted before. */
  DUPLICATE("duplicate"),
  /** Misleading. */
  MISLEADING("misleading"),
  /** Removed for a legal reason. */
  LEGAL("legal"),
  /** Another reason, which the note gives. */
  OTHER("other"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  DecisionReason(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "fake"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static DecisionReason fromValue(String value) { return ApiEnum.fromValue(DecisionReason.class, value); }
}
