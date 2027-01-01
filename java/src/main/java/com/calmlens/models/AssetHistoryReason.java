package com.calmlens.models;

/**
 * Why a {@code review-requested} entry joined the human review queue ({@code sampled}, {@code uncertain}, {@code reported}, {@code held} or {@code policy}), or why a {@code content-removed} entry's content was deleted ({@code policy} or {@code requested}), or why the reviewer restricted the asset in a {@code decided} entry, one of {@link DecisionReason}'s values. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum AssetHistoryReason implements ApiEnum {
  /** Picked by the project's sample rate. */
  SAMPLED("sampled"),
  /** A category's policy score was close to the threshold or its evidence was missing. */
  UNCERTAIN("uncertain"),
  /** Reported by the project's app. */
  REPORTED("reported"),
  /** Uploaded by an author whose status is {@code watched}. */
  HELD("held"),
  /** Purged, or sent for review because the policy sends content like it for review. */
  POLICY("policy"),
  /** Deleted on request. */
  REQUESTED("requested"),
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

  AssetHistoryReason(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "sampled"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static AssetHistoryReason fromValue(String value) { return ApiEnum.fromValue(AssetHistoryReason.class, value); }
}
