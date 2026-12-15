package com.calmlens.params;

import com.calmlens.internal.Required;
import com.calmlens.models.StreamMaxResolution;
import org.jspecify.annotations.Nullable;

/** Adaptive streaming options. */
public final class StreamingFeatureOptionsParams extends ApiParams {
  @Required private final @Nullable Boolean enabled;
  private final @Nullable StreamMaxResolution maxResolution;

  private StreamingFeatureOptionsParams(Builder builder) {
    super(builder);
    this.enabled = builder.enabled;
    this.maxResolution = builder.maxResolution;
  }

  /**
   * @param enabled whether adaptive streaming runs
   * @return the options
   */
  public static StreamingFeatureOptionsParams of(boolean enabled) { return builder().setEnabled(enabled).build(); }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether adaptive streaming runs; empty when unset */
  public java.util.Optional<Boolean> getEnabled() { return java.util.Optional.ofNullable(enabled); }

  /** @return maximum resolution rung for this stream; empty when unset */
  public java.util.Optional<StreamMaxResolution> getMaxResolution() { return java.util.Optional.ofNullable(maxResolution); }

  /** Builds {@link StreamingFeatureOptionsParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Boolean enabled;
    private @Nullable StreamMaxResolution maxResolution;

    private Builder() {}

    /**
     * @param value whether adaptive streaming runs
     * @return this builder
     */
    public Builder setEnabled(@Nullable Boolean value) { this.enabled = value; return this; }

    /**
     * @param value maximum resolution rung for this stream; null unsets it
     * @return this builder
     */
    public Builder setMaxResolution(@Nullable StreamMaxResolution value) { this.maxResolution = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public StreamingFeatureOptionsParams build() { return checkRequired(new StreamingFeatureOptionsParams(this)); }
  }
}
