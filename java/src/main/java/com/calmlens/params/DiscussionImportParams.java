package com.calmlens.params;

import com.calmlens.internal.Required;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Options for {@code projects().importDiscussions}. */
public final class DiscussionImportParams extends ApiParams {
  @Required private final @Nullable List<DiscussionImportLineParams> posts;
  private final @Nullable Boolean classify;
  private final @Nullable Boolean update;

  private DiscussionImportParams(Builder builder) {
    super(builder);
    this.posts = builder.posts;
    this.classify = builder.classify;
    this.update = builder.update;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return up to 1,000 posts, parents before their replies; posts imported before are skipped, so a failed import can be sent again, or corrected with update; empty when unset */
  public java.util.Optional<List<DiscussionImportLineParams>> getPosts() { return java.util.Optional.ofNullable(posts); }

  /** @return moderate each imported post as an upload, billed as one; without it, imported posts keep their status; empty when unset */
  public java.util.Optional<Boolean> getClassify() { return java.util.Optional.ofNullable(classify); }

  /** @return correct posts imported before from their lines again rather than skip them; an import never brings back a post that is down; empty when unset */
  public java.util.Optional<Boolean> getUpdate() { return java.util.Optional.ofNullable(update); }

  /** Builds {@link DiscussionImportParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable List<DiscussionImportLineParams> posts;
    private @Nullable Boolean classify;
    private @Nullable Boolean update;

    private Builder() {}

    /**
     * @param value up to 1,000 posts, parents before their replies; posts imported before are skipped, so a failed import can be sent again, or corrected with update
     * @return this builder
     */
    public Builder setPosts(@Nullable List<DiscussionImportLineParams> value) { this.posts = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value moderate each imported post as an upload, billed as one; without it, imported posts keep their status; null unsets it
     * @return this builder
     */
    public Builder setClassify(@Nullable Boolean value) { this.classify = value; return this; }

    /**
     * @param value correct posts imported before from their lines again rather than skip them; an import never brings back a post that is down; null unsets it
     * @return this builder
     */
    public Builder setUpdate(@Nullable Boolean value) { this.update = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public DiscussionImportParams build() { return checkRequired(new DiscussionImportParams(this)); }
  }
}
