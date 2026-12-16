package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.ProjectHumanCheck;
import com.calmlens.models.StreamMaxResolution;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** A project's settings. */
public final class ProjectSettingsParams extends ApiParams {
  private final @Nullable Boolean retainContent;
  private final @Nullable Boolean blockUnmoderatedAssets;
  private final @Nullable Integer trashRetentionDays;
  private final @Nullable Boolean storeSensitiveMetadata;
  private final @Nullable Boolean streamingEnabled;
  private final @Nullable StreamMaxResolution streamingMaxResolution;
  private final @Nullable Boolean autoTaggingEnabled;
  private final @Nullable Boolean aiMediaSearchEnabled;
  private final @Nullable Patch<RemoteUrlRuleParams> remoteUrlRule;
  private final @Nullable HumanReviewSettingsParams humanReview;
  private final @Nullable AuthorRulesParams authorRules;
  private final @Nullable AuthorSignalRulesParams authorSignals;
  private final @Nullable List<String> origins;
  private final @Nullable Patch<String> defaultFolderId;
  private final @Nullable ProjectHumanCheck humanCheck;
  private final @Nullable Boolean nativeApps;
  private final @Nullable Boolean allowUploadsFromAnyOrigin;
  private final @Nullable DiscussionSettingsParams discussions;
  private final @Nullable SiteThemeParams theme;

  private ProjectSettingsParams(Builder builder) {
    super(builder);
    this.retainContent = builder.retainContent;
    this.blockUnmoderatedAssets = builder.blockUnmoderatedAssets;
    this.trashRetentionDays = builder.trashRetentionDays;
    this.storeSensitiveMetadata = builder.storeSensitiveMetadata;
    this.streamingEnabled = builder.streamingEnabled;
    this.streamingMaxResolution = builder.streamingMaxResolution;
    this.autoTaggingEnabled = builder.autoTaggingEnabled;
    this.aiMediaSearchEnabled = builder.aiMediaSearchEnabled;
    this.remoteUrlRule = builder.remoteUrlRule;
    this.humanReview = builder.humanReview;
    this.authorRules = builder.authorRules;
    this.authorSignals = builder.authorSignals;
    this.origins = builder.origins;
    this.defaultFolderId = builder.defaultFolderId;
    this.humanCheck = builder.humanCheck;
    this.nativeApps = builder.nativeApps;
    this.allowUploadsFromAnyOrigin = builder.allowUploadsFromAnyOrigin;
    this.discussions = builder.discussions;
    this.theme = builder.theme;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether CalmLens keeps content; empty when unset */
  public java.util.Optional<Boolean> getRetainContent() { return java.util.Optional.ofNullable(retainContent); }

  /** @return whether unmoderated assets are withheld; empty when unset */
  public java.util.Optional<Boolean> getBlockUnmoderatedAssets() { return java.util.Optional.ofNullable(blockUnmoderatedAssets); }

  /** @return how many days a deleted asset stays in the trash, where it can be restored, before it is deleted for good: 0 to 365 (default 30); 0 deletes at once; empty when unset */
  public java.util.Optional<Integer> getTrashRetentionDays() { return java.util.Optional.ofNullable(trashRetentionDays); }

  /** @return whether to keep sensitive file metadata; empty when unset */
  public java.util.Optional<Boolean> getStoreSensitiveMetadata() { return java.util.Optional.ofNullable(storeSensitiveMetadata); }

  /** @return whether adaptive streams are made; empty when unset */
  public java.util.Optional<Boolean> getStreamingEnabled() { return java.util.Optional.ofNullable(streamingEnabled); }

  /** @return maximum resolution rung for adaptive streams; empty when unset */
  public java.util.Optional<StreamMaxResolution> getStreamingMaxResolution() { return java.util.Optional.ofNullable(streamingMaxResolution); }

  /** @return (preview) whether uploads get automatic tags and alt text; empty when unset */
  public java.util.Optional<Boolean> getAutoTaggingEnabled() { return java.util.Optional.ofNullable(autoTaggingEnabled); }

  /** @return whether media are indexed for semantic search; empty when unset */
  public java.util.Optional<Boolean> getAiMediaSearchEnabled() { return java.util.Optional.ofNullable(aiMediaSearchEnabled); }

  /** @return which remote URLs may be uploaded: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<RemoteUrlRuleParams> getRemoteUrlRule() { return java.util.Optional.ofNullable(remoteUrlRule == null ? null : remoteUrlRule.get()); }

  /** @return human review settings; empty when unset */
  public java.util.Optional<HumanReviewSettingsParams> getHumanReview() { return java.util.Optional.ofNullable(humanReview); }

  /** @return (preview) the author rule (by default off, with 3 strikes in 30 days watching an author for 7 days); empty when unset */
  public java.util.Optional<AuthorRulesParams> getAuthorRules() { return java.util.Optional.ofNullable(authorRules); }

  /** @return (preview) the bot and spam signals (by default repetition on and velocity off); empty when unset */
  public java.util.Optional<AuthorSignalRulesParams> getAuthorSignals() { return java.util.Optional.ofNullable(authorSignals); }

  /** @return allowed web origins for client-side SDK and uploader requests; empty when unset */
  public java.util.Optional<List<String>> getOrigins() { return java.util.Optional.ofNullable(origins); }

  /** @return default folder ID for new uploads: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getDefaultFolderId() { return java.util.Optional.ofNullable(defaultFolderId == null ? null : defaultFolderId.get()); }

  /** @return how visitors are checked as humans; empty when unset */
  public java.util.Optional<ProjectHumanCheck> getHumanCheck() { return java.util.Optional.ofNullable(humanCheck); }

  /** @return whether native apps may call without an Origin header; empty when unset */
  public java.util.Optional<Boolean> getNativeApps() { return java.util.Optional.ofNullable(nativeApps); }
  /** @return whether browser uploads accept any origin */
  public java.util.Optional<Boolean> getAllowUploadsFromAnyOrigin() { return java.util.Optional.ofNullable(allowUploadsFromAnyOrigin); }

  /** @return CalmLens Discussions settings; empty when unset */
  public java.util.Optional<DiscussionSettingsParams> getDiscussions() { return java.util.Optional.ofNullable(discussions); }

  /** @return site theme settings; empty when unset */
  public java.util.Optional<SiteThemeParams> getTheme() { return java.util.Optional.ofNullable(theme); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("remoteUrlRule") && remoteUrlRule != null && remoteUrlRule.isClear())
        || (name.equals("defaultFolderId") && defaultFolderId != null && defaultFolderId.isClear());
  }

