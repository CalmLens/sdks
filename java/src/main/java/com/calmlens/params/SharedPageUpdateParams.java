package com.calmlens.params;

import com.calmlens.internal.Json.PatchEpochMillis;
import com.calmlens.internal.Patch;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Options for {@code sharedPages().update}; unset options keep their value. */
public final class SharedPageUpdateParams extends ApiParams {
  private final @Nullable List<SharedPageSectionParams> sections;
  private final @Nullable Patch<SharedPageCollectionParams> collect;
  private final @Nullable Patch<String> title;
  private final @Nullable Patch<String> message;
  private final @Nullable Patch<String> slug;
  private final @Nullable Patch<String> coverAssetId;
  private final @Nullable Boolean allowDownload;
  private final @Nullable Patch<Integer> maxDownloads;
  private final @Nullable Boolean notifyCreator;
  private final @Nullable Boolean excludeAiSafetyFlagged;
  private final @Nullable Patch<List<String>> allowedEmails;
  private final @Nullable Boolean allowAccessRequests;
  private final @Nullable Patch<String> password;
  @JsonAdapter(value = PatchEpochMillis.class, nullSafe = false) private final @Nullable Patch<Instant> expiresAt;

  private SharedPageUpdateParams(Builder builder) {
    super(builder);
    this.sections = builder.sections;
    this.collect = builder.collect;
    this.title = builder.title;
    this.message = builder.message;
    this.slug = builder.slug;
    this.coverAssetId = builder.coverAssetId;
    this.allowDownload = builder.allowDownload;
    this.maxDownloads = builder.maxDownloads;
    this.notifyCreator = builder.notifyCreator;
    this.excludeAiSafetyFlagged = builder.excludeAiSafetyFlagged;
    this.allowedEmails = builder.allowedEmails;
    this.allowAccessRequests = builder.allowAccessRequests;
    this.password = builder.password;
    this.expiresAt = builder.expiresAt;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return what the page shows, replacing every section it has; empty when unset */
  public java.util.Optional<List<SharedPageSectionParams>> getSections() { return java.util.Optional.ofNullable(sections); }

  /** @return where to put the files visitors send; they stay private, unless they go into a folder the page shows: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<SharedPageCollectionParams> getCollect() { return java.util.Optional.ofNullable(collect == null ? null : collect.get()); }

  /** @return the page's heading, up to 120 characters: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getTitle() { return java.util.Optional.ofNullable(title == null ? null : title.get()); }

  /** @return the message shown under the heading, up to 1,000 characters: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getMessage() { return java.util.Optional.ofNullable(message == null ? null : message.get()); }

  /** @return a readable end for the page's address, such as {@code press-kit}; the page stops opening at the old one: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getSlug() { return java.util.Optional.ofNullable(slug == null ? null : slug.get()); }

  /** @return an image of the project's to show across the top of the page: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getCoverAssetId() { return java.util.Optional.ofNullable(coverAssetId == null ? null : coverAssetId.get()); }

  /** @return whether visitors can download the uploaded files; empty when unset */
  public java.util.Optional<Boolean> getAllowDownload() { return java.util.Optional.ofNullable(allowDownload); }

  /** @return how many downloads the page allows, 1 to 1,000,000, counting those already made: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getMaxDownloads() { return java.util.Optional.ofNullable(maxDownloads == null ? null : maxDownloads.get()); }

  /** @return whether to email the page's creator; stays false for a page created with an API key; empty when unset */
  public java.util.Optional<Boolean> getNotifyCreator() { return java.util.Optional.ofNullable(notifyCreator); }

  /** @return whether to leave out files flagged for the {@code ai-safety} category, for pages an AI will read; empty when unset */
  public java.util.Optional<Boolean> getExcludeAiSafetyFlagged() { return java.util.Optional.ofNullable(excludeAiSafetyFlagged); }

  /** @return who can open the page: up to 500 email addresses, and domains such as {@code @example.com}, replacing the whole list: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<List<String>> getAllowedEmails() { return java.util.Optional.ofNullable(allowedEmails == null ? null : allowedEmails.get()); }

  /** @return whether someone not in {@code allowedEmails} can ask for access; empty when unset */
  public java.util.Optional<Boolean> getAllowAccessRequests() { return java.util.Optional.ofNullable(allowAccessRequests); }

  /** @return a new password the page asks for, of 6 to 128 characters: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getPassword() { return java.util.Optional.ofNullable(password == null ? null : password.get()); }

  /** @return when the page stops opening, a future time: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Instant> getExpiresAt() { return java.util.Optional.ofNullable(expiresAt == null ? null : expiresAt.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("collect") && collect != null && collect.isClear())
        || (name.equals("title") && title != null && title.isClear())
        || (name.equals("message") && message != null && message.isClear())
        || (name.equals("slug") && slug != null && slug.isClear())
        || (name.equals("coverAssetId") && coverAssetId != null && coverAssetId.isClear())
        || (name.equals("maxDownloads") && maxDownloads != null && maxDownloads.isClear())
        || (name.equals("allowedEmails") && allowedEmails != null && allowedEmails.isClear())
        || (name.equals("password") && password != null && password.isClear())
        || (name.equals("expiresAt") && expiresAt != null && expiresAt.isClear());
  }

  /** Builds {@link SharedPageUpdateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable List<SharedPageSectionParams> sections;
    private @Nullable Patch<SharedPageCollectionParams> collect;
    private @Nullable Patch<String> title;
    private @Nullable Patch<String> message;
    private @Nullable Patch<String> slug;
    private @Nullable Patch<String> coverAssetId;
    private @Nullable Boolean allowDownload;
    private @Nullable Patch<Integer> maxDownloads;
    private @Nullable Boolean notifyCreator;
    private @Nullable Boolean excludeAiSafetyFlagged;
    private @Nullable Patch<List<String>> allowedEmails;
    private @Nullable Boolean allowAccessRequests;
    private @Nullable Patch<String> password;
    private @Nullable Patch<Instant> expiresAt;

    private Builder() {}

    /**
     * @param value what the page shows, replacing every section it has; null unsets it
     * @return this builder
     */
    public Builder setSections(@Nullable List<SharedPageSectionParams> value) { this.sections = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value where to put the files visitors send; they stay private, unless they go into a folder the page shows; null unsets it
     * @return this builder
     */
    public Builder setCollect(@Nullable SharedPageCollectionParams value) { this.collect = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for collect: the page stops collecting files; files already sent stay in the project.
     *
     * @return this builder
     */
    public Builder clearCollect() { this.collect = Patch.clear(); return this; }

    /**
     * @param value the page's heading, up to 120 characters; null unsets it
     * @return this builder
     */
    public Builder setTitle(@Nullable String value) { this.title = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for title: no heading.
     *
     * @return this builder
     */
    public Builder clearTitle() { this.title = Patch.clear(); return this; }

    /**
     * @param value the message shown under the heading, up to 1,000 characters; null unsets it
     * @return this builder
     */
    public Builder setMessage(@Nullable String value) { this.message = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for message: no message.
     *
     * @return this builder
     */
    public Builder clearMessage() { this.message = Patch.clear(); return this; }

    /**
     * @param value a readable end for the page's address, such as {@code press-kit}; the page stops opening at the old one; null unsets it
     * @return this builder
     */
    public Builder setSlug(@Nullable String value) { this.slug = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for slug: the page goes back to its random address.
     *
     * @return this builder
     */
    public Builder clearSlug() { this.slug = Patch.clear(); return this; }

    /**
     * @param value an image of the project's to show across the top of the page; null unsets it
     * @return this builder
     */
    public Builder setCoverAssetId(@Nullable String value) { this.coverAssetId = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for coverAssetId: no cover image.
     *
     * @return this builder
     */
    public Builder clearCoverAssetId() { this.coverAssetId = Patch.clear(); return this; }

    /**
     * @param value whether visitors can download the uploaded files; null unsets it
     * @return this builder
     */
    public Builder setAllowDownload(@Nullable Boolean value) { this.allowDownload = value; return this; }

    /**
     * @param value how many downloads the page allows, 1 to 1,000,000, counting those already made; null unsets it
     * @return this builder
     */
    public Builder setMaxDownloads(@Nullable Integer value) { this.maxDownloads = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for maxDownloads: no download limit.
     *
     * @return this builder
     */
    public Builder clearMaxDownloads() { this.maxDownloads = Patch.clear(); return this; }

    /**
     * @param value whether to email the page's creator; stays false for a page created with an API key; null unsets it
     * @return this builder
     */
    public Builder setNotifyCreator(@Nullable Boolean value) { this.notifyCreator = value; return this; }

    /**
     * @param value whether to leave out files flagged for the {@code ai-safety} category, for pages an AI will read; null unsets it
     * @return this builder
     */
    public Builder setExcludeAiSafetyFlagged(@Nullable Boolean value) { this.excludeAiSafetyFlagged = value; return this; }

    /**
     * @param value who can open the page: up to 500 email addresses, and domains such as {@code @example.com}, replacing the whole list; null unsets it
     * @return this builder
     */
    public Builder setAllowedEmails(@Nullable List<String> value) { this.allowedEmails = value == null ? null : Patch.value(java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value))); return this; }

    /**
     * Sends null for allowedEmails: anyone with the link can open the page.
     *
     * @return this builder
     */
    public Builder clearAllowedEmails() { this.allowedEmails = Patch.clear(); return this; }

    /**
     * @param value whether someone not in {@code allowedEmails} can ask for access; null unsets it
     * @return this builder
     */
    public Builder setAllowAccessRequests(@Nullable Boolean value) { this.allowAccessRequests = value; return this; }

    /**
     * @param value a new password the page asks for, of 6 to 128 characters; null unsets it
     * @return this builder
     */
    public Builder setPassword(@Nullable String value) { this.password = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for password: the page stops asking for a password.
     *
     * @return this builder
     */
    public Builder clearPassword() { this.password = Patch.clear(); return this; }

    /**
     * @param value when the page stops opening, a future time; null unsets it
     * @return this builder
     */
    public Builder setExpiresAt(@Nullable Instant value) { this.expiresAt = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for expiresAt: the page opens until it is deleted.
     *
     * @return this builder
     */
    public Builder clearExpiresAt() { this.expiresAt = Patch.clear(); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public SharedPageUpdateParams build() { return checkRequired(new SharedPageUpdateParams(this)); }
  }
}
