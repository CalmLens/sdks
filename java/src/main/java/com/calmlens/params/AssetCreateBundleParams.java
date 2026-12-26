package com.calmlens.params;

import com.calmlens.internal.Json;
import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.Visibility;
import com.google.gson.annotations.JsonAdapter;
import java.util.List;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/**
 * Options for {@code assets().createBundle}: the bundle's own fields and its sub-assets, uploaded in
 * order.
 */
public final class AssetCreateBundleParams extends ApiParams {
  @Required private final @Nullable String name;
  @Required private final @Nullable List<BundleSubAssetParams> subAssets;
  private final @Nullable Visibility visibility;
  private final @Nullable ProcessingOptionsParams processingOptions;
  @JsonAdapter(value = Json.MetadataMapAdapter.class, nullSafe = false)
  private final @Nullable Map<String, @Nullable Object> metadata;
  private final @Nullable List<String> tags;
  private final @Nullable String altText;
  private final @Nullable String authorId;
  private final @Nullable ModerationContextParams context;
  private final @Nullable String externalId;
  private final @Nullable String externalUrl;
  private final @Nullable Patch<String> folderId;
  private final @Nullable UploadFolderParams folder;
  private final @Nullable String uploaderId;
  private final @Nullable String policyId;

  private AssetCreateBundleParams(Builder builder) {
    super(builder);
    this.name = builder.name;
    this.subAssets = builder.subAssets;
    this.visibility = builder.visibility;
    this.processingOptions = builder.processingOptions;
    this.metadata = builder.metadata;
    this.tags = builder.tags;
    this.altText = builder.altText;
    this.authorId = builder.authorId;
    this.context = builder.context;
    this.externalId = builder.externalId;
    this.externalUrl = builder.externalUrl;
    this.folderId = builder.folderId;
    this.folder = builder.folder;
    this.uploaderId = builder.uploaderId;
    this.policyId = builder.policyId;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the bundle's name; empty when unset */
  public java.util.Optional<String> getName() { return java.util.Optional.ofNullable(name); }

  /** @return the sub-assets, uploaded in order: 1 to 20 of them; empty when unset */
  public java.util.Optional<List<BundleSubAssetParams>> getSubAssets() { return java.util.Optional.ofNullable(subAssets); }

  /** @return the CDN visibility of the bundle and its sub-assets; empty when unset */
  public java.util.Optional<Visibility> getVisibility() { return java.util.Optional.ofNullable(visibility); }

  /** @return processing options; empty when unset */
  public java.util.Optional<ProcessingOptionsParams> getProcessingOptions() { return java.util.Optional.ofNullable(processingOptions); }

  /** @return metadata map keyed by metadata field ID; empty when unset */
  public java.util.Optional<Map<String, @Nullable Object>> getMetadata() { return java.util.Optional.ofNullable(metadata); }

  /** @return tags for the bundle; empty when unset */
  public java.util.Optional<List<String>> getTags() { return java.util.Optional.ofNullable(tags); }

  /** @return short accessible description for the bundle; empty when unset */
  public java.util.Optional<String> getAltText() { return java.util.Optional.ofNullable(altText); }

  /** @return your identifier for who wrote the content, which sub-assets without their own take; empty when unset */
  public java.util.Optional<String> getAuthorId() { return java.util.Optional.ofNullable(authorId); }

  /** @return earlier posts in the conversation, oldest first; empty when unset */
  public java.util.Optional<ModerationContextParams> getContext() { return java.util.Optional.ofNullable(context); }

  /** @return your identifier for the bundle; empty when unset */
  public java.util.Optional<String> getExternalId() { return java.util.Optional.ofNullable(externalId); }

  /** @return your URL for the bundle; empty when unset */
  public java.util.Optional<String> getExternalUrl() { return java.util.Optional.ofNullable(externalUrl); }

  /** @return the folder of the bundle and its sub-assets: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getFolderId() { return java.util.Optional.ofNullable(folderId == null ? null : folderId.get()); }

  /** @return the folder of the bundle and its sub-assets, by its path from the project's root, instead of the folder ID; empty when unset */
  public java.util.Optional<UploadFolderParams> getFolder() { return java.util.Optional.ofNullable(folder); }

  /** @return the uploader to apply; empty when unset */
  public java.util.Optional<String> getUploaderId() { return java.util.Optional.ofNullable(uploaderId); }

  /** @return one of your organisation's moderation policies to moderate this upload with, instead of the uploader's and the project's; empty when unset */
  public java.util.Optional<String> getPolicyId() { return java.util.Optional.ofNullable(policyId); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return (name.equals("folderId") && folderId != null && folderId.isClear()); }

  /** Builds {@link AssetCreateBundleParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String name;
    private @Nullable List<BundleSubAssetParams> subAssets;
    private @Nullable Visibility visibility;
    private @Nullable ProcessingOptionsParams processingOptions;
    private @Nullable Map<String, @Nullable Object> metadata;
    private @Nullable List<String> tags;
    private @Nullable String altText;
    private @Nullable String authorId;
    private @Nullable ModerationContextParams context;
    private @Nullable String externalId;
    private @Nullable String externalUrl;
    private @Nullable Patch<String> folderId;
    private @Nullable UploadFolderParams folder;
    private @Nullable String uploaderId;
    private @Nullable String policyId;

    private Builder() {}

    /**
     * @param value the bundle's name
     * @return this builder
     */
    public Builder setName(@Nullable String value) { this.name = value; return this; }

    /**
     * @param value the sub-assets, uploaded in order: 1 to 20 of them
     * @return this builder
     */
    public Builder setSubAssets(@Nullable List<BundleSubAssetParams> value) { this.subAssets = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value the CDN visibility of the bundle and its sub-assets; null unsets it
     * @return this builder
     */
    public Builder setVisibility(@Nullable Visibility value) { this.visibility = value; return this; }

    /**
     * @param value processing options; null unsets it
     * @return this builder
     */
    public Builder setProcessingOptions(@Nullable ProcessingOptionsParams value) { this.processingOptions = value; return this; }

    /**
     * @param value metadata map keyed by metadata field ID; null unsets it
     * @return this builder
     */
    public Builder setMetadata(@Nullable Map<String, @Nullable Object> value) { this.metadata = value == null ? null : java.util.Collections.unmodifiableMap(new java.util.LinkedHashMap<>(value)); return this; }

    /**
     * @param value tags for the bundle; null unsets it
     * @return this builder
     */
    public Builder setTags(@Nullable List<String> value) { this.tags = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value short accessible description for the bundle; null unsets it
     * @return this builder
     */
    public Builder setAltText(@Nullable String value) { this.altText = value; return this; }

    /**
     * @param value your identifier for who wrote the content, which sub-assets without their own take; null unsets it
     * @return this builder
     */
    public Builder setAuthorId(@Nullable String value) { this.authorId = value; return this; }

    /**
     * @param value earlier posts in the conversation, oldest first; null unsets it
     * @return this builder
     */
    public Builder setContext(@Nullable ModerationContextParams value) { this.context = value; return this; }

    /**
     * @param value your identifier for the bundle; null unsets it
     * @return this builder
     */
    public Builder setExternalId(@Nullable String value) { this.externalId = value; return this; }

    /**
     * @param value your URL for the bundle; null unsets it
     * @return this builder
     */
    public Builder setExternalUrl(@Nullable String value) { this.externalUrl = value; return this; }

    /**
     * @param value the folder of the bundle and its sub-assets; null unsets it
     * @return this builder
     */
    public Builder setFolderId(@Nullable String value) { this.folderId = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for folderId: the bundle goes in the project root.
     *
     * @return this builder
     */
    public Builder clearFolderId() { this.folderId = Patch.clear(); return this; }

    /**
     * The folder to put the bundle and its sub-assets in, by its path from the project's root, instead of the folder ID.
     * With {@code createIfMissing}, the folders that don't exist yet are created, which needs {@code
     * folders:create}; without it, a missing folder is refused with {@code folder/not-found}.
     *
     * @param value the folder's path, and whether to create it; null unsets it
     * @return this builder
     */
    public Builder setFolder(@Nullable UploadFolderParams value) { this.folder = value; return this; }

    /**
     * @param value the uploader to apply; null unsets it
     * @return this builder
     */
    public Builder setUploaderId(@Nullable String value) { this.uploaderId = value; return this; }

    /**
     * @param value one of your organisation's moderation policies to moderate this upload with, instead of the uploader's and the project's. An unknown policy is refused with
     *     {@code policy/not-found}; null unsets it
     * @return this builder
     */
    public Builder setPolicyId(@Nullable String value) { this.policyId = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AssetCreateBundleParams build() { return checkRequired(new AssetCreateBundleParams(this)); }
  }
}
