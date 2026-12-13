package com.calmlens.params;

import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/**
 * Options for {@code authors().updateProfile}: a reader's reply-email setting. Turn reply emails
 * on only with the reader's consent.
 */
public final class AuthorProfileUpdateParams extends ApiParams {
  @Required private final @Nullable Boolean replyEmails;

  private AuthorProfileUpdateParams(Builder builder) {
    super(builder);
    this.replyEmails = builder.replyEmails;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether the reader gets an email when someone replies to their comments; empty when unset */
  public java.util.Optional<Boolean> getReplyEmails() { return java.util.Optional.ofNullable(replyEmails); }

  /** Builds {@link AuthorProfileUpdateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Boolean replyEmails;

    private Builder() {}

    /**
     * @param value whether the reader gets an email when someone replies to their comments, such as from your project's own notification settings; null unsets it
     * @return this builder
     */
    public Builder setReplyEmails(@Nullable Boolean value) { this.replyEmails = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AuthorProfileUpdateParams build() { return checkRequired(new AuthorProfileUpdateParams(this)); }
  }
}
