package com.calmlens.params;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.DiscussionImportStatus;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** A post to import, with its thread and author. */
public final class DiscussionImportLineParams extends ApiParams {
  @Required private final @Nullable String id;
  private final @Nullable Patch<String> parentId;
  @Required private final @Nullable DiscussionImportThreadParams thread;
  @Required private final @Nullable DiscussionImportAuthorParams author;
  @Required private final @Nullable String body;
  private final @Nullable Patch<String> title;
  private final @Nullable Integer rating;
  private final @Nullable Boolean verified;
  private final @Nullable List<DiscussionImportAttachmentParams> attachments;
  @Required @JsonAdapter(EpochMillis.class) private final @Nullable Instant createdAt;
  private final @Nullable DiscussionImportStatus status;

  private DiscussionImportLineParams(Builder builder) {
    super(builder);
    this.id = builder.id;
    this.parentId = builder.parentId;
    this.thread = builder.thread;
    this.author = builder.author;
    this.body = builder.body;
    this.title = builder.title;
    this.rating = builder.rating;
    this.verified = builder.verified;
    this.attachments = builder.attachments;
    this.createdAt = builder.createdAt;
    this.status = builder.status;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the post's ID in the source system, 1 to 256 characters; empty when unset */
  public java.util.Optional<String> getId() { return java.util.Optional.ofNullable(id); }

  /** @return the source ID of the post it replies to, imported before it: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getParentId() { return java.util.Optional.ofNullable(parentId == null ? null : parentId.get()); }

  /** @return the post's thread; empty when unset */
  public java.util.Optional<DiscussionImportThreadParams> getThread() { return java.util.Optional.ofNullable(thread); }

  /** @return the post's author; empty when unset */
  public java.util.Optional<DiscussionImportAuthorParams> getAuthor() { return java.util.Optional.ofNullable(author); }

  /** @return the text, up to 5,000 characters; empty when unset */
  public java.util.Optional<String> getBody() { return java.util.Optional.ofNullable(body); }

  /** @return optional review headline (1 to 140 characters); empty when unset or cleared */
  public java.util.Optional<String> getTitle() { return java.util.Optional.ofNullable(title == null ? null : title.get()); }

  /** @return optional star rating (1 to 5); empty when unset */
  public java.util.Optional<Integer> getRating() { return java.util.Optional.ofNullable(rating); }

  /** @return whether the author is verified for this review; empty when unset */
  public java.util.Optional<Boolean> getVerified() { return java.util.Optional.ofNullable(verified); }

  /** @return up to 4 pictures or videos, fetched from their URLs and moderated with the post as one bundle; empty when unset */
  public java.util.Optional<List<DiscussionImportAttachmentParams>> getAttachments() { return java.util.Optional.ofNullable(attachments); }

  /** @return when it was posted; empty when unset */
  public java.util.Optional<Instant> getCreatedAt() { return java.util.Optional.ofNullable(createdAt); }

  /** @return its status in the source system (default {@code published}); empty when unset */
  public java.util.Optional<DiscussionImportStatus> getStatus() { return java.util.Optional.ofNullable(status); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("parentId") && parentId != null && parentId.isClear())
        || (name.equals("title") && title != null && title.isClear());
  }

  /** Builds {@link DiscussionImportLineParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String id;
    private @Nullable Patch<String> parentId;
    private @Nullable DiscussionImportThreadParams thread;
    private @Nullable DiscussionImportAuthorParams author;
    private @Nullable String body;
    private @Nullable Patch<String> title;
    private @Nullable Integer rating;
    private @Nullable Boolean verified;
    private @Nullable List<DiscussionImportAttachmentParams> attachments;
    private @Nullable Instant createdAt;
    private @Nullable DiscussionImportStatus status;

    private Builder() {}

    /**
     * @param value the post's ID in the source system, 1 to 256 characters
     * @return this builder
     */
    public Builder setId(@Nullable String value) { this.id = value; return this; }

    /**
     * @param value the source ID of the post it replies to, imported before it; null unsets it
     * @return this builder
     */
    public Builder setParentId(@Nullable String value) { this.parentId = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for parentId: a top-level post.
     *
     * @return this builder
     */
    public Builder clearParentId() { this.parentId = Patch.clear(); return this; }

    /**
     * @param value the post's thread
     * @return this builder
     */
    public Builder setThread(@Nullable DiscussionImportThreadParams value) { this.thread = value; return this; }

    /**
     * @param value the post's author
     * @return this builder
     */
    public Builder setAuthor(@Nullable DiscussionImportAuthorParams value) { this.author = value; return this; }

    /**
     * @param value the text, up to 5,000 characters
     * @return this builder
     */
    public Builder setBody(@Nullable String value) { this.body = value; return this; }

    /**
     * @param value optional review headline (1 to 140 characters); null unsets it
     * @return this builder
     */
    public Builder setTitle(@Nullable String value) { this.title = value == null ? null : Patch.value(value); return this; }

    /** Sends null for title. @return this builder */
    public Builder clearTitle() { this.title = Patch.clear(); return this; }

    /**
     * @param value optional star rating (1 to 5); null unsets it
     * @return this builder
     */
    public Builder setRating(@Nullable Integer value) { this.rating = value; return this; }

    /**
     * @param value marks the author as verified for this review; null unsets it
     * @return this builder
     */
    public Builder setVerified(@Nullable Boolean value) { this.verified = value; return this; }

    /**
     * @param value up to 4 pictures or videos, fetched from their URLs and moderated with the post as one bundle; null unsets it
     * @return this builder
     */
    public Builder setAttachments(@Nullable List<DiscussionImportAttachmentParams> value) { this.attachments = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value when it was posted
     * @return this builder
     */
    public Builder setCreatedAt(@Nullable Instant value) { this.createdAt = value; return this; }

    /**
     * @param value its status in the source system (default {@code published}); null unsets it
     * @return this builder
     */
    public Builder setStatus(@Nullable DiscussionImportStatus value) { this.status = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public DiscussionImportLineParams build() { return checkRequired(new DiscussionImportLineParams(this)); }
  }
}
