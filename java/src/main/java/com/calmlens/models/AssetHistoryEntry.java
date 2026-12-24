package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * Something that happened to an asset's moderation, as {@link #getType()} says: the automated
 * decision ({@code moderated}), joining the human review queue ({@code review-requested}), a report
 * ({@code reported}), a reviewer's decision ({@code decided}) or its content being deleted
 * ({@code content-removed}). Each getter says which types carry it; the others leave it empty.
 */
public final class AssetHistoryEntry extends CalmLensObject {
  @Required private AssetHistoryEntryType type;
  @Required @JsonAdapter(EpochMillis.class) private Instant at;
  @Required private AssetHistoryActor actor;
  private AssetModerationDecision decision;
  private AssetModerationDecision previousDecision;
  private ModerationSource source;
  private List<ModerationCategory> categories;
  private String reviewId;
  private AssetHistoryReason reason;
  private List<ModerationCategory> uncertainCategories;
  private String note;
  private String reporterId;
  private Boolean applied;
  private String appealId;

  private AssetHistoryEntry() {}

  /** @return what the entry records */
  public AssetHistoryEntryType getType() { return required(type, "type"); }

  /** @return when it happened */
  public Instant getAt() { return required(at, "at"); }

  /** @return who did it */
  public AssetHistoryActor getActor() { return required(actor, "actor"); }

  /** @return {@code moderated}: the automated decision; {@code decided}: the reviewer's decision; empty for other types */
  public Optional<AssetModerationDecision> getDecision() { return Optional.ofNullable(decision); }

  /** @return {@code decided}: the decision the reviewer judged, the asset's decision just before; null for an undecided asset; empty for other types */
  public Optional<AssetModerationDecision> getPreviousDecision() { return Optional.ofNullable(previousDecision); }

  /** @return {@code moderated}: what decided it, as {@code classification.moderation.automated.source}; empty for other types */
  public Optional<ModerationSource> getSource() { return Optional.ofNullable(source); }

  /** @return {@code moderated}: the categories that decided it, as {@code flaggedCategories}; {@code decided}: the categories the reviewer said the asset breaks, when they picked any; empty for other types */
  public Optional<List<ModerationCategory>> getCategories() { return Optional.ofNullable(categories); }

  /** @return {@code review-requested}: the queued review's ID; {@code reported}: the queued review the report joined; {@code decided}: the queued review the decision settled, or null; empty for other types */
  public Optional<String> getReviewId() { return Optional.ofNullable(reviewId); }

  /** @return {@code review-requested}: why it joined the human review queue; {@code content-removed}: why the stored content was deleted; {@code decided}: why the reviewer restricted the asset, when they gave a reason; empty otherwise */
  public Optional<AssetHistoryReason> getReason() { return Optional.ofNullable(reason); }

  /** @return {@code review-requested}: the categories that made the decision uncertain, empty for a sampled or reported asset; empty for other types */
  public Optional<List<ModerationCategory>> getUncertainCategories() { return Optional.ofNullable(uncertainCategories); }

  /** @return {@code reported}: the report's note; {@code decided}: the reviewer's note; null when there was none; empty for other types */
  public Optional<String> getNote() { return Optional.ofNullable(note); }

  /** @return {@code reported}: your identifier for who reported it, when the report gave one; empty otherwise */
  public Optional<String> getReporterId() { return Optional.ofNullable(reporterId); }

  /** @return {@code decided}: whether it changed the asset's decision, false when the reviewer confirmed it; empty for other types */
  public Optional<Boolean> getApplied() { return Optional.ofNullable(applied); }

  /** @return {@code decided}: the appeal the decision resolved, or null; empty for other types */
  public Optional<String> getAppealId() { return Optional.ofNullable(appealId); }
}
