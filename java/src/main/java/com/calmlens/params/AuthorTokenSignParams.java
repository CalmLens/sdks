package com.calmlens.params;

import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** Options for {@code authorTokens().sign}. */
public final class AuthorTokenSignParams extends ApiParams {
  @Required private final @Nullable AuthorTokenUser user;
  private final @Nullable Integer expiresInSeconds;

  private AuthorTokenSignParams(Builder builder) {
    super(builder);
    this.user = builder.user;
    this.expiresInSeconds = builder.expiresInSeconds;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return your server's signed-in user; empty when unset */
  public java.util.Optional<AuthorTokenUser> getUser() { return java.util.Optional.ofNullable(user); }

  /** @return how long the token can sign in, in seconds, at least 1 (default 600); a lifetime over an hour signs for an hour; empty when unset */
  public java.util.Optional<Integer> getExpiresInSeconds() { return java.util.Optional.ofNullable(expiresInSeconds); }

  /** Builds {@link AuthorTokenSignParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable AuthorTokenUser user;
    private @Nullable Integer expiresInSeconds;

    private Builder() {}

    /**
     * @param value your server's signed-in user
     * @return this builder
     */
    public Builder setUser(@Nullable AuthorTokenUser value) { this.user = value; return this; }

    /**
     * @param value how long the token can sign in, in seconds, at least 1 (default 600); a lifetime over an hour signs for an hour; null unsets it
     * @return this builder
     */
    public Builder setExpiresInSeconds(@Nullable Integer value) { this.expiresInSeconds = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AuthorTokenSignParams build() { return checkRequired(new AuthorTokenSignParams(this)); }
  }
}
