package com.calmlens.params;

import com.calmlens.internal.Json;
import com.google.gson.annotations.JsonAdapter;
import java.util.List;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/**
 * One sub-asset of {@code assets().createBundle}: content or a URL, with the fields a sub-asset may have. A
 * sub-asset takes its bundle's folder and visibility, and the bundle's author unless it names its own;
 * it has no external ID of its own.
 */
public final class BundleSubAssetParams extends ApiParams {
  private final @Nullable String name;
  private final @Nullable Content content;
  private final @Nullable String url;
  private final @Nullable ProcessingOptionsParams processingOptions;
  @JsonAdapter(value = Json.MetadataMapAdapter.class, nullSafe = false)
  private final @Nullable Map<String, @Nullable Object> metadata;
  private final @Nullable List<String> tags;
  private final @Nullable String altText;
  private final @Nullable String authorId;
  private final @Nullable ModerationContextParams context;
  private final @Nullable String externalUrl;

  private BundleSubAssetParams(Builder builder) {
    super(builder);
    this.name = builder.name;
    this.content = builder.content;
    this.url = builder.url;
    this.processingOptions = builder.processingOptions;
    this.metadata = builder.metadata;
    this.tags = builder.tags;
    this.altText = builder.altText;
    this.authorId = builder.authorId;
    this.context = builder.context;
    this.externalUrl = builder.externalUrl;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the sub-asset's name, such as the file name; a file's name when unset; empty when unset */
  public java.util.Optional<String> getName() { return java.util.Optional.ofNullable(name); }

  /** @return the whole content; empty when unset */
  public java.util.Optional<Content> getContent() { return java.util.Optional.ofNullable(content); }

  /** @return a URL CalmLens fetches the content from; empty when unset */
  public java.util.Optional<String> getUrl() { return java.util.Optional.ofNullable(url); }

  /** @return processing options; empty when unset */
  public java.util.Optional<ProcessingOptionsParams> getProcessingOptions() { return java.util.Optional.ofNullable(processingOptions); }

  /** @return metadata map keyed by metadata field ID; empty when unset */
  public java.util.Optional<Map<String, @Nullable Object>> getMetadata() { return java.util.Optional.ofNullable(metadata); }

  /** @return tags for the sub-asset; empty when unset */
  public java.util.Optional<List<String>> getTags() { return java.util.Optional.ofNullable(tags); }

  /** @return short accessible description of the sub-asset; empty when unset */
  public java.util.Optional<String> getAltText() { return java.util.Optional.ofNullable(altText); }

  /** @return your identifier for who wrote the sub-asset; the bundle's when unset; empty when unset */
  public java.util.Optional<String> getAuthorId() { return java.util.Optional.ofNullable(authorId); }

  /** @return earlier posts in the conversation, oldest first; empty when unset */
  public java.util.Optional<ModerationContextParams> getContext() { return java.util.Optional.ofNullable(context); }

  /** @return your URL for the sub-asset; empty when unset */
  public java.util.Optional<String> getExternalUrl() { return java.util.Optional.ofNullable(externalUrl); }

  /** Builds {@link BundleSubAssetParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String name;
    private @Nullable Content content;
    private @Nullable String url;
    private @Nullable ProcessingOptionsParams processingOptions;
    private @Nullable Map<String, @Nullable Object> metadata;
    private @Nullable List<String> tags;
    private @Nullable String altText;
    private @Nullable String authorId;
    private @Nullable ModerationContextParams context;
    private @Nullable String externalUrl;

    private Builder() {}

    /**
     * @param value the sub-asset's name, such as the file name; a file's name when unset; null unsets it
     * @return this builder
     */
    public Builder setName(@Nullable String value) { this.name = value; return this; }

    /**
     * @param value the whole content; null unsets it
     * @return this builder
     */
    public Builder setContent(@Nullable Content value) { this.content = value; return this; }

    /**
     * @param value a URL CalmLens fetches the content from; null unsets it
     * @return this builder
     */
    public Builder setUrl(@Nullable String value) { this.url = value; return this; }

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
     * @param value tags for the sub-asset; null unsets it
     * @return this builder
     */
    public Builder setTags(@Nullable List<String> value) { this.tags = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value short accessible description of the sub-asset; null unsets it
     * @return this builder
     */
    public Builder setAltText(@Nullable String value) { this.altText = value; return this; }

    /**
     * @param value your identifier for who wrote the sub-asset; the bundle's when unset; null unsets it
     * @return this builder
     */
    public Builder setAuthorId(@Nullable String value) { this.authorId = value; return this; }

    /**
     * @param value earlier posts in the conversation, oldest first; null unsets it
     * @return this builder
     */
    public Builder setContext(@Nullable ModerationContextParams value) { this.context = value; return this; }

    /**
     * @param value your URL for the sub-asset; null unsets it
     * @return this builder
     */
    public Builder setExternalUrl(@Nullable String value) { this.externalUrl = value; return this; }

    /** @return the params */
    public BundleSubAssetParams build() { return checkRequired(new BundleSubAssetParams(this)); }
  }
}
