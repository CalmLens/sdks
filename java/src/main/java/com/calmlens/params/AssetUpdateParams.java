package com.calmlens.params;

import com.calmlens.internal.Json;
import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.Visibility;
import com.google.gson.annotations.JsonAdapter;
import java.util.List;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/** Options for {@code assets().update}; unset options keep their value, and {@code clearX()} clears one. */
public final class AssetUpdateParams extends ApiParams {
  private final @Nullable String name;
  private final @Nullable Patch<String> externalId;
  private final @Nullable Patch<String> externalUrl;
  @JsonAdapter(value = Json.PatchMetadataMapAdapter.class, nullSafe = false)
  private final @Nullable Patch<Map<String, @Nullable Object>> metadata;
  private final @Nullable Patch<List<String>> tags;
  private final @Nullable Patch<List<String>> autoTags;
  private final @Nullable Patch<String> altText;
  private final @Nullable Patch<Visibility> visibility;

  private AssetUpdateParams(Builder builder) {
    super(builder);
    this.name = builder.name;
    this.externalId = builder.externalId;
    this.externalUrl = builder.externalUrl;
    this.metadata = builder.metadata;
    this.tags = builder.tags;
    this.autoTags = builder.autoTags;
    this.altText = builder.altText;
    this.visibility = builder.visibility;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the new name; an asset always has one, so it can't be cleared; empty when unset */
  public java.util.Optional<String> getName() { return java.util.Optional.ofNullable(name); }

  /** @return your identifier for the asset: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getExternalId() { return java.util.Optional.ofNullable(externalId == null ? null : externalId.get()); }

  /** @return your URL for the asset: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getExternalUrl() { return java.util.Optional.ofNullable(externalUrl == null ? null : externalUrl.get()); }

  /** @return metadata map keyed by field ID, replacing the current entries: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Map<String, @Nullable Object>> getMetadata() { return java.util.Optional.ofNullable(metadata == null ? null : metadata.get()); }

  /** @return the tags, replacing the current ones: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<List<String>> getTags() { return java.util.Optional.ofNullable(tags == null ? null : tags.get()); }

  /** @return the automatic tags, replacing the current ones: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<List<String>> getAutoTags() { return java.util.Optional.ofNullable(autoTags == null ? null : autoTags.get()); }

  /** @return the alt text: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getAltText() { return java.util.Optional.ofNullable(altText == null ? null : altText.get()); }

  /** @return the CDN visibility: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Visibility> getVisibility() { return java.util.Optional.ofNullable(visibility == null ? null : visibility.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return (name.equals("externalId") && externalId != null && externalId.isClear()) || (name.equals("externalUrl") && externalUrl != null && externalUrl.isClear()) || (name.equals("metadata") && metadata != null && metadata.isClear()) || (name.equals("tags") && tags != null && tags.isClear()) || (name.equals("autoTags") && autoTags != null && autoTags.isClear()) || (name.equals("altText") && altText != null && altText.isClear()) || (name.equals("visibility") && visibility != null && visibility.isClear()); }

  /** Builds {@link AssetUpdateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String name;
    private @Nullable Patch<String> externalId;
    private @Nullable Patch<String> externalUrl;
    private @Nullable Patch<Map<String, @Nullable Object>> metadata;
    private @Nullable Patch<List<String>> tags;
    private @Nullable Patch<List<String>> autoTags;
    private @Nullable Patch<String> altText;
    private @Nullable Patch<Visibility> visibility;

    private Builder() {}

    /**
     * @param value the new name; an asset always has one, so it can't be cleared; null unsets it
     * @return this builder
     */
    public Builder setName(@Nullable String value) { this.name = value; return this; }

    /**
     * @param value your identifier for the asset; null unsets it
     * @return this builder
     */
    public Builder setExternalId(@Nullable String value) { this.externalId = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for externalId, clearing it.
     *
     * @return this builder
     */
    public Builder clearExternalId() { this.externalId = Patch.clear(); return this; }

    /**
     * @param value your URL for the asset; null unsets it
     * @return this builder
     */
    public Builder setExternalUrl(@Nullable String value) { this.externalUrl = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for externalUrl, clearing it.
     *
     * @return this builder
     */
    public Builder clearExternalUrl() { this.externalUrl = Patch.clear(); return this; }

    /**
     * @param value metadata map keyed by field ID, replacing the current entries; null unsets it
     * @return this builder
     */
    public Builder setMetadata(@Nullable Map<String, @Nullable Object> value) { this.metadata = value == null ? null : Patch.value(java.util.Collections.unmodifiableMap(new java.util.LinkedHashMap<>(value))); return this; }

    /**
     * Sends null for metadata, clearing it.
     *
     * @return this builder
     */
    public Builder clearMetadata() { this.metadata = Patch.clear(); return this; }

    /**
     * @param value the tags, replacing the current ones; null unsets it
     * @return this builder
     */
    public Builder setTags(@Nullable List<String> value) { this.tags = value == null ? null : Patch.value(java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value))); return this; }

    /**
     * Sends null for tags, clearing it.
     *
     * @return this builder
     */
    public Builder clearTags() { this.tags = Patch.clear(); return this; }

    /**
     * @param value the automatic tags, replacing the current ones; null unsets it
     * @return this builder
     */
    public Builder setAutoTags(@Nullable List<String> value) { this.autoTags = value == null ? null : Patch.value(java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value))); return this; }

    /**
     * Sends null for autoTags, clearing it.
     *
     * @return this builder
     */
    public Builder clearAutoTags() { this.autoTags = Patch.clear(); return this; }

    /**
     * @param value a short description of the asset for people who can't see or hear it; null unsets it
     * @return this builder
     */
    public Builder setAltText(@Nullable String value) { this.altText = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for altText, clearing it.
     *
     * @return this builder
     */
    public Builder clearAltText() { this.altText = Patch.clear(); return this; }

    /**
     * @param value the CDN visibility; null unsets it
     * @return this builder
     */
    public Builder setVisibility(@Nullable Visibility value) { this.visibility = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for visibility, clearing it.
     *
     * @return this builder
     */
    public Builder clearVisibility() { this.visibility = Patch.clear(); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AssetUpdateParams build() { return checkRequired(new AssetUpdateParams(this)); }
  }
}
