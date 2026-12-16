package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.ProjectHumanCheck;
import com.calmlens.models.StreamMaxResolution;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Changes to a project's settings, as a JSON Merge Patch: only the settings you set change, {@code humanReview}, {@code authorRules} and {@code authorSignals} merge option by option, lists replace the current one whole, and a cleared setting returns to its default. */
public final class ProjectSettingsValuesPatchParams extends ApiParams {
  private final @Nullable Patch<Boolean> retainContent;
  private final @Nullable Patch<Boolean> blockUnmoderatedAssets;
  private final @Nullable Patch<Integer> trashRetentionDays;
  private final @Nullable Patch<Boolean> storeSensitiveMetadata;
  private final @Nullable Patch<Boolean> streamingEnabled;
  private final @Nullable Patch<StreamMaxResolution> streamingMaxResolution;
  private final @Nullable Patch<Boolean> autoTaggingEnabled;
  private final @Nullable Patch<Boolean> aiMediaSearchEnabled;
  private final @Nullable Patch<RemoteUrlRuleParams> remoteUrlRule;
  private final @Nullable Patch<HumanReviewSettingsPatchParams> humanReview;
  private final @Nullable Patch<AuthorRulesPatchParams> authorRules;
  private final @Nullable Patch<AuthorSignalRulesPatchParams> authorSignals;
  private final @Nullable Patch<List<String>> origins;
  private final @Nullable Patch<String> defaultFolderId;
  private final @Nullable Patch<ProjectHumanCheck> humanCheck;
  private final @Nullable Patch<Boolean> nativeApps;
  private final @Nullable Patch<Boolean> allowUploadsFromAnyOrigin;
  private final @Nullable Patch<DiscussionSettingsPatchParams> discussions;
  private final @Nullable Patch<SiteThemePatchParams> theme;

