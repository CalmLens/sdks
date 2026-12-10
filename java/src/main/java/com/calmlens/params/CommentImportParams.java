package com.calmlens.params;

import com.calmlens.internal.Required;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Options for {@code sites().importComments}. */
public final class CommentImportParams extends ApiParams {
  @Required private final @Nullable List<CommentImportLineParams> comments;
  private final @Nullable Boolean classify;

  private CommentImportParams(Builder builder) {
    super(builder);
    this.comments = builder.comments;
    this.classify = builder.classify;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return up to 1,000 comments, parents before their replies; comments imported before are skipped, so a failed import can be sent again; empty when unset */
  public java.util.Optional<List<CommentImportLineParams>> getComments() { return java.util.Optional.ofNullable(comments); }

  /** @return moderate each imported comment as an upload, billed as one; without it, imported comments keep their status; empty when unset */
  public java.util.Optional<Boolean> getClassify() { return java.util.Optional.ofNullable(classify); }

  /** Builds {@link CommentImportParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable List<CommentImportLineParams> comments;
    private @Nullable Boolean classify;

    private Builder() {}

    /**
     * @param value up to 1,000 comments, parents before their replies; comments imported before are skipped, so a failed import can be sent again
     * @return this builder
     */
    public Builder setComments(@Nullable List<CommentImportLineParams> value) { this.comments = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value moderate each imported comment as an upload, billed as one; without it, imported comments keep their status; null unsets it
     * @return this builder
     */
    public Builder setClassify(@Nullable Boolean value) { this.classify = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public CommentImportParams build() { return checkRequired(new CommentImportParams(this)); }
  }
}
