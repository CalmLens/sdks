package com.calmlens.params;

import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** How readers sign in to discuss. */
public final class DiscussionSignInParams extends ApiParams {
  @Required private final @Nullable Boolean sso;
  @Required private final @Nullable Boolean email;

  private DiscussionSignInParams(Builder builder) {
    super(builder);
    this.sso = builder.sso;
    this.email = builder.email;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether readers sign in with a token your server signs for its signed-in user; empty when unset */
  public java.util.Optional<Boolean> getSso() { return java.util.Optional.ofNullable(sso); }

  /** @return whether readers sign in with a code sent to their email address; empty when unset */
  public java.util.Optional<Boolean> getEmail() { return java.util.Optional.ofNullable(email); }

  /** Builds {@link DiscussionSignInParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Boolean sso;
    private @Nullable Boolean email;

    private Builder() {}

    /**
     * @param value whether readers sign in with a token your server signs for its signed-in user
     * @return this builder
     */
    public Builder setSso(@Nullable Boolean value) { this.sso = value; return this; }

    /**
     * @param value whether readers sign in with a code sent to their email address
     * @return this builder
     */
    public Builder setEmail(@Nullable Boolean value) { this.email = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public DiscussionSignInParams build() { return checkRequired(new DiscussionSignInParams(this)); }
  }
}
