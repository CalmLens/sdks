package com.calmlens.params;

import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** Options for {@code domains().create}. */
public final class CustomDomainCreateParams extends ApiParams {
  @Required private final @Nullable String hostname;
  private final @Nullable Boolean cloudinaryPaths;
  private final @Nullable Boolean sharedPages;

  private CustomDomainCreateParams(Builder builder) {
    super(builder);
    this.hostname = builder.hostname;
    this.cloudinaryPaths = builder.cloudinaryPaths;
    this.sharedPages = builder.sharedPages;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the hostname to serve the project's assets from, a subdomain such as {@code images.example.com}; empty when unset */
  public java.util.Optional<String> getHostname() { return java.util.Optional.ofNullable(hostname); }

  /** @return whether the domain also serves Cloudinary-style delivery paths (default false); empty when unset */
  public java.util.Optional<Boolean> getCloudinaryPaths() { return java.util.Optional.ofNullable(cloudinaryPaths); }

  /** @return whether the domain serves the project's shared pages instead of its assets; empty when unset */
  public java.util.Optional<Boolean> getSharedPages() { return java.util.Optional.ofNullable(sharedPages); }

  /** Builds {@link CustomDomainCreateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String hostname;
    private @Nullable Boolean cloudinaryPaths;
    private @Nullable Boolean sharedPages;

    private Builder() {}

    /**
     * @param value the hostname to serve the project's assets from, a subdomain such as {@code images.example.com}
     * @return this builder
     */
    public Builder setHostname(@Nullable String value) { this.hostname = value; return this; }

    /**
     * @param value whether the domain also serves Cloudinary-style delivery paths (default false); null unsets it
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
    public CustomDomainCreateParams build() { return checkRequired(new CustomDomainCreateParams(this)); }
  }
}
