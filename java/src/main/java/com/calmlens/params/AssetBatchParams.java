package com.calmlens.params;

import com.calmlens.internal.Json;
import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.AssetBatchOperation;
import com.calmlens.models.Visibility;
import com.google.gson.annotations.JsonAdapter;
import java.util.List;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/**
 * Options for {@code assets().batch}: the assets, the operation and the one argument it needs:
 * {@code tags} for {@link AssetBatchOperation#ADD_TAGS} and {@link AssetBatchOperation#REMOVE_TAGS},
 * {@code folderId} for {@link AssetBatchOperation#MOVE}, {@code metadata} for {@link
 * AssetBatchOperation#UPDATE_METADATA}, and {@code visibility} for {@link
 * AssetBatchOperation#SET_VISIBILITY}. The API refuses an argument the operation doesn't take.
 */
public final class AssetBatchParams extends ApiParams {
  @Required private final @Nullable List<String> assetIds;
  @Required private final @Nullable AssetBatchOperation operation;
  private final @Nullable List<String> tags;
  private final @Nullable Patch<String> folderId;
  @JsonAdapter(value = Json.MetadataMapAdapter.class, nullSafe = false)
  private final @Nullable Map<String, @Nullable Object> metadata;
  private final @Nullable Visibility visibility;

  private AssetBatchParams(Builder builder) {
    super(builder);
    this.assetIds = builder.assetIds;
    this.operation = builder.operation;
    this.tags = builder.tags;
    this.folderId = builder.folderId;
    this.metadata = builder.metadata;
    this.visibility = builder.visibility;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return 1 to 500 asset IDs; empty when unset */
  public java.util.Optional<List<String>> getAssetIds() { return java.util.Optional.ofNullable(assetIds); }

  /** @return what to do to every asset; empty when unset */
  public java.util.Optional<AssetBatchOperation> getOperation() { return java.util.Optional.ofNullable(operation); }

  /** @return the tags to add or remove; empty when unset */
  public java.util.Optional<List<String>> getTags() { return java.util.Optional.ofNullable(tags); }

  /** @return the folder to move to: empty when unset; a cleared option is sent as null, the project root (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getFolderId() { return java.util.Optional.ofNullable(folderId == null ? null : folderId.get()); }

  /** @return metadata map keyed by field ID to set or, with a null value, remove; empty when unset */
  public java.util.Optional<Map<String, @Nullable Object>> getMetadata() { return java.util.Optional.ofNullable(metadata); }

  /** @return for {@code set-visibility}: CDN visibility to apply; empty when unset */
  public java.util.Optional<Visibility> getVisibility() { return java.util.Optional.ofNullable(visibility); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return name.equals("folderId") && folderId != null && folderId.isClear(); }

  /** Builds {@link AssetBatchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable List<String> assetIds;
    private @Nullable AssetBatchOperation operation;
    private @Nullable List<String> tags;
    private @Nullable Patch<String> folderId;
    private @Nullable Map<String, @Nullable Object> metadata;
    private @Nullable Visibility visibility;

    private Builder() {}

    /**
     * @param value 1 to 500 asset IDs
     * @return this builder
     */
    public Builder setAssetIds(@Nullable List<String> value) { this.assetIds = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value what to do to every asset
     * @return this builder
     */
    public Builder setOperation(@Nullable AssetBatchOperation value) { this.operation = value; return this; }

    /**
     * @param value for {@code add-tags} and {@code remove-tags}: 1 to 50 tags; an asset keeps its other tags; null unsets it
     * @return this builder
     */
    public Builder setTags(@Nullable List<String> value) { this.tags = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value for {@code move}: the folder to move every asset to; null unsets it
     * @return this builder
     */
    public Builder setFolderId(@Nullable String value) { this.folderId = value == null ? null : Patch.value(value); return this; }

    /**
     * For {@code move}: sends null for folderId, moving every asset to the project root.
     *
     * @return this builder
     */
    public Builder clearFolderId() { this.folderId = Patch.clear(); return this; }

    /**
     * @param value for {@code update-metadata}: 1 to 100 keys, each set by field ID, or removed when its value is null; an asset keeps its other entries; null unsets it
     * @return this builder
     */
    public Builder setMetadata(@Nullable Map<String, @Nullable Object> value) { this.metadata = value == null ? null : java.util.Collections.unmodifiableMap(new java.util.LinkedHashMap<>(value)); return this; }

    /**
     * @param value for {@code set-visibility}: CDN visibility to apply; null unsets it
     * @return this builder
     */
    public Builder setVisibility(@Nullable Visibility value) { this.visibility = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AssetBatchParams build() { return checkRequired(new AssetBatchParams(this)); }
  }
}
