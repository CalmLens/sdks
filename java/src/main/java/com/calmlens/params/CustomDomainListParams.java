package com.calmlens.params;

import org.jspecify.annotations.Nullable;

/** Options for {@code domains().list} and {@code domains().iterate}: a page of the project's custom domains, newest first. */
public final class CustomDomainListParams extends ApiParams {
  private final @Nullable String cursor;
  private final @Nullable Integer pageSize;
  private final @Nullable String siteId;

  private CustomDomainListParams(Builder builder) {
    super(builder);
    this.cursor = builder.cursor;
    this.pageSize = builder.pageSize;
    this.siteId = builder.siteId;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the previous page's {@code nextCursor}; empty when unset */
  public java.util.Optional<String> getCursor() { return java.util.Optional.ofNullable(cursor); }

  /** @return items per page, 1 to 100 (default 50); empty when unset */
  public java.util.Optional<Integer> getPageSize() { return java.util.Optional.ofNullable(pageSize); }

  /** @return only the domains of this site; empty when unset */
  public java.util.Optional<String> getSiteId() { return java.util.Optional.ofNullable(siteId); }

  /** Builds {@link CustomDomainListParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String cursor;
    private @Nullable Integer pageSize;
    private @Nullable String siteId;

    private Builder() {}

    /**
     * @param value the previous page's {@code nextCursor}; null unsets it
     * @return this builder
     */
    public Builder setCursor(@Nullable String value) { this.cursor = value; return this; }

    /**
     * @param value items per page, 1 to 100 (default 50); null unsets it
     * @return this builder
     */
    public Builder setPageSize(@Nullable Integer value) { this.pageSize = value; return this; }

    /**
     * @param value only the domains of this site; null unsets it
     * @return this builder
     */
    public Builder setSiteId(@Nullable String value) { this.siteId = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public CustomDomainListParams build() { return checkRequired(new CustomDomainListParams(this)); }
  }
}
