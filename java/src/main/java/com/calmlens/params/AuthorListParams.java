package com.calmlens.params;

import com.calmlens.models.AuthorStatus;
import org.jspecify.annotations.Nullable;

/** Options for {@code authors().list}. */
public final class AuthorListParams extends ApiParams {
  private final @Nullable String cursor;
  private final @Nullable Integer pageSize;
  private final @Nullable AuthorStatus status;
  private final @Nullable String sort;
  private final @Nullable String siteId;
  private final @Nullable String externalId;
  private final @Nullable String email;

  private AuthorListParams(Builder builder) {
    super(builder);
    this.cursor = builder.cursor;
    this.pageSize = builder.pageSize;
    this.status = builder.status;
    this.sort = builder.sort;
    this.siteId = builder.siteId;
    this.externalId = builder.externalId;
    this.email = builder.email;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the previous page's {@code nextCursor}; empty when unset */
  public java.util.Optional<String> getCursor() { return java.util.Optional.ofNullable(cursor); }

  /** @return items per page, 1 to 100 (default 50); empty when unset */
  public java.util.Optional<Integer> getPageSize() { return java.util.Optional.ofNullable(pageSize); }

  /** @return only authors with this stored status; empty when unset */
  public java.util.Optional<AuthorStatus> getStatus() { return java.util.Optional.ofNullable(status); }

  /** @return comma-separated fields from {@code lastSeenAt}, {@code createdAt}, {@code strikes} and {@code id}, each ascending unless prefixed with {@code -}; empty when unset */
  public java.util.Optional<String> getSort() { return java.util.Optional.ofNullable(sort); }

  /** @return only authors with uploads on this site, each with its {@code site} counts; authors and their status stay project-wide; empty when unset */
  public java.util.Optional<String> getSiteId() { return java.util.Optional.ofNullable(siteId); }

  /** @return only the author your uploads name with this {@code authorId} and the readers your site's sign-in gave this user ID, on any site; empty when unset */
  public java.util.Optional<String> getExternalId() { return java.util.Optional.ofNullable(externalId); }

  /** @return only the readers with this email address in their profile, on any site; empty when unset */
  public java.util.Optional<String> getEmail() { return java.util.Optional.ofNullable(email); }

  /** Builds {@link AuthorListParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String cursor;
    private @Nullable Integer pageSize;
    private @Nullable AuthorStatus status;
    private @Nullable String sort;
    private @Nullable String siteId;
    private @Nullable String externalId;
    private @Nullable String email;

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
     * Lists only authors with this stored status. A status whose {@code statusUntil} has passed
     * still matches until the author is updated, so check each author's {@code status}.
     *
     * @param value the status; null unsets it
     * @return this builder
     */
    public Builder setStatus(@Nullable AuthorStatus value) { this.status = value; return this; }

    /**
     * @param value comma-separated fields from {@code lastSeenAt}, {@code createdAt}, {@code strikes} and {@code id}, each ascending unless prefixed with {@code -}, such as {@code -strikes} (default {@code -lastSeenAt}); null unsets it
     * @return this builder
     */
    public Builder setSort(@Nullable String value) { this.sort = value; return this; }

    /**
     * @param value only authors with uploads on this site, each with its {@code site} counts; authors and their status stay project-wide; null unsets it
     * @return this builder
     */
    public Builder setSiteId(@Nullable String value) { this.siteId = value; return this; }

    /**
     * @param value only the author your uploads name with this {@code authorId}, and the readers your site's sign-in gave this user ID (their {@code profile.externalId}) on any site, such as to find a person for a data request; null unsets it
     * @return this builder
     */
    public Builder setExternalId(@Nullable String value) { this.externalId = value; return this; }

    /**
     * @param value only the readers with this email address in their profile, on any site; with {@code externalId}, readers must match both; null unsets it
     * @return this builder
     */
    public Builder setEmail(@Nullable String value) { this.email = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AuthorListParams build() { return checkRequired(new AuthorListParams(this)); }
  }
}
