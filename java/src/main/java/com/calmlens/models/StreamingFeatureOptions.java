package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Optional;

/**
 * Adaptive streaming options on an asset or uploader.
 */
public final class StreamingFeatureOptions extends CalmLensObject {
  @Required private Boolean enabled;
  private StreamMaxResolution maxResolution;

  private StreamingFeatureOptions() {}

  /** @return whether adaptive streaming runs */
  public boolean getEnabled() { return required(enabled, "enabled"); }

  /** @return maximum resolution rung for this stream; empty when the API sends none */
  public Optional<StreamMaxResolution> getMaxResolution() { return Optional.ofNullable(maxResolution); }
}
