package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.Optional;

/** An author's status when an upload that named them arrived. */
public final class UploadAuthor extends CalmLensObject {
  @Required private AuthorStatus status;
  @JsonAdapter(EpochMillis.class) private Instant statusUntil;

  private UploadAuthor() {}

  /** @return the status; a status whose {@code statusUntil} has passed reads as {@code active} */
  public AuthorStatus getStatus() { return required(status, "status"); }

  /** @return when the status ends; empty when it doesn't */
  public Optional<Instant> getStatusUntil() { return Optional.ofNullable(statusUntil); }
}
