package com.calmlens.params;

import com.calmlens.internal.Patch;
import org.jspecify.annotations.Nullable;

/** Changes to how readers sign in to discuss, as a JSON Merge Patch. */
public final class DiscussionSignInPatchParams extends ApiParams {
  private final @Nullable Patch<Boolean> sso;
  private final @Nullable Patch<Boolean> email;

  private DiscussionSignInPatchParams(Builder builder) {
    super(builder);
    this.sso = builder.sso;
    this.email = builder.email;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether readers sign in with a token your server signs for its signed-in user: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getSso() { return java.util.Optional.ofNullable(sso == null ? null : sso.get()); }

  /** @return whether readers sign in with a code sent to their email address: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getEmail() { return java.util.Optional.ofNullable(email == null ? null : email.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("sso") && sso != null && sso.isClear())
        || (name.equals("email") && email != null && email.isClear());
  }

  /** Builds {@link DiscussionSignInPatchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<Boolean> sso;
    private @Nullable Patch<Boolean> email;

    private Builder() {}

    /**
     * @param value whether readers sign in with a token your server signs for its signed-in user; null unsets it
     * @return this builder
     */
    public Builder setSso(@Nullable Boolean value) { this.sso = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for sso, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearSso() { this.sso = Patch.clear(); return this; }

    /**
     * @param value whether readers sign in with a code sent to their email address; null unsets it
     * @return this builder
     */
    public Builder setEmail(@Nullable Boolean value) { this.email = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for email, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearEmail() { this.email = Patch.clear(); return this; }

    /** @return the params */
    public DiscussionSignInPatchParams build() { return new DiscussionSignInPatchParams(this); }
  }
}
