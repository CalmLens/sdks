package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.AssetCreateType;
import com.calmlens.models.Visibility;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * Options for {@code assets().create} and {@code assets().classify}: a name and one of content, part
 * or url, or a name and {@code type} {@link AssetCreateType#BUNDLE} for an open bundle.
 */
public final class AssetCreateParams extends ApiParams {
  private final @Nullable AssetCreateType type;
  @Required private final @Nullable String name;
  private final @Nullable Content content;
  private final @Nullable Content part;
  private final @Nullable String url;
  private final @Nullable Visibility visibility;
  private final @Nullable ProcessingOptionsParams processingOptions;
  private final @Nullable List<MetadataItemParams> metadata;
  private final @Nullable List<String> tags;
  private final @Nullable String authorId;
  private final @Nullable ModerationContextParams context;
  private final @Nullable String externalId;
  private final @Nullable Boolean overwrite;
  private final @Nullable String parentId;
  private final @Nullable String externalUrl;
  private final @Nullable Patch<String> folderId;
  private final @Nullable String uploaderId;
  private final @Nullable Long sizeInBytes;
  private final @Nullable Long totalSizeInBytes;
  private final @Nullable String siteId;

  private AssetCreateParams(Builder builder) {
    super(builder);
    this.type = builder.type;
    this.name = builder.name;
    this.content = builder.content;
    this.part = builder.part;
    this.url = builder.url;
    this.visibility = builder.visibility;
    this.processingOptions = builder.processingOptions;
    this.metadata = builder.metadata;
    this.tags = builder.tags;
    this.authorId = builder.authorId;
    this.context = builder.context;
    this.externalId = builder.externalId;
    this.overwrite = builder.overwrite;
    this.parentId = builder.parentId;
    this.externalUrl = builder.externalUrl;
    this.folderId = builder.folderId;
    this.uploaderId = builder.uploaderId;
    this.sizeInBytes = builder.sizeInBytes;
    this.totalSizeInBytes = builder.totalSizeInBytes;
    this.siteId = builder.siteId;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return {@link AssetCreateType#BUNDLE} for an open bundle, which has no content; empty when unset */
  public java.util.Optional<AssetCreateType> getType() { return java.util.Optional.ofNullable(type); }

  /** @return the asset name, such as the file name; empty when unset */
  public java.util.Optional<String> getName() { return java.util.Optional.ofNullable(name); }

  /** @return the whole content; empty when unset */
  public java.util.Optional<Content> getContent() { return java.util.Optional.ofNullable(content); }

  /** @return the first part of a multipart upload; empty when unset */
  public java.util.Optional<Content> getPart() { return java.util.Optional.ofNullable(part); }

  /** @return a URL CalmLens fetches the content from; empty when unset */
  public java.util.Optional<String> getUrl() { return java.util.Optional.ofNullable(url); }

  /** @return the CDN visibility; the uploader's or the project's default when unset; empty when unset */
  public java.util.Optional<Visibility> getVisibility() { return java.util.Optional.ofNullable(visibility); }

  /** @return processing options; they replace the uploader's; empty when unset */
  public java.util.Optional<ProcessingOptionsParams> getProcessingOptions() { return java.util.Optional.ofNullable(processingOptions); }

  /** @return metadata entries; empty when unset */
  public java.util.Optional<List<MetadataItemParams>> getMetadata() { return java.util.Optional.ofNullable(metadata); }

  /** @return tags for the asset, such as {@code List.of("catalogue", "backpacks")}; empty when unset */
  public java.util.Optional<List<String>> getTags() { return java.util.Optional.ofNullable(tags); }

  /** @return your identifier for who wrote the content; CalmLens only compares it with the author IDs in the context, to tell which posts share a speaker; empty when unset */
  public java.util.Optional<String> getAuthorId() { return java.util.Optional.ofNullable(authorId); }

  /** @return earlier posts in the conversation, oldest first, each referenced by its asset; CalmLens uses the most recent of them; empty when unset */
  public java.util.Optional<ModerationContextParams> getContext() { return java.util.Optional.ofNullable(context); }

  /** @return your identifier for the asset; empty when unset */
  public java.util.Optional<String> getExternalId() { return java.util.Optional.ofNullable(externalId); }

  /** @return whether the upload is a new version of the asset holding {@code externalId}; empty when unset */
  public java.util.Optional<Boolean> getOverwrite() { return java.util.Optional.ofNullable(overwrite); }

  /** @return an open bundle (an asset created with {@code type} {@code bundle}) to add the upload to as one of its parts; empty when unset */
  public java.util.Optional<String> getParentId() { return java.util.Optional.ofNullable(parentId); }

  /** @return your URL for the asset; empty when unset */
  public java.util.Optional<String> getExternalUrl() { return java.util.Optional.ofNullable(externalUrl); }

  /** @return the folder; the uploader's folder, else its site's default folder, when unset, and the project root when cleared: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getFolderId() { return java.util.Optional.ofNullable(folderId == null ? null : folderId.get()); }

  /** @return the uploader to apply: its folder, visibility, file types, size limit, moderation policy and processing options; empty when unset */
  public java.util.Optional<String> getUploaderId() { return java.util.Optional.ofNullable(uploaderId); }

  /** @return the content's size; empty when unset */
  public java.util.Optional<Long> getSizeInBytes() { return java.util.Optional.ofNullable(sizeInBytes); }

  /** @return the whole file's size, checked when a multipart upload starts; empty when unset */
  public java.util.Optional<Long> getTotalSizeInBytes() { return java.util.Optional.ofNullable(totalSizeInBytes); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return (name.equals("folderId") && folderId != null && folderId.isClear()); }

  /** @return the site the content came from, one of the project's sites, so the site's lists include it; uploads through an uploader take its site; empty when unset */
  public java.util.Optional<String> getSiteId() { return java.util.Optional.ofNullable(siteId); }

  /** Builds {@link AssetCreateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable AssetCreateType type;
    private @Nullable String name;
    private @Nullable Content content;
    private @Nullable Content part;
    private @Nullable String url;
    private @Nullable Visibility visibility;
    private @Nullable ProcessingOptionsParams processingOptions;
    private @Nullable List<MetadataItemParams> metadata;
    private @Nullable List<String> tags;
    private @Nullable String authorId;
    private @Nullable ModerationContextParams context;
    private @Nullable String externalId;
    private @Nullable Boolean overwrite;
    private @Nullable String parentId;
    private @Nullable String externalUrl;
    private @Nullable Patch<String> folderId;
    private @Nullable String uploaderId;
    private @Nullable Long sizeInBytes;
    private @Nullable Long totalSizeInBytes;
    private @Nullable String siteId;

    private Builder() {}

    /**
     * Creates an open bundle ({@link AssetCreateType#BUNDLE}), which has no content of its own and
     * is sent without content, part or url. Upload its parts with {@link #setParentId(String)} set
     * to its ID, then complete it with {@code assets().completeBundle}; {@code assets().createBundle}
     * does all three. A bundle not completed within an hour expires.
     *
     * @param value {@link AssetCreateType#BUNDLE}; null unsets it
     * @return this builder
     */
    public Builder setType(@Nullable AssetCreateType value) { this.type = value; return this; }

    /**
     * @param value the asset name, such as the file name
     * @return this builder
     */
    public Builder setName(@Nullable String value) { this.name = value; return this; }

    /**
     * @param value the whole content; null unsets it
     * @return this builder
     */
    public Builder setContent(@Nullable Content value) { this.content = value; return this; }

    /**
     * @param value the first part of a multipart upload; null unsets it
     * @return this builder
     */
    public Builder setPart(@Nullable Content value) { this.part = value; return this; }

    /**
     * @param value a URL CalmLens fetches the content from; null unsets it
     * @return this builder
     */
    public Builder setUrl(@Nullable String value) { this.url = value; return this; }

    /**
     * @param value the CDN visibility; the uploader's or the project's default when unset; null unsets it
     * @return this builder
     */
    public Builder setVisibility(@Nullable Visibility value) { this.visibility = value; return this; }

    /**
     * @param value processing options; they replace the uploader's; null unsets it
     * @return this builder
     */
    public Builder setProcessingOptions(@Nullable ProcessingOptionsParams value) { this.processingOptions = value; return this; }

    /**
     * @param value metadata entries; null unsets it
     * @return this builder
     */
    public Builder setMetadata(@Nullable List<MetadataItemParams> value) { this.metadata = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value tags for the asset, such as {@code List.of("catalogue", "backpacks")}; null unsets it
     * @return this builder
     */
    public Builder setTags(@Nullable List<String> value) { this.tags = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value your identifier for who wrote the content; CalmLens only compares it with the author IDs in the context, to tell which posts share a speaker; null unsets it
     * @return this builder
     */
    public Builder setAuthorId(@Nullable String value) { this.authorId = value; return this; }

    /**
     * @param value earlier posts in the conversation, oldest first, each referenced by its asset; CalmLens uses the most recent of them; null unsets it
     * @return this builder
     */
    public Builder setContext(@Nullable ModerationContextParams value) { this.context = value; return this; }

    /**
     * @param value your identifier for the asset; null unsets it
     * @return this builder
     */
    public Builder setExternalId(@Nullable String value) { this.externalId = value; return this; }

    /**
     * Uploads a new version of the asset holding {@code externalId} rather than refusing the
     * external ID as a duplicate. The new asset takes the external ID over once it is approved
     * (allowed or limited, and not held for review); until then the earlier version keeps it and
     * stays delivered. The earlier version is kept, with {@code replacedByAssetId} naming the new
     * one, and {@code assets().listVersions} lists every version. Needs {@code externalId}.
     *
     * @param value whether to upload a new version; null unsets it
     * @return this builder
     */
    public Builder setOverwrite(@Nullable Boolean value) { this.overwrite = value; return this; }

    /**
     * Adds the upload to an open bundle (an asset created with {@code type} {@code bundle}) as one
     * of its parts. A part takes the bundle's folder and visibility, and the bundle's author unless
     * it names its own; it can't set {@code externalId}, {@code overwrite}, {@code folderId} or
     * {@code visibility}. It is decided with the bundle once the bundle is completed with {@code
     * assets().completeBundle}.
     *
     * @param value the bundle's ID; null unsets it
     * @return this builder
     */
    public Builder setParentId(@Nullable String value) { this.parentId = value; return this; }

    /**
     * @param value your URL for the asset; null unsets it
     * @return this builder
     */
    public Builder setExternalUrl(@Nullable String value) { this.externalUrl = value; return this; }

    /**
     * @param value the folder; the uploader's folder, else its site's default folder, when unset, and the project root when cleared; null unsets it
     * @return this builder
     */
    public Builder setFolderId(@Nullable String value) { this.folderId = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for folderId, clearing it.
     *
     * @return this builder
     */
    public Builder clearFolderId() { this.folderId = Patch.clear(); return this; }

    /**
     * @param value the uploader to apply: its folder, visibility, file types, size limit, moderation policy and processing options; null unsets it
     * @return this builder
     */
    public Builder setUploaderId(@Nullable String value) { this.uploaderId = value; return this; }

    /**
     * @param value the content's size; null unsets it
     * @return this builder
     */
    public Builder setSizeInBytes(@Nullable Long value) { this.sizeInBytes = value; return this; }

    /**
     * @param value the whole file's size, checked when a multipart upload starts; null unsets it
     * @return this builder
     */
    public Builder setTotalSizeInBytes(@Nullable Long value) { this.totalSizeInBytes = value; return this; }

    /**
     * @param value the site the content came from, one of the project's sites, so the site's lists include it; uploads through an uploader take its site; null unsets it
     * @return this builder
     */
    public Builder setSiteId(@Nullable String value) { this.siteId = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AssetCreateParams build() { return checkRequired(new AssetCreateParams(this)); }
  }
}
