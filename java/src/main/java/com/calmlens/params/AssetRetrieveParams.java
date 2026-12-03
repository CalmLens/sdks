package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.AssetWaitFor;
import org.jspecify.annotations.Nullable;

/** Options for {@code assets().retrieve}: to wait for the asset's decision before answering. */
public final class AssetRetrieveParams extends ApiParams {
  private final @Nullable AssetWaitFor waitFor;
  private final @Nullable Integer waitTimeout;

  private AssetRetrieveParams(Builder builder) {
    super(builder);
    this.waitFor = builder.waitFor;
    this.waitTimeout = builder.waitTimeout;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return {@link AssetWaitFor#DECISION} to hold the response until the asset is settled or {@code waitTimeout} passes; empty when unset */
  public java.util.Optional<AssetWaitFor> getWaitFor() { return java.util.Optional.ofNullable(waitFor); }

  /** @return how long to hold the response, 1 to 30 seconds (default 30); at the timeout the asset comes back as it then is; empty when unset */
  public java.util.Optional<Integer> getWaitTimeout() { return java.util.Optional.ofNullable(waitTimeout); }

  /** Builds {@link AssetRetrieveParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable AssetWaitFor waitFor;
    private @Nullable Integer waitTimeout;

    private Builder() {}

    /**
     * @param value {@link AssetWaitFor#DECISION} to hold the response until the asset is settled or {@code waitTimeout} passes; null unsets it
     * @return this builder
     */
    public Builder setWaitFor(@Nullable AssetWaitFor value) { this.waitFor = value; return this; }

    /**
     * @param value how long to hold the response, 1 to 30 seconds (default 30); at the timeout the asset comes back as it then is; null unsets it
     * @return this builder
     */
    public Builder setWaitTimeout(@Nullable Integer value) { this.waitTimeout = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AssetRetrieveParams build() { return checkRequired(new AssetRetrieveParams(this)); }
  }
}
