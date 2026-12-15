package com.calmlens.params;

import com.calmlens.models.DiscussionPostModerationStatus;
import org.jspecify.annotations.Nullable;

/** Options for {@code posts().update}; unset options keep their value. Taking a post down doesn't change its upload's decision or give its author a strike. */
public final class DiscussionPostUpdateParams extends ApiParams {
  private final @Nullable Boolean featured;
  private final @Nullable DiscussionPostModerationStatus status;
  private final @Nullable Integer revision;

  private DiscussionPostUpdateParams(Builder builder) {
    super(builder);
    this.featured = builder.featured;
    this.status = builder.status;
    this.revision = builder.revision;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether the post is featured; empty when unset */
  public java.util.Optional<Boolean> getFeatured() { return java.util.Optional.ofNullable(featured); }

  /** @return {@code removed} takes the post down; {@code published} restores one a moderator took down; empty when unset */
  public java.util.Optional<DiscussionPostModerationStatus> getStatus() { return java.util.Optional.ofNullable(status); }

  /** @return the post's {@code revision} you last read; empty when unset */
  public java.util.Optional<Integer> getRevision() { return java.util.Optional.ofNullable(revision); }

  /** Builds {@link DiscussionPostUpdateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Boolean featured;
    private @Nullable DiscussionPostModerationStatus status;
    private @Nullable Integer revision;

    private Builder() {}

    /**
     * @param value whether the post is featured; null unsets it
     * @return this builder
     */
    public Builder setFeatured(@Nullable Boolean value) { this.featured = value; return this; }

    /**
     * @param value {@code removed} takes the post down; {@code published} restores one a moderator took down; null unsets it
     * @return this builder
     */
    public Builder setStatus(@Nullable DiscussionPostModerationStatus value) { this.status = value; return this; }

    /**
     * @param value the post's {@code revision} you last read, so the update is refused with {@code post/changed} if the post changed since; null unsets it
     * @return this builder
     */
    public Builder setRevision(@Nullable Integer value) { this.revision = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public DiscussionPostUpdateParams build() { return checkRequired(new DiscussionPostUpdateParams(this)); }
  }
}
