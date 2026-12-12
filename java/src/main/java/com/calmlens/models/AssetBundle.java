package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;

/**
 * A bundle's state ({@code bundle}): whether it still takes parts, and until when. Its parts are
 * the assets whose {@code parentId} is the bundle.
 */
public final class AssetBundle extends CalmLensObject {
  @Required private BundleStatus status;
  @Required @JsonAdapter(EpochMillis.class) private Instant expiresAt;

  private AssetBundle() {}

  /** @return {@code open} while it takes parts, {@code completed} once completed, or {@code expired} when it wasn't completed in time */
  public BundleStatus getStatus() { return required(status, "status"); }

  /** @return when the bundle expires if it is still open then */
  public Instant getExpiresAt() { return required(expiresAt, "expiresAt"); }
}
