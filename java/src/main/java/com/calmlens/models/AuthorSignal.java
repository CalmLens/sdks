package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;

/**
 * A bot or spam signal CalmLens recorded on an author: posting faster than a person could, or the
 * same content again and again, with what it did. Signals never change an upload's decision.
 */
public final class AuthorSignal extends CalmLensObject {
  @Required private AuthorSignalKind kind;
  @Required private String assetId;
  @Required private String reason;
  @Required private AuthorSignalOutcome outcome;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;

  private AuthorSignal() {}

  /** @return the kind of signal */
  public AuthorSignalKind getKind() { return required(kind, "kind"); }

  /** @return the upload that set the signal off */
  public String getAssetId() { return required(assetId, "assetId"); }

  /** @return what CalmLens saw */
  public String getReason() { return required(reason, "reason"); }

  /** @return what the signal did to the author */
  public AuthorSignalOutcome getOutcome() { return required(outcome, "outcome"); }

  /** @return when CalmLens recorded the signal */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }
}
