package com.calmlens.params;

import com.calmlens.internal.Json.PatchEpochMillis;
import com.calmlens.internal.Patch;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * Options for {@code shareLinks().create}: a folder or up to 100 assets to share, one of the two. The
 * link opens for seven days unless {@code expiresAt} says otherwise.
 */
public final class ShareLinkCreateParams extends ApiParams {
  private final @Nullable String folderId;
  private final @Nullable Boolean includeSubfolders;
  private final @Nullable List<String> assetIds;
  private final @Nullable String title;
  private final @Nullable String message;
  private final @Nullable Boolean allowDownload;
  private final @Nullable Patch<Integer> maxDownloads;
  private final @Nullable Boolean notifyCreator;
  private final @Nullable Boolean excludeAiSafetyFlagged;
  private final @Nullable String password;
  @JsonAdapter(value = PatchEpochMillis.class, nullSafe = false) private final @Nullable Patch<Instant> expiresAt;

  private ShareLinkCreateParams(Builder builder) {
    super(builder);
    this.folderId = builder.folderId;
    this.includeSubfolders = builder.includeSubfolders;
    this.assetIds = builder.assetIds;
    this.title = builder.title;
    this.message = builder.message;
    this.allowDownload = builder.allowDownload;
    this.maxDownloads = builder.maxDownloads;
    this.notifyCreator = builder.notifyCreator;
    this.excludeAiSafetyFlagged = builder.excludeAiSafetyFlagged;
    this.password = builder.password;
    this.expiresAt = builder.expiresAt;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the folder to share, including files added to it later; empty when unset */
  public java.util.Optional<String> getFolderId() { return java.util.Optional.ofNullable(folderId); }

  /** @return whether the folder's subfolders open too (default true); empty when unset */
  public java.util.Optional<Boolean> getIncludeSubfolders() { return java.util.Optional.ofNullable(includeSubfolders); }

  /** @return 1 to 100 asset IDs to share; empty when unset */
  public java.util.Optional<List<String>> getAssetIds() { return java.util.Optional.ofNullable(assetIds); }

  /** @return the page's heading, up to 120 characters; empty when unset */
  public java.util.Optional<String> getTitle() { return java.util.Optional.ofNullable(title); }

  /** @return a message shown under the heading, up to 1,000 characters; empty when unset */
  public java.util.Optional<String> getMessage() { return java.util.Optional.ofNullable(message); }

  /** @return whether visitors can download the uploaded files (default true); empty when unset */
  public java.util.Optional<Boolean> getAllowDownload() { return java.util.Optional.ofNullable(allowDownload); }

  /** @return how many downloads the link allows, 1 to 1,000,000 (default no limit): empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getMaxDownloads() { return java.util.Optional.ofNullable(maxDownloads == null ? null : maxDownloads.get()); }

  /** @return ignored with an API key, which has nobody to email; empty when unset */
  public java.util.Optional<Boolean> getNotifyCreator() { return java.util.Optional.ofNullable(notifyCreator); }

  /** @return whether to leave out files flagged for the {@code ai-safety} category, for pages an AI will read; empty when unset */
  public java.util.Optional<Boolean> getExcludeAiSafetyFlagged() { return java.util.Optional.ofNullable(excludeAiSafetyFlagged); }

  /** @return a password the page asks for, of 6 to 128 characters; empty when unset */
  public java.util.Optional<String> getPassword() { return java.util.Optional.ofNullable(password); }

  /** @return when the link stops opening, a future time (default seven days from now): empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Instant> getExpiresAt() { return java.util.Optional.ofNullable(expiresAt == null ? null : expiresAt.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("maxDownloads") && maxDownloads != null && maxDownloads.isClear())
        || (name.equals("expiresAt") && expiresAt != null && expiresAt.isClear());
  }

  /** Builds {@link ShareLinkCreateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String folderId;
    private @Nullable Boolean includeSubfolders;
    private @Nullable List<String> assetIds;
    private @Nullable String title;
    private @Nullable String message;
    private @Nullable Boolean allowDownload;
    private @Nullable Patch<Integer> maxDownloads;
    private @Nullable Boolean notifyCreator;
    private @Nullable Boolean excludeAiSafetyFlagged;
    private @Nullable String password;
    private @Nullable Patch<Instant> expiresAt;

    private Builder() {}

    /**
     * @param value the folder to share, including files added to it later; null unsets it
     * @return this builder
     */
    public Builder setFolderId(@Nullable String value) { this.folderId = value; return this; }

    /**
     * @param value whether the folder's subfolders open too (default true); null unsets it
     * @return this builder
     */
    public Builder setIncludeSubfolders(@Nullable Boolean value) { this.includeSubfolders = value; return this; }

    /**
     * @param value 1 to 100 asset IDs to share; null unsets it
     * @return this builder
     */
    public Builder setAssetIds(@Nullable List<String> value) { this.assetIds = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value the page's heading, up to 120 characters; null unsets it
     * @return this builder
     */
    public Builder setTitle(@Nullable String value) { this.title = value; return this; }

    /**
     * @param value a message shown under the heading, up to 1,000 characters; null unsets it
     * @return this builder
     */
    public Builder setMessage(@Nullable String value) { this.message = value; return this; }

    /**
     * @param value whether visitors can download the uploaded files (default true); null unsets it
     * @return this builder
     */
    public Builder setAllowDownload(@Nullable Boolean value) { this.allowDownload = value; return this; }

    /**
     * @param value how many downloads the link allows, 1 to 1,000,000 (default no limit); null unsets it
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
     * @param value ignored with an API key, which has nobody to email; null unsets it
     * @return this builder
     */
    public Builder setNotifyCreator(@Nullable Boolean value) { this.notifyCreator = value; return this; }

    /**
     * @param value whether to leave out files flagged for the {@code ai-safety} category, for pages an AI will read; null unsets it
     * @return this builder
     */
    public Builder setExcludeAiSafetyFlagged(@Nullable Boolean value) { this.excludeAiSafetyFlagged = value; return this; }

    /**
     * @param value a password the page asks for, of 6 to 128 characters; null unsets it
     * @return this builder
     */
    public Builder setPassword(@Nullable String value) { this.password = value; return this; }

    /**
     * @param value when the link stops opening, a future time (default seven days from now); null unsets it
     * @return this builder
     */
    public Builder setExpiresAt(@Nullable Instant value) { this.expiresAt = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for expiresAt: the link opens until it is deleted.
     *
     * @return this builder
     */
    public Builder clearExpiresAt() { this.expiresAt = Patch.clear(); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public ShareLinkCreateParams build() { return checkRequired(new ShareLinkCreateParams(this)); }
  }
}
