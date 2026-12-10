package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** Options for {@code domains().create}. */
public final class CustomDomainCreateParams extends ApiParams {
  @Required private final @Nullable String hostname;
  private final @Nullable Patch<String> siteId;
  private final @Nullable Boolean cloudinaryPaths;

  private CustomDomainCreateParams(Builder builder) {
    super(builder);
    this.hostname = builder.hostname;
    this.siteId = builder.siteId;
    this.cloudinaryPaths = builder.cloudinaryPaths;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the hostname to serve the project's assets from, a subdomain such as {@code images.example.com}; empty when unset */
  public java.util.Optional<String> getHostname() { return java.util.Optional.ofNullable(hostname); }

  /** @return the site the domain serves; cleared, the project as a whole: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getSiteId() { return java.util.Optional.ofNullable(siteId == null ? null : siteId.get()); }

  /** @return whether the domain also serves Cloudinary-style delivery paths (default false); empty when unset */
  public java.util.Optional<Boolean> getCloudinaryPaths() { return java.util.Optional.ofNullable(cloudinaryPaths); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return name.equals("siteId") && siteId != null && siteId.isClear(); }

  /** Builds {@link CustomDomainCreateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String hostname;
    private @Nullable Patch<String> siteId;
    private @Nullable Boolean cloudinaryPaths;

    private Builder() {}

    /**
     * @param value the hostname to serve the project's assets from, a subdomain such as {@code images.example.com}
     * @return this builder
     */
    public Builder setHostname(@Nullable String value) { this.hostname = value; return this; }

    /**
     * @param value the site the domain serves; cleared, the project as a whole; null unsets it
     * @return this builder
     */
    public Builder setSiteId(@Nullable String value) { this.siteId = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for siteId: the domain serves the project as a whole.
     *
     * @return this builder
     */
    public Builder clearSiteId() { this.siteId = Patch.clear(); return this; }

    /**
     * @param value whether the domain also serves Cloudinary-style delivery paths (default false); null unsets it
     * @return this builder
     */
    public Builder setCloudinaryPaths(@Nullable Boolean value) { this.cloudinaryPaths = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public CustomDomainCreateParams build() { return checkRequired(new CustomDomainCreateParams(this)); }
  }
}
