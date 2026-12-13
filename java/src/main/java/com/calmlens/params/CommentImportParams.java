package com.calmlens.params;

import com.calmlens.internal.Required;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Options for {@code projects().importComments}. */
public final class CommentImportParams extends ApiParams {
  @Required private final @Nullable List<CommentImportLineParams> comments;
  private final @Nullable Boolean classify;
  private final @Nullable Boolean update;

  private CommentImportParams(Builder builder) {
    super(builder);
    this.comments = builder.comments;
    this.classify = builder.classify;
    this.update = builder.update;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return up to 1,000 comments, parents before their replies; comments imported before are skipped, so a failed import can be sent again, or corrected with update; empty when unset */
  public java.util.Optional<List<CommentImportLineParams>> getComments() { return java.util.Optional.ofNullable(comments); }

  /** @return moderate each imported comment as an upload, billed as one; without it, imported comments keep their status; empty when unset */
  public java.util.Optional<Boolean> getClassify() { return java.util.Optional.ofNullable(classify); }

  /** @return correct comments imported before from their lines again rather than skip them; an import never brings back a comment that is down; empty when unset */
  public java.util.Optional<Boolean> getUpdate() { return java.util.Optional.ofNullable(update); }

  /** Builds {@link CommentImportParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable List<CommentImportLineParams> comments;
    private @Nullable Boolean classify;
    private @Nullable Boolean update;

    private Builder() {}

    /**
     * @param value up to 1,000 comments, parents before their replies; comments imported before are skipped, so a failed import can be sent again, or corrected with update
     * @return this builder
     */
    public Builder setComments(@Nullable List<CommentImportLineParams> value) { this.comments = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value moderate each imported comment as an upload, billed as one; without it, imported comments keep their status; null unsets it
     * @return this builder
     */
    public Builder setClassify(@Nullable Boolean value) { this.classify = value; return this; }

    /**
     * @param value correct comments imported before from their lines again rather than skip them; an import never brings back a comment that is down; null unsets it
     * @return this builder
     */
    public Builder setUpdate(@Nullable Boolean value) { this.update = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public CommentImportParams build() { return checkRequired(new CommentImportParams(this)); }
  }
}
