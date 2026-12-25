package com.calmlens.params;

import com.calmlens.models.DiscussionThreadStatus;
import com.calmlens.models.DiscussionThreadVisibility;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Options for {@code threads().list}: a page of a project's threads, newest first. */
public final class DiscussionThreadListParams extends ApiParams {
  private final @Nullable String cursor;
  private final @Nullable Integer pageSize;
  private final @Nullable DiscussionThreadStatus status;
  private final @Nullable String key;
  private final @Nullable List<String> keys;
  private final @Nullable String namespace;
  private final @Nullable DiscussionThreadVisibility visibility;
  private final @Nullable String memberId;

  private DiscussionThreadListParams(Builder builder) {
    super(builder);
    this.cursor = builder.cursor;
    this.pageSize = builder.pageSize;
    this.status = builder.status;
    this.key = builder.key;
    this.keys = builder.keys;
    this.namespace = builder.namespace;
    this.visibility = builder.visibility;
    this.memberId = builder.memberId;
  }

  /** @return the thread namespace, empty when unset */
  public java.util.Optional<String> getNamespace() { return java.util.Optional.ofNullable(namespace); }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the previous page's {@code nextCursor}; empty when unset */
  public java.util.Optional<String> getCursor() { return java.util.Optional.ofNullable(cursor); }

  /** @return items per page, 1 to 100 (default 50); empty when unset */
  public java.util.Optional<Integer> getPageSize() { return java.util.Optional.ofNullable(pageSize); }

  /** @return only threads with this status; empty when unset */
  public java.util.Optional<DiscussionThreadStatus> getStatus() { return java.util.Optional.ofNullable(status); }

  /** @return only the thread with this key; empty when unset */
  public java.util.Optional<String> getKey() { return java.util.Optional.ofNullable(key); }

  /** @return up to 50 page keys to look up; empty when unset */
  public java.util.Optional<List<String>> getKeys() { return java.util.Optional.ofNullable(keys); }

  /** @return only threads with this visibility; empty when unset */
  public java.util.Optional<DiscussionThreadVisibility> getVisibility() { return java.util.Optional.ofNullable(visibility); }

  /** @return only private threads with this author as a member; empty when unset */
  public java.util.Optional<String> getMemberId() { return java.util.Optional.ofNullable(memberId); }

  /** Builds {@link DiscussionThreadListParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String cursor;
    private @Nullable Integer pageSize;
    private @Nullable DiscussionThreadStatus status;
    private @Nullable String key;
    private @Nullable List<String> keys;
    private @Nullable String namespace;
    private @Nullable DiscussionThreadVisibility visibility;
    private @Nullable String memberId;

    private Builder() {}

    /** @param value the thread namespace @return this builder */
    public Builder setNamespace(@Nullable String value) { this.namespace = value; return this; }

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
     * @param value only threads with this status; null unsets it
     * @return this builder
     */
    public Builder setStatus(@Nullable DiscussionThreadStatus value) { this.status = value; return this; }

    /**
     * @param value only the thread with this key; null unsets it
     * @return this builder
     */
    public Builder setKey(@Nullable String value) { this.key = value; return this; }

    /**
     * @param value up to 50 page keys to look up; null unsets it
     * @return this builder
     */
    public Builder setKeys(@Nullable List<String> value) { this.keys = value == null ? null : Collections.unmodifiableList(new ArrayList<>(value)); return this; }

    /**
     * @param value only threads with this visibility; null unsets it
     * @return this builder
     */
    public Builder setVisibility(@Nullable DiscussionThreadVisibility value) { this.visibility = value; return this; }

    /**
     * @param value an author ID: only private threads with this author as a member; null unsets it
     * @return this builder
     */
    public Builder setMemberId(@Nullable String value) { this.memberId = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public DiscussionThreadListParams build() { return checkRequired(new DiscussionThreadListParams(this)); }
  }
}
