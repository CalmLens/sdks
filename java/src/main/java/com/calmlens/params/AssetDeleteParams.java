package com.calmlens.params;

import org.jspecify.annotations.Nullable;

/** Options for {@code assets().delete}: to delete the asset for good at once instead of moving it into the trash. */
public final class AssetDeleteParams extends ApiParams {
  private final @Nullable Boolean permanent;

  private AssetDeleteParams(Builder builder) {
    super(builder);
    this.permanent = builder.permanent;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return true deletes the asset for good at once, from the trash or not, and needs the {@code assets:trash} permission too; otherwise it goes into the trash; empty when unset */
  public java.util.Optional<Boolean> getPermanent() { return java.util.Optional.ofNullable(permanent); }

  /** Builds {@link AssetDeleteParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Boolean permanent;

    private Builder() {}

    /**
     * @param value true deletes the asset for good at once, from the trash or not, and needs the {@code assets:trash} permission too; otherwise it goes into the trash; null unsets it
     * @return this builder
     */
    public Builder setPermanent(@Nullable Boolean value) { this.permanent = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AssetDeleteParams build() { return checkRequired(new AssetDeleteParams(this)); }
  }
}
