package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.Visibility;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * Options for {@code assets().createBundle}: the bundle's own fields and its parts, uploaded in
 * order.
 */
public final class AssetCreateBundleParams extends ApiParams {
  @Required private final @Nullable String name;
  @Required private final @Nullable List<BundlePartParams> parts;
  private final @Nullable Visibility visibility;
  private final @Nullable ProcessingOptionsParams processingOptions;
  private final @Nullable List<MetadataItemParams> metadata;
  private final @Nullable List<String> tags;
  private final @Nullable String authorId;
  private final @Nullable ModerationContextParams context;
  private final @Nullable String externalId;
  private final @Nullable String externalUrl;
  private final @Nullable Patch<String> folderId;
  private final @Nullable String uploaderId;
  private final @Nullable String siteId;

  private AssetCreateBundleParams(Builder builder) {
    super(builder);
    this.name = builder.name;
    this.parts = builder.parts;
    this.visibility = builder.visibility;
    this.processingOptions = builder.processingOptions;
    this.metadata = builder.metadata;
    this.tags = builder.tags;
    this.authorId = builder.authorId;
    this.context = builder.context;
    this.externalId = builder.externalId;
    this.externalUrl = builder.externalUrl;
    this.folderId = builder.folderId;
    this.uploaderId = builder.uploaderId;
    this.siteId = builder.siteId;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the bundle's name; empty when unset */
  public java.util.Optional<String> getName() { return java.util.Optional.ofNullable(name); }

  /** @return the parts, uploaded in order: 1 to 20 of them; empty when unset */
  public java.util.Optional<List<BundlePartParams>> getParts() { return java.util.Optional.ofNullable(parts); }

  /** @return the CDN visibility of the bundle and its parts; empty when unset */
  public java.util.Optional<Visibility> getVisibility() { return java.util.Optional.ofNullable(visibility); }

  /** @return processing options; empty when unset */
  public java.util.Optional<ProcessingOptionsParams> getProcessingOptions() { return java.util.Optional.ofNullable(processingOptions); }

  /** @return metadata entries; empty when unset */
  public java.util.Optional<List<MetadataItemParams>> getMetadata() { return java.util.Optional.ofNullable(metadata); }

  /** @return tags for the bundle; empty when unset */
  public java.util.Optional<List<String>> getTags() { return java.util.Optional.ofNullable(tags); }

  /** @return your identifier for who wrote the content, which parts without their own take; empty when unset */
  public java.util.Optional<String> getAuthorId() { return java.util.Optional.ofNullable(authorId); }

  /** @return earlier posts in the conversation, oldest first; empty when unset */
  public java.util.Optional<ModerationContextParams> getContext() { return java.util.Optional.ofNullable(context); }

  /** @return your identifier for the bundle; empty when unset */
  public java.util.Optional<String> getExternalId() { return java.util.Optional.ofNullable(externalId); }

  /** @return your URL for the bundle; empty when unset */
  public java.util.Optional<String> getExternalUrl() { return java.util.Optional.ofNullable(externalUrl); }

  /** @return the folder of the bundle and its parts: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getFolderId() { return java.util.Optional.ofNullable(folderId == null ? null : folderId.get()); }

  /** @return the uploader to apply; empty when unset */
  public java.util.Optional<String> getUploaderId() { return java.util.Optional.ofNullable(uploaderId); }

  /** @return the site the content came from; empty when unset */
  public java.util.Optional<String> getSiteId() { return java.util.Optional.ofNullable(siteId); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return (name.equals("folderId") && folderId != null && folderId.isClear()); }

  /** Builds {@link AssetCreateBundleParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String name;
    private @Nullable List<BundlePartParams> parts;
    private @Nullable Visibility visibility;
    private @Nullable ProcessingOptionsParams processingOptions;
    private @Nullable List<MetadataItemParams> metadata;
    private @Nullable List<String> tags;
    private @Nullable String authorId;
    private @Nullable ModerationContextParams context;
    private @Nullable String externalId;
    private @Nullable String externalUrl;
    private @Nullable Patch<String> folderId;
    private @Nullable String uploaderId;
    private @Nullable String siteId;

    private Builder() {}

    /**
     * @param value the bundle's name
     * @return this builder
     */
    public Builder setName(@Nullable String value) { this.name = value; return this; }

    /**
     * @param value the parts, uploaded in order: 1 to 20 of them
     * @return this builder
     */
    public Builder setParts(@Nullable List<BundlePartParams> value) { this.parts = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value the CDN visibility of the bundle and its parts; null unsets it
     * @return this builder
     */
    public Builder setVisibility(@Nullable Visibility value) { this.visibility = value; return this; }

    /**
     * @param value processing options; null unsets it
     * @return this builder
     */
    public Builder setProcessingOptions(@Nullable ProcessingOptionsParams value) { this.processingOptions = value; return this; }

    /**
     * @param value metadata entries; null unsets it
     * @return this builder
     */
    public Builder setMetadata(@Nullable List<MetadataItemParams> value) { this.metadata = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value tags for the bundle; null unsets it
     * @return this builder
     */
    public Builder setTags(@Nullable List<String> value) { this.tags = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value your identifier for who wrote the content, which parts without their own take; null unsets it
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
     * @param value the folder of the bundle and its parts; null unsets it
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
     * @param value the uploader to apply; null unsets it
     * @return this builder
     */
    public Builder setUploaderId(@Nullable String value) { this.uploaderId = value; return this; }

    /**
     * @param value the site the content came from; null unsets it
     * @return this builder
     */
    public Builder setSiteId(@Nullable String value) { this.siteId = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AssetCreateBundleParams build() { return checkRequired(new AssetCreateBundleParams(this)); }
  }
}
