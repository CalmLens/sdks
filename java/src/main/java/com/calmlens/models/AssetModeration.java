package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * Content-safety findings, policy assessment and reviewer decision.
 */
public final class AssetModeration extends CalmLensObject {
  private AssetModerationDecision decision;
  @Required private List<AssetHistoryEntry> history;
  private ModerationDecider decidedBy;
  @Required private List<ModerationCategory> flaggedCategories;
  @Required private Boolean masked;
  private AssetAutomatedModeration automated;
  private AssetReviewDecision review;
  private AssetPendingReview pendingReview;
  @Required private List<RegionalDecision> regions;
  private ModerationRaw raw;
  private ModerationTimeline timeline;

  private AssetModeration() {}

  /** @return the moderation decision in force, which also decides delivery; empty when the API sends none */
  public Optional<AssetModerationDecision> getDecision() { return Optional.ofNullable(decision); }

  /** @return what happened to the asset's moderation, oldest first: the automated decision, each time it joined the human review queue, every report, every reviewer's decision and content removals */
  public List<AssetHistoryEntry> getHistory() { return required(history, "history"); }

  /** @return who made the decision in force: {@code automated} or {@code reviewer}; empty while nothing has decided */
  public Optional<ModerationDecider> getDecidedBy() { return Optional.ofNullable(decidedBy); }

  /** @return the categories the decision in force applies for: the reviewer's categories when a reviewer's decision is in force, otherwise {@link AssetAutomatedModeration#getFlaggedCategories()} */
  public List<ModerationCategory> getFlaggedCategories() { return required(flaggedCategories, "flaggedCategories"); }

  /** @return whether strong swear words in a text asset are hidden from the people it is shown to; {@link AssetContent#getMaskedText()} has them replaced */
  public boolean getMasked() { return required(masked, "masked"); }

  /** @return what automated moderation decided; empty until it decides */
  public Optional<AssetAutomatedModeration> getAutomated() { return Optional.ofNullable(automated); }

  /** @return the latest reviewer's decision that applied, copied from its {@code decided} history entry; empty until a reviewer's decision applies */
  public Optional<AssetReviewDecision> getReview() { return Optional.ofNullable(review); }

  /** @return the review the human review queue is waiting for, set with the automated decision that joined the queue; null when no review is waiting; empty when the API sends none */
  public Optional<AssetPendingReview> getPendingReview() { return Optional.ofNullable(pendingReview); }

  /** @return the regions where the asset is restricted, each with its own status */
  public List<RegionalDecision> getRegions() { return required(regions, "regions"); }

  /** @return raw; empty when the API sends none */
  public Optional<ModerationRaw> getRaw() { return Optional.ofNullable(raw); }

  /** @return the audio or video asset's findings timeline, which {@code assets.listTimeline} pages through; null for other assets and before analysis; empty when the API sends none */
  public Optional<ModerationTimeline> getTimeline() { return Optional.ofNullable(timeline); }
}