  /** Builds {@link ProjectSettingsParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Boolean retainContent;
    private @Nullable Boolean blockUnmoderatedAssets;
    private @Nullable Integer trashRetentionDays;
    private @Nullable Boolean storeSensitiveMetadata;
    private @Nullable Boolean streamingEnabled;
    private @Nullable StreamMaxResolution streamingMaxResolution;
    private @Nullable Boolean autoTaggingEnabled;
    private @Nullable Boolean aiMediaSearchEnabled;
    private @Nullable Patch<RemoteUrlRuleParams> remoteUrlRule;
    private @Nullable HumanReviewSettingsParams humanReview;
    private @Nullable AuthorRulesParams authorRules;
    private @Nullable AuthorSignalRulesParams authorSignals;
    private @Nullable List<String> origins;
    private @Nullable Patch<String> defaultFolderId;
    private @Nullable ProjectHumanCheck humanCheck;
    private @Nullable Boolean nativeApps;
    private @Nullable Boolean allowUploadsFromAnyOrigin;
    private @Nullable DiscussionSettingsParams discussions;
    private @Nullable SiteThemeParams theme;

    private Builder() {}

    /**
     * @param value whether CalmLens keeps content; null unsets it
     * @return this builder
     */
    public Builder setRetainContent(@Nullable Boolean value) { this.retainContent = value; return this; }

    /**
     * @param value whether unmoderated assets are withheld; null unsets it
     * @return this builder
     */
    public Builder setBlockUnmoderatedAssets(@Nullable Boolean value) { this.blockUnmoderatedAssets = value; return this; }

