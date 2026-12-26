package com.calmlens.params;

import com.calmlens.internal.Json;
import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.Visibility;
import com.google.gson.annotations.JsonAdapter;
import java.util.List;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/** Options for {@code text().classify}. */
public final class TextClassifyParams extends ApiParams {
  @Required private final @Nullable String text;
  private final @Nullable String name;
  private final @Nullable Visibility visibility;
  private final @Nullable ProcessingOptionsParams processingOptions;
  @JsonAdapter(value = Json.MetadataMapAdapter.class, nullSafe = false)
  private final @Nullable Map<String, @Nullable Object> metadata;
  private final @Nullable List<String> tags;
  private final @Nullable String altText;
  private final @Nullable String authorId;
  private final @Nullable ModerationContextParams context;
  private final @Nullable String externalId;
  private final @Nullable Boolean overwrite;
  private final @Nullable Boolean returnExisting;
  private final @Nullable String parentId;
  private final @Nullable String externalUrl;
  private final @Nullable Patch<String> folderId;
  private final @Nullable UploadFolderParams folder;
  private final @Nullable String uploaderId;
  private final @Nullable String policyId;

  private TextClassifyParams(Builder builder) {
    super(builder);
    this.text = builder.text;
    this.name = builder.name;
    this.visibility = builder.visibility;
    this.processingOptions = builder.processingOptions;
    this.metadata = builder.metadata;
    this.tags = builder.tags;
    this.altText = builder.altText;
    this.authorId = builder.authorId;
    this.context = builder.context;
    this.externalId = builder.externalId;
    this.overwrite = builder.overwrite;
    this.returnExisting = builder.returnExisting;
    this.parentId = builder.parentId;
    this.externalUrl = builder.externalUrl;
    this.folderId = builder.folderId;
    this.folder = builder.folder;
    this.uploaderId = builder.uploaderId;
    this.policyId = builder.policyId;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the text to classify; empty when unset */
  public java.util.Optional<String> getText() { return java.util.Optional.ofNullable(text); }

  /** @return the asset name; {@code text} when unset; empty when unset */
  public java.util.Optional<String> getName() { return java.util.Optional.ofNullable(name); }

  /** @return the CDN visibility; the uploader's or the project's default when unset; empty when unset */
  public java.util.Optional<Visibility> getVisibility() { return java.util.Optional.ofNullable(visibility); }

  /** @return processing options; they replace the uploader's; empty when unset */
  public java.util.Optional<ProcessingOptionsParams> getProcessingOptions() { return java.util.Optional.ofNullable(processingOptions); }

  /** @return metadata map keyed by metadata field ID; empty when unset */
  public java.util.Optional<Map<String, @Nullable Object>> getMetadata() { return java.util.Optional.ofNullable(metadata); }

  /** @return tags for the asset, such as {@code List.of("catalogue", "backpacks")}; empty when unset */
  public java.util.Optional<List<String>> getTags() { return java.util.Optional.ofNullable(tags); }

  /** @return short accessible description of the asset; empty when unset */
  public java.util.Optional<String> getAltText() { return java.util.Optional.ofNullable(altText); }

  /** @return your identifier for who wrote the content; CalmLens only compares it with the author IDs in the context, to tell which posts share a speaker; empty when unset */
  public java.util.Optional<String> getAuthorId() { return java.util.Optional.ofNullable(authorId); }

  /** @return earlier posts in the conversation, oldest first, each referenced by its asset; CalmLens uses the most recent of them; empty when unset */
  public java.util.Optional<ModerationContextParams> getContext() { return java.util.Optional.ofNullable(context); }

  /** @return your identifier for the asset; empty when unset */
  public java.util.Optional<String> getExternalId() { return java.util.Optional.ofNullable(externalId); }

  /** @return whether the text is a new version of the asset holding {@code externalId}; empty when unset */
  public java.util.Optional<Boolean> getOverwrite() { return java.util.Optional.ofNullable(overwrite); }

  /** @return whether to return the asset that already has {@code externalId} instead of refusing the upload; empty when unset */
  public java.util.Optional<Boolean> getReturnExisting() { return java.util.Optional.ofNullable(returnExisting); }

  /** @return an open bundle (an asset created with {@code type} {@code bundle}) to add the upload to as one of its sub-assets; empty when unset */
  public java.util.Optional<String> getParentId() { return java.util.Optional.ofNullable(parentId); }

  /** @return your URL for the asset; empty when unset */
  public java.util.Optional<String> getExternalUrl() { return java.util.Optional.ofNullable(externalUrl); }

  /** @return the folder; the uploader's folder, else its project's default folder, when unset, and the project root when cleared: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getFolderId() { return java.util.Optional.ofNullable(folderId == null ? null : folderId.get()); }

  /** @return the folder to put the asset in, by its path from the project's root, instead of the folder ID; empty when unset */
  public java.util.Optional<UploadFolderParams> getFolder() { return java.util.Optional.ofNullable(folder); }

  /** @return the uploader to apply: its folder, visibility, file types, size limit, moderation policy and processing options; empty when unset */
  public java.util.Optional<String> getUploaderId() { return java.util.Optional.ofNullable(uploaderId); }

  /** @return one of your organisation's moderation policies to moderate this upload with, instead of the uploader's and the project's; empty when unset */
  public java.util.Optional<String> getPolicyId() { return java.util.Optional.ofNullable(policyId); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return (name.equals("folderId") && folderId != null && folderId.isClear()); }

  /** Builds {@link TextClassifyParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String text;
    private @Nullable String name;
    private @Nullable Visibility visibility;
    private @Nullable ProcessingOptionsParams processingOptions;
    private @Nullable Map<String, @Nullable Object> metadata;
    private @Nullable List<String> tags;
    private @Nullable String altText;
    private @Nullable String authorId;
    private @Nullable ModerationContextParams context;
    private @Nullable String externalId;
    private @Nullable Boolean overwrite;
    private @Nullable Boolean returnExisting;
    private @Nullable String parentId;
    private @Nullable String externalUrl;
    private @Nullable Patch<String> folderId;
    private @Nullable UploadFolderParams folder;
    private @Nullable String uploaderId;
    private @Nullable String policyId;

    private Builder() {}

    /**
     * @param value the text to classify
     * @return this builder
     */
    public Builder setText(@Nullable String value) { this.text = value; return this; }

    /**
     * @param value the asset name; {@code text} when unset; null unsets it
     * @return this builder
     */
    public Builder setName(@Nullable String value) { this.name = value; return this; }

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
     * @param value metadata map keyed by metadata field ID; null unsets it
     * @return this builder
     */
    public Builder setMetadata(@Nullable Map<String, @Nullable Object> value) { this.metadata = value == null ? null : java.util.Collections.unmodifiableMap(new java.util.LinkedHashMap<>(value)); return this; }

    /**
     * @param value tags for the asset, such as {@code List.of("catalogue", "backpacks")}; null unsets it
     * @return this builder
     */
    public Builder setTags(@Nullable List<String> value) { this.tags = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value short accessible description of the asset; null unsets it
     * @return this builder
     */
    public Builder setAltText(@Nullable String value) { this.altText = value; return this; }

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
     * Classifies the text as a new version of the asset holding {@code externalId}, as {@link
     * AssetCreateParams.Builder#setOverwrite(Boolean)} does. Needs {@code externalId}.
     *
     * @param value whether to upload a new version; null unsets it
     * @return this builder
     */
    public Builder setOverwrite(@Nullable Boolean value) { this.overwrite = value; return this; }

    /**
     * Returns the asset that already has this {@code externalId}, as {@link
     * AssetCreateParams.Builder#setReturnExisting(Boolean)} does. Needs {@code externalId}.
     *
     * @param value whether to return the existing asset; null unsets it
     * @return this builder
     */
    public Builder setReturnExisting(@Nullable Boolean value) { this.returnExisting = value; return this; }

    /**
     * Adds the upload to an open bundle (an asset created with {@code type} {@code bundle}) as one
     * of its sub-assets. A sub-asset takes the bundle's folder and visibility, and the bundle's author unless
     * it names its own; it can't set {@code externalId}, {@code overwrite}, {@code returnExisting},
     * {@code folderId}, {@code folder} or {@code visibility}. It is decided with the bundle once the bundle is completed with {@code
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
     * @param value the folder; the uploader's folder, else its project's default folder, when unset, and the project root when cleared; null unsets it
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
     * The folder to put the asset in, by its path from the project's root, instead of the folder ID.
     * With {@code createIfMissing}, the folders that don't exist yet are created, which needs {@code
     * folders:create}; without it, a missing folder is refused with {@code folder/not-found}.
     *
     * @param value the folder's path, and whether to create it; null unsets it
     * @return this builder
     */
    public Builder setFolder(@Nullable UploadFolderParams value) { this.folder = value; return this; }

    /**
     * @param value the uploader to apply: its folder, visibility, file types, size limit, moderation policy and processing options; null unsets it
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
    public TextClassifyParams build() { return checkRequired(new TextClassifyParams(this)); }
  }
}
