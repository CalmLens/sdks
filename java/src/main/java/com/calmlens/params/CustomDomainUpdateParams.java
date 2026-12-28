package com.calmlens.params;

import org.jspecify.annotations.Nullable;

/** Options for {@code domains().update}; unset options keep their value. */
public final class CustomDomainUpdateParams extends ApiParams {
  private final @Nullable Boolean cloudinaryPaths;
  private final @Nullable Boolean sharedPages;

  private CustomDomainUpdateParams(Builder builder) {
    super(builder);
    this.cloudinaryPaths = builder.cloudinaryPaths;
    this.sharedPages = builder.sharedPages;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether the domain also serves Cloudinary-style delivery paths; empty when unset */
  public java.util.Optional<Boolean> getCloudinaryPaths() { return java.util.Optional.ofNullable(cloudinaryPaths); }

  /** @return whether the domain serves the project's shared pages instead of its assets; empty when unset */
  public java.util.Optional<Boolean> getSharedPages() { return java.util.Optional.ofNullable(sharedPages); }

  /** Builds {@link CustomDomainUpdateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Boolean cloudinaryPaths;
    private @Nullable Boolean sharedPages;

    private Builder() {}

    /**
     * @param value whether the domain also serves Cloudinary-style delivery paths; null unsets it
     * @return this builder
     */
    public Builder setCloudinaryPaths(@Nullable Boolean value) { this.cloudinaryPaths = value; return this; }

    /**
     * @param value whether the domain serves the project's shared pages instead of its assets; null unsets it
     * @return this builder
     */
    public Builder setSharedPages(@Nullable Boolean value) { this.sharedPages = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public CustomDomainUpdateParams build() { return checkRequired(new CustomDomainUpdateParams(this)); }
  }
}