  private ProjectSettingsValuesPatchParams(Builder builder) {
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

  /** @return whether CalmLens keeps content: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getRetainContent() { return java.util.Optional.ofNullable(retainContent == null ? null : retainContent.get()); }

  /** @return whether unmoderated assets are withheld: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getBlockUnmoderatedAssets() { return java.util.Optional.ofNullable(blockUnmoderatedAssets == null ? null : blockUnmoderatedAssets.get()); }

  /** @return how many days a deleted asset stays in the trash, where it can be restored, before it is deleted for good: 0 to 365 (default 30); 0 deletes at once: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getTrashRetentionDays() { return java.util.Optional.ofNullable(trashRetentionDays == null ? null : trashRetentionDays.get()); }

  /** @return whether to keep sensitive file metadata: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getStoreSensitiveMetadata() { return java.util.Optional.ofNullable(storeSensitiveMetadata == null ? null : storeSensitiveMetadata.get()); }

  /** @return whether adaptive streams are made: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getStreamingEnabled() { return java.util.Optional.ofNullable(streamingEnabled == null ? null : streamingEnabled.get()); }

  /** @return maximum resolution rung for adaptive streams: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<StreamMaxResolution> getStreamingMaxResolution() { return java.util.Optional.ofNullable(streamingMaxResolution == null ? null : streamingMaxResolution.get()); }

  /** @return (preview) whether uploads get automatic tags and alt text: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getAutoTaggingEnabled() { return java.util.Optional.ofNullable(autoTaggingEnabled == null ? null : autoTaggingEnabled.get()); }

  /** @return whether media are indexed for semantic search: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getAiMediaSearchEnabled() { return java.util.Optional.ofNullable(aiMediaSearchEnabled == null ? null : aiMediaSearchEnabled.get()); }

  /** @return which remote URLs may be uploaded, replacing the current rule: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<RemoteUrlRuleParams> getRemoteUrlRule() { return java.util.Optional.ofNullable(remoteUrlRule == null ? null : remoteUrlRule.get()); }

  /** @return changes to the human review settings: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<HumanReviewSettingsPatchParams> getHumanReview() { return java.util.Optional.ofNullable(humanReview == null ? null : humanReview.get()); }

  /** @return (preview) changes to the author rule: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<AuthorRulesPatchParams> getAuthorRules() { return java.util.Optional.ofNullable(authorRules == null ? null : authorRules.get()); }

  /** @return (preview) changes to the bot and spam signals: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<AuthorSignalRulesPatchParams> getAuthorSignals() { return java.util.Optional.ofNullable(authorSignals == null ? null : authorSignals.get()); }

  /** @return allowed web origins for client-side SDK and uploader requests: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<List<String>> getOrigins() { return java.util.Optional.ofNullable(origins == null ? null : origins.get()); }

  /** @return default folder ID for new uploads: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getDefaultFolderId() { return java.util.Optional.ofNullable(defaultFolderId == null ? null : defaultFolderId.get()); }

  /** @return how visitors are checked as humans: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<ProjectHumanCheck> getHumanCheck() { return java.util.Optional.ofNullable(humanCheck == null ? null : humanCheck.get()); }

  /** @return whether native apps may call without an Origin header: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getNativeApps() { return java.util.Optional.ofNullable(nativeApps == null ? null : nativeApps.get()); }
  /** @return whether browser uploads accept any origin */
  public java.util.Optional<Boolean> getAllowUploadsFromAnyOrigin() { return java.util.Optional.ofNullable(allowUploadsFromAnyOrigin == null ? null : allowUploadsFromAnyOrigin.get()); }

  /** @return changes to CalmLens Discussions settings: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<DiscussionSettingsPatchParams> getDiscussions() { return java.util.Optional.ofNullable(discussions == null ? null : discussions.get()); }

  /** @return changes to site theme settings: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<SiteThemePatchParams> getTheme() { return java.util.Optional.ofNullable(theme == null ? null : theme.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return name.equals("retainContent") && retainContent != null && retainContent.isClear() || name.equals("blockUnmoderatedAssets") && blockUnmoderatedAssets != null && blockUnmoderatedAssets.isClear() || name.equals("trashRetentionDays") && trashRetentionDays != null && trashRetentionDays.isClear() || name.equals("storeSensitiveMetadata") && storeSensitiveMetadata != null && storeSensitiveMetadata.isClear() || name.equals("streamingEnabled") && streamingEnabled != null && streamingEnabled.isClear() || name.equals("streamingMaxResolution") && streamingMaxResolution != null && streamingMaxResolution.isClear() || name.equals("autoTaggingEnabled") && autoTaggingEnabled != null && autoTaggingEnabled.isClear() || name.equals("aiMediaSearchEnabled") && aiMediaSearchEnabled != null && aiMediaSearchEnabled.isClear() || name.equals("remoteUrlRule") && remoteUrlRule != null && remoteUrlRule.isClear() || name.equals("humanReview") && humanReview != null && humanReview.isClear() || name.equals("authorRules") && authorRules != null && authorRules.isClear() || name.equals("authorSignals") && authorSignals != null && authorSignals.isClear() || name.equals("origins") && origins != null && origins.isClear() || name.equals("defaultFolderId") && defaultFolderId != null && defaultFolderId.isClear() || name.equals("humanCheck") && humanCheck != null && humanCheck.isClear() || name.equals("nativeApps") && nativeApps != null && nativeApps.isClear() || name.equals("allowUploadsFromAnyOrigin") && allowUploadsFromAnyOrigin != null && allowUploadsFromAnyOrigin.isClear() || name.equals("discussions") && discussions != null && discussions.isClear() || name.equals("theme") && theme != null && theme.isClear(); }

  /** Builds {@link ProjectSettingsValuesPatchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<Boolean> retainContent;
    private @Nullable Patch<Boolean> blockUnmoderatedAssets;
    private @Nullable Patch<Integer> trashRetentionDays;
    private @Nullable Patch<Boolean> storeSensitiveMetadata;
    private @Nullable Patch<Boolean> streamingEnabled;
    private @Nullable Patch<StreamMaxResolution> streamingMaxResolution;
    private @Nullable Patch<Boolean> autoTaggingEnabled;
    private @Nullable Patch<Boolean> aiMediaSearchEnabled;
    private @Nullable Patch<RemoteUrlRuleParams> remoteUrlRule;
    private @Nullable Patch<HumanReviewSettingsPatchParams> humanReview;
    private @Nullable Patch<AuthorRulesPatchParams> authorRules;
    private @Nullable Patch<AuthorSignalRulesPatchParams> authorSignals;
    private @Nullable Patch<List<String>> origins;
    private @Nullable Patch<String> defaultFolderId;
    private @Nullable Patch<ProjectHumanCheck> humanCheck;
    private @Nullable Patch<Boolean> nativeApps;
    private @Nullable Patch<Boolean> allowUploadsFromAnyOrigin;
    private @Nullable Patch<DiscussionSettingsPatchParams> discussions;
    private @Nullable Patch<SiteThemePatchParams> theme;

    private Builder() {}

    /**
     * @param value whether CalmLens keeps content; null unsets it
     * @return this builder
     */
    public Builder setRetainContent(@Nullable Boolean value) { this.retainContent = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for retainContent, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearRetainContent() { this.retainContent = Patch.clear(); return this; }

    /**
     * @param value whether unmoderated assets are withheld; null unsets it
     * @return this builder
     */
    public Builder setBlockUnmoderatedAssets(@Nullable Boolean value) { this.blockUnmoderatedAssets = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for blockUnmoderatedAssets, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearBlockUnmoderatedAssets() { this.blockUnmoderatedAssets = Patch.clear(); return this; }

    /**
     * @param value how many days a deleted asset stays in the trash, where it can be restored, before it is deleted for good: 0 to 365 (default 30); 0 deletes at once; null unsets it
     * @return this builder
     */
    public Builder setTrashRetentionDays(@Nullable Integer value) { this.trashRetentionDays = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for trashRetentionDays, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearTrashRetentionDays() { this.trashRetentionDays = Patch.clear(); return this; }

    /**
     * @param value whether to keep sensitive file metadata; null unsets it
     * @return this builder
     */
    public Builder setStoreSensitiveMetadata(@Nullable Boolean value) { this.storeSensitiveMetadata = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for storeSensitiveMetadata, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearStoreSensitiveMetadata() { this.storeSensitiveMetadata = Patch.clear(); return this; }

    /**
     * @param value whether adaptive streams are made; null unsets it
     * @return this builder
     */
    public Builder setStreamingEnabled(@Nullable Boolean value) { this.streamingEnabled = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for streamingEnabled, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearStreamingEnabled() { this.streamingEnabled = Patch.clear(); return this; }

    /**
     * @param value maximum resolution rung for adaptive streams; null unsets it
     * @return this builder
     */
    public Builder setStreamingMaxResolution(@Nullable StreamMaxResolution value) { this.streamingMaxResolution = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for streamingMaxResolution, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearStreamingMaxResolution() { this.streamingMaxResolution = Patch.clear(); return this; }

    /**
     * @param value (preview) whether uploads get automatic tags and alt text; null unsets it
     * @return this builder
     */
    public Builder setAutoTaggingEnabled(@Nullable Boolean value) { this.autoTaggingEnabled = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for autoTaggingEnabled, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearAutoTaggingEnabled() { this.autoTaggingEnabled = Patch.clear(); return this; }

    /**
     * @param value whether media are indexed for semantic search; null unsets it
     * @return this builder
     */
    public Builder setAiMediaSearchEnabled(@Nullable Boolean value) { this.aiMediaSearchEnabled = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for aiMediaSearchEnabled, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearAiMediaSearchEnabled() { this.aiMediaSearchEnabled = Patch.clear(); return this; }

    /**
     * @param value which remote URLs may be uploaded, replacing the current rule; null unsets it
     * @return this builder
     */
    public Builder setRemoteUrlRule(@Nullable RemoteUrlRuleParams value) { this.remoteUrlRule = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for remoteUrlRule, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearRemoteUrlRule() { this.remoteUrlRule = Patch.clear(); return this; }

    /**
     * @param value changes to the human review settings; null unsets it
     * @return this builder
     */
    public Builder setHumanReview(@Nullable HumanReviewSettingsPatchParams value) { this.humanReview = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for humanReview, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearHumanReview() { this.humanReview = Patch.clear(); return this; }

    /**
     * @param value (preview) changes to the author rule, merged option by option; null unsets it
     * @return this builder
     */
    public Builder setAuthorRules(@Nullable AuthorRulesPatchParams value) { this.authorRules = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for authorRules, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearAuthorRules() { this.authorRules = Patch.clear(); return this; }

    /**
     * @param value (preview) changes to the bot and spam signals, merged option by option; null unsets it
     * @return this builder
     */
    public Builder setAuthorSignals(@Nullable AuthorSignalRulesPatchParams value) { this.authorSignals = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for authorSignals, returning them to their defaults.
     *
     * @return this builder
     */
    public Builder clearAuthorSignals() { this.authorSignals = Patch.clear(); return this; }

    /**
     * @param value allowed web origins for client-side SDK and uploader requests; null unsets it
     * @return this builder
     */
    public Builder setOrigins(@Nullable List<String> value) { this.origins = value == null ? null : Patch.value(java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value))); return this; }

    /**
     * Sends null for origins, returning them to their default.
     *
     * @return this builder
     */
    public Builder clearOrigins() { this.origins = Patch.clear(); return this; }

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
    public Builder setHumanCheck(@Nullable ProjectHumanCheck value) { this.humanCheck = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for humanCheck, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearHumanCheck() { this.humanCheck = Patch.clear(); return this; }

    /**
     * @param value whether native apps may call without an Origin header; null unsets it
     * @return this builder
     */
    public Builder setNativeApps(@Nullable Boolean value) { this.nativeApps = value == null ? null : Patch.value(value); return this; }
    /** Configures unrestricted browser upload origins.
     * @param value allow uploads from any web origin
     * @return this builder
     */
    public Builder setAllowUploadsFromAnyOrigin(@Nullable Boolean value) { this.allowUploadsFromAnyOrigin = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for nativeApps, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearNativeApps() { this.nativeApps = Patch.clear(); return this; }
    /** Configures unrestricted browser upload origins.
     * @return this builder
     */
    public Builder clearAllowUploadsFromAnyOrigin() { this.allowUploadsFromAnyOrigin = Patch.clear(); return this; }

    /**
     * @param value changes to CalmLens Discussions settings, merged option by option; null unsets it
     * @return this builder
     */
    public Builder setDiscussions(@Nullable DiscussionSettingsPatchParams value) { this.discussions = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for discussions, returning them to their defaults.
     *
     * @return this builder
     */
    public Builder clearDiscussions() { this.discussions = Patch.clear(); return this; }

    /**
     * @param value changes to site theme settings, merged option by option; null unsets it
     * @return this builder
     */
    public Builder setTheme(@Nullable SiteThemePatchParams value) { this.theme = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for theme, returning it to its defaults.
     *
     * @return this builder
     */
    public Builder clearTheme() { this.theme = Patch.clear(); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public ProjectSettingsValuesPatchParams build() { return checkRequired(new ProjectSettingsValuesPatchParams(this)); }
  }
}
