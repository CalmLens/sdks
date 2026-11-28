package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.Optional;

/**
 * A review in the project's human review queue, as {@code assets().requestReview} returns it: a
 * new {@code reported} one, or the one already waiting for the asset.
 */
public final class AssetReviewRequest extends CalmLensObject {
  @Required private String id;
  @Required private String assetId;
  @Required private PendingReviewReason reason;
  @Required private AssetReviewRequestStatus status;
  private String note;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;

  private AssetReviewRequest() {}

  /** @return the review's ID, such as {@code rev_...} */
  public String getId() { return required(id, "id"); }

  /** @return the asset waiting for review */
  public String getAssetId() { return required(assetId, "assetId"); }

  /** @return why it waits: {@code reported} for a report, or the sampled or uncertain review already waiting */
  public PendingReviewReason getReason() { return required(reason, "reason"); }

  /** @return whether it still waits for a reviewer */
  public AssetReviewRequestStatus getStatus() { return required(status, "status"); }

  /** @return the note sent with the report; empty without one */
  public Optional<String> getNote() { return Optional.ofNullable(note); }

  /** @return when the asset joined the queue */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }
}
