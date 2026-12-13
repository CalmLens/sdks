package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;

/**
 * A bundle's state ({@code bundle}): whether it still takes sub-assets, and until when. Its sub-assets are
 * the assets whose {@code parentId} is the bundle.
 */
public final class AssetBundle extends CalmLensObject {
  @Required private BundleStatus status;
  @Required @JsonAdapter(EpochMillis.class) private Instant expiresAt;

  private AssetBundle() {}

  /** @return {@code open} while it takes sub-assets, {@code completed} once completed, or {@code expired} when it wasn't completed in time */
  public BundleStatus getStatus() { return required(status, "status"); }

  /** @return when the bundle expires if it is still open then */
  public Instant getExpiresAt() { return required(expiresAt, "expiresAt"); }
}