    /**
     * @param value how many days a deleted asset stays in the trash, where it can be restored, before it is deleted for good: 0 to 365 (default 30); 0 deletes at once; null unsets it
     * @return this builder
     */
    public Builder setTrashRetentionDays(@Nullable Integer value) { this.trashRetentionDays = value; return this; }

    /**
     * @param value whether to keep sensitive file metadata; null unsets it
     * @return this builder
     */
    public Builder setStoreSensitiveMetadata(@Nullable Boolean value) { this.storeSensitiveMetadata = value; return this; }

    /**
     * @param value whether adaptive streams are made; null unsets it
     * @return this builder
     */
    public Builder setStreamingEnabled(@Nullable Boolean value) { this.streamingEnabled = value; return this; }

    /**
     * @param value maximum resolution rung for adaptive streams; null unsets it
     * @return this builder
     */
    public Builder setStreamingMaxResolution(@Nullable StreamMaxResolution value) { this.streamingMaxResolution = value; return this; }

    /**
     * @param value (preview) whether uploads get automatic tags and alt text; null unsets it
     * @return this builder
     */
    public Builder setAutoTaggingEnabled(@Nullable Boolean value) { this.autoTaggingEnabled = value; return this; }

    /**
     * @param value whether media are indexed for semantic search; null unsets it
     * @return this builder
     */
    public Builder setAiMediaSearchEnabled(@Nullable Boolean value) { this.aiMediaSearchEnabled = value; return this; }

    /**
     * @param value which remote URLs may be uploaded; null unsets it
     * @return this builder
     */
    public Builder setRemoteUrlRule(@Nullable RemoteUrlRuleParams value) { this.remoteUrlRule = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for remoteUrlRule, clearing it.
     *
     * @return this builder
     */
    public Builder clearRemoteUrlRule() { this.remoteUrlRule = Patch.clear(); return this; }

    /**
     * @param value human review settings; null unsets it
     * @return this builder
     */
    public Builder setHumanReview(@Nullable HumanReviewSettingsParams value) { this.humanReview = value; return this; }

    /**
     * @param value (preview) the author rule; null unsets it, returning it to its default
     * @return this builder
     */
    public Builder setAuthorRules(@Nullable AuthorRulesParams value) { this.authorRules = value; return this; }

    /**
     * @param value (preview) the bot and spam signals; null unsets them, returning them to their defaults
     * @return this builder
     */
    public Builder setAuthorSignals(@Nullable AuthorSignalRulesParams value) { this.authorSignals = value; return this; }

    /**
     * @param value allowed web origins for client-side SDK and uploader requests; null unsets it
     * @return this builder
     */
    public Builder setOrigins(@Nullable List<String> value) { this.origins = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value default folder ID for new uploads; null unsets it
     * @return this builder
     */
    public Builder setDefaultFolderId(@Nullable String value) { this.defaultFolderId = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for defaultFolderId, putting visitor uploads in the project's root.
     *
     * @return this builder
     */
    public Builder clearDefaultFolderId() { this.defaultFolderId = Patch.clear(); return this; }

    /**
     * @param value how visitors are checked as humans; null unsets it
     * @return this builder
     */
    public Builder setHumanCheck(@Nullable ProjectHumanCheck value) { this.humanCheck = value; return this; }

    /**
     * @param value whether native apps may call without an Origin header; null unsets it
     * @return this builder
     */
    public Builder setNativeApps(@Nullable Boolean value) { this.nativeApps = value; return this; }
    /** Configures unrestricted browser upload origins.
     * @param value allow uploads from any web origin
     * @return this builder
     */
    public Builder setAllowUploadsFromAnyOrigin(@Nullable Boolean value) { this.allowUploadsFromAnyOrigin = value; return this; }

    /**
     * @param value CalmLens Discussions settings; null unsets it
     * @return this builder
     */
    public Builder setDiscussions(@Nullable DiscussionSettingsParams value) { this.discussions = value; return this; }

    /**
     * @param value site theme settings; null unsets it
     * @return this builder
     */
    public Builder setTheme(@Nullable SiteThemeParams value) { this.theme = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public ProjectSettingsParams build() { return checkRequired(new ProjectSettingsParams(this)); }
  }
}
