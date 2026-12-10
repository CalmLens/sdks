package com.calmlens.params;

import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** Options for {@code commenterTokens().sign}. */
public final class CommenterTokenSignParams extends ApiParams {
  @Required private final @Nullable String siteId;
  @Required private final @Nullable CommenterTokenUser user;
  private final @Nullable Integer expiresInSeconds;

  private CommenterTokenSignParams(Builder builder) {
    super(builder);
    this.siteId = builder.siteId;
    this.user = builder.user;
    this.expiresInSeconds = builder.expiresInSeconds;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the site the user comments on; empty when unset */
  public java.util.Optional<String> getSiteId() { return java.util.Optional.ofNullable(siteId); }

  /** @return your server's signed-in user; empty when unset */
  public java.util.Optional<CommenterTokenUser> getUser() { return java.util.Optional.ofNullable(user); }

  /** @return how long the token can sign in, in seconds, at least 1 (default 600); a lifetime over an hour signs for an hour; empty when unset */
  public java.util.Optional<Integer> getExpiresInSeconds() { return java.util.Optional.ofNullable(expiresInSeconds); }

  /** Builds {@link CommenterTokenSignParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String siteId;
    private @Nullable CommenterTokenUser user;
    private @Nullable Integer expiresInSeconds;

    private Builder() {}

    /**
     * @param value the site the user comments on
     * @return this builder
     */
    public Builder setSiteId(@Nullable String value) { this.siteId = value; return this; }

    /**
     * @param value your server's signed-in user
     * @return this builder
     */
    public Builder setUser(@Nullable CommenterTokenUser value) { this.user = value; return this; }

    /**
     * @param value how long the token can sign in, in seconds, at least 1 (default 600); a lifetime over an hour signs for an hour; null unsets it
     * @return this builder
     */
    public Builder setExpiresInSeconds(@Nullable Integer value) { this.expiresInSeconds = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public CommenterTokenSignParams build() { return checkRequired(new CommenterTokenSignParams(this)); }
  }
}
