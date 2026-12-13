package com.calmlens.params;

import org.jspecify.annotations.Nullable;

/** Options for {@code domains().update}; unset options keep their value. */
public final class CustomDomainUpdateParams extends ApiParams {
  private final @Nullable Boolean cloudinaryPaths;

  private CustomDomainUpdateParams(Builder builder) {
    super(builder);
    this.cloudinaryPaths = builder.cloudinaryPaths;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether the domain also serves Cloudinary-style delivery paths; empty when unset */
  public java.util.Optional<Boolean> getCloudinaryPaths() { return java.util.Optional.ofNullable(cloudinaryPaths); }

  /** Builds {@link CustomDomainUpdateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Boolean cloudinaryPaths;

    private Builder() {}

    /**
     * @param value whether the domain also serves Cloudinary-style delivery paths; null unsets it
     * @return this builder
     */
    public Builder setCloudinaryPaths(@Nullable Boolean value) { this.cloudinaryPaths = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public CustomDomainUpdateParams build() { return checkRequired(new CustomDomainUpdateParams(this)); }
  }
}
