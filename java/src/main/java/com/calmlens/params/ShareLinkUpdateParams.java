package com.calmlens.params;

import com.calmlens.internal.Json.PatchEpochMillis;
import com.calmlens.internal.Patch;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import org.jspecify.annotations.Nullable;

/** Options for {@code shareLinks().update}; unset options keep their value. */
public final class ShareLinkUpdateParams extends ApiParams {
  private final @Nullable Patch<String> title;
  private final @Nullable Patch<String> message;
  private final @Nullable Boolean allowDownload;
  private final @Nullable Patch<Integer> maxDownloads;
  private final @Nullable Boolean notifyCreator;
  private final @Nullable Boolean excludeAiSafetyFlagged;
  private final @Nullable Patch<String> password;
  @JsonAdapter(value = PatchEpochMillis.class, nullSafe = false) private final @Nullable Patch<Instant> expiresAt;

  private ShareLinkUpdateParams(Builder builder) {
    super(builder);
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

  /** @return the page's heading, up to 120 characters: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getTitle() { return java.util.Optional.ofNullable(title == null ? null : title.get()); }

  /** @return the message shown under the heading, up to 1,000 characters: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getMessage() { return java.util.Optional.ofNullable(message == null ? null : message.get()); }

  /** @return whether visitors can download the uploaded files; empty when unset */
  public java.util.Optional<Boolean> getAllowDownload() { return java.util.Optional.ofNullable(allowDownload); }

  /** @return how many downloads the link allows, 1 to 1,000,000, counting those already made: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getMaxDownloads() { return java.util.Optional.ofNullable(maxDownloads == null ? null : maxDownloads.get()); }

  /** @return whether to email the link's creator; stays false for a link created with an API key; empty when unset */
  public java.util.Optional<Boolean> getNotifyCreator() { return java.util.Optional.ofNullable(notifyCreator); }

  /** @return whether to leave out files flagged for the {@code ai-safety} category; empty when unset */
  public java.util.Optional<Boolean> getExcludeAiSafetyFlagged() { return java.util.Optional.ofNullable(excludeAiSafetyFlagged); }

  /** @return the password the page asks for, of 6 to 128 characters: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getPassword() { return java.util.Optional.ofNullable(password == null ? null : password.get()); }

  /** @return when the link stops opening, a future time: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Instant> getExpiresAt() { return java.util.Optional.ofNullable(expiresAt == null ? null : expiresAt.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("title") && title != null && title.isClear())
        || (name.equals("message") && message != null && message.isClear())
        || (name.equals("maxDownloads") && maxDownloads != null && maxDownloads.isClear())
        || (name.equals("password") && password != null && password.isClear())
        || (name.equals("expiresAt") && expiresAt != null && expiresAt.isClear());
  }

  /** Builds {@link ShareLinkUpdateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<String> title;
    private @Nullable Patch<String> message;
    private @Nullable Boolean allowDownload;
    private @Nullable Patch<Integer> maxDownloads;
    private @Nullable Boolean notifyCreator;
    private @Nullable Boolean excludeAiSafetyFlagged;
    private @Nullable Patch<String> password;
    private @Nullable Patch<Instant> expiresAt;

    private Builder() {}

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
     * @param value whether visitors can download the uploaded files; null unsets it
     * @return this builder
     */
    public Builder setAllowDownload(@Nullable Boolean value) { this.allowDownload = value; return this; }

    /**
     * @param value how many downloads the link allows, 1 to 1,000,000, counting those already made; null unsets it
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
     * @param value whether to email the link's creator; stays false for a link created with an API key; null unsets it
     * @return this builder
     */
    public Builder setNotifyCreator(@Nullable Boolean value) { this.notifyCreator = value; return this; }

    /**
     * @param value whether to leave out files flagged for the {@code ai-safety} category; null unsets it
     * @return this builder
     */
    public Builder setExcludeAiSafetyFlagged(@Nullable Boolean value) { this.excludeAiSafetyFlagged = value; return this; }

    /**
     * @param value the password the page asks for, of 6 to 128 characters; null unsets it
     * @return this builder
     */
    public Builder setPassword(@Nullable String value) { this.password = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for password: no password.
     *
     * @return this builder
     */
    public Builder clearPassword() { this.password = Patch.clear(); return this; }

    /**
     * @param value when the link stops opening, a future time; null unsets it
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
    public ShareLinkUpdateParams build() { return checkRequired(new ShareLinkUpdateParams(this)); }
  }
}
