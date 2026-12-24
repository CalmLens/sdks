package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * The latest reviewer's decision that applied to an asset ({@code moderation.review}), copied from
 * its {@code decided} history entry.
 */
public final class AssetReviewDecision extends CalmLensObject {
  @Required private AssetModerationDecision decision;
  @Required private List<ModerationCategory> categories;
  private DecisionReason reason;
  private String note;
  @Required @JsonAdapter(EpochMillis.class) private Instant at;
  @Required private AssetHistoryActor actor;
  private String reviewId;
  private String appealId;

  private AssetReviewDecision() {}

  /** @return the reviewer's decision */
  public AssetModerationDecision getDecision() { return required(decision, "decision"); }

  /** @return the categories the reviewer said the asset breaks; empty when they picked none */
  public List<ModerationCategory> getCategories() { return required(categories, "categories"); }

  /** @return why; empty when the reviewer gave no reason */
  public Optional<DecisionReason> getReason() { return Optional.ofNullable(reason); }

  /** @return the reviewer's note; empty when there was none */
  public Optional<String> getNote() { return Optional.ofNullable(note); }

  /** @return when the reviewer decided */
  public Instant getAt() { return required(at, "at"); }

  /** @return who decided */
  public AssetHistoryActor getActor() { return required(actor, "actor"); }

  /** @return the queued review the decision settled; empty when it settled none */
  public Optional<String> getReviewId() { return Optional.ofNullable(reviewId); }

  /** @return the appeal the decision resolved; empty when it resolved none */
  public Optional<String> getAppealId() { return Optional.ofNullable(appealId); }
}
