package com.calmlens.models;

/**
 * The status the author rule ({@link AuthorRules}) gives. A value this SDK version doesn't know
 * decodes as {@link #UNKNOWN}; the model's {@link CalmLensObject#getRawJsonObject()} still has it.
 */
public enum AuthorRuleStatus implements ApiEnum {
  /** Hold the author's new uploads for human review. */
  WATCHED("watched"),
  /** Suspend the author for the rule's {@code durationDays}. */
  SUSPENDED("suspended"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  AuthorRuleStatus(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "watched"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static AuthorRuleStatus fromValue(String value) { return ApiEnum.fromValue(AuthorRuleStatus.class, value); }
}
