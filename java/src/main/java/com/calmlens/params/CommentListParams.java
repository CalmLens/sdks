package com.calmlens.params;

import com.calmlens.models.CommentStatus;
import org.jspecify.annotations.Nullable;

/** Options for {@code comments().list}: a page of a project's comments in any status, newest first. */
public final class CommentListParams extends ApiParams {
  private final @Nullable String cursor;
  private final @Nullable Integer pageSize;
  private final @Nullable String threadId;
  private final @Nullable String authorId;
  private final @Nullable CommentStatus status;

  private CommentListParams(Builder builder) {
    super(builder);
    this.cursor = builder.cursor;
    this.pageSize = builder.pageSize;
    this.threadId = builder.threadId;
    this.authorId = builder.authorId;
    this.status = builder.status;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the previous page's {@code nextCursor}; empty when unset */
  public java.util.Optional<String> getCursor() { return java.util.Optional.ofNullable(cursor); }

  /** @return items per page, 1 to 100 (default 50); empty when unset */
  public java.util.Optional<Integer> getPageSize() { return java.util.Optional.ofNullable(pageSize); }

  /** @return only comments in this thread; empty when unset */
  public java.util.Optional<String> getThreadId() { return java.util.Optional.ofNullable(threadId); }

  /** @return only comments by this author, a reader's {@code cmtr_} ID; empty when unset */
  public java.util.Optional<String> getAuthorId() { return java.util.Optional.ofNullable(authorId); }

  /** @return only comments with this status; empty when unset */
  public java.util.Optional<CommentStatus> getStatus() { return java.util.Optional.ofNullable(status); }

  /** Builds {@link CommentListParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String cursor;
    private @Nullable Integer pageSize;
    private @Nullable String threadId;
    private @Nullable String authorId;
    private @Nullable CommentStatus status;

    private Builder() {}

    /**
     * @param value the previous page's {@code nextCursor}; null unsets it
     * @return this builder
     */
    public Builder setCursor(@Nullable String value) { this.cursor = value; return this; }

    /**
     * @param value items per page, 1 to 100 (default 50); null unsets it
     * @return this builder
     */
    public Builder setPageSize(@Nullable Integer value) { this.pageSize = value; return this; }

    /**
     * @param value only comments in this thread; null unsets it
     * @return this builder
     */
    public Builder setThreadId(@Nullable String value) { this.threadId = value; return this; }

    /**
     * @param value only comments by this author, a reader's {@code cmtr_} ID; null unsets it
     * @return this builder
     */
    public Builder setAuthorId(@Nullable String value) { this.authorId = value; return this; }

    /**
     * @param value only comments with this status; null unsets it
     * @return this builder
     */
    public Builder setStatus(@Nullable CommentStatus value) { this.status = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public CommentListParams build() { return checkRequired(new CommentListParams(this)); }
  }
}
