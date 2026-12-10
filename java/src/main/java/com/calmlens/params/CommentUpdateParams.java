package com.calmlens.params;

import com.calmlens.models.CommentModerationStatus;
import org.jspecify.annotations.Nullable;

/** Options for {@code comments().update}; unset options keep their value. Taking a comment down doesn't change its upload's decision or give its author a strike. */
public final class CommentUpdateParams extends ApiParams {
  private final @Nullable Boolean featured;
  private final @Nullable CommentModerationStatus status;

  private CommentUpdateParams(Builder builder) {
    super(builder);
    this.featured = builder.featured;
    this.status = builder.status;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether the comment is featured; empty when unset */
  public java.util.Optional<Boolean> getFeatured() { return java.util.Optional.ofNullable(featured); }

  /** @return {@code removed} takes the comment down; {@code published} restores one a moderator took down; empty when unset */
  public java.util.Optional<CommentModerationStatus> getStatus() { return java.util.Optional.ofNullable(status); }

  /** Builds {@link CommentUpdateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Boolean featured;
    private @Nullable CommentModerationStatus status;

    private Builder() {}

    /**
     * @param value whether the comment is featured; null unsets it
     * @return this builder
     */
    public Builder setFeatured(@Nullable Boolean value) { this.featured = value; return this; }

    /**
     * @param value {@code removed} takes the comment down; {@code published} restores one a moderator took down; null unsets it
     * @return this builder
     */
    public Builder setStatus(@Nullable CommentModerationStatus value) { this.status = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public CommentUpdateParams build() { return checkRequired(new CommentUpdateParams(this)); }
  }
}
