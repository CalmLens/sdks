package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.AssetBatchOperation;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * Options for {@code assets().batch}: the assets, the operation and the one argument it needs:
 * {@code tags} for {@link AssetBatchOperation#ADD_TAGS} and {@link AssetBatchOperation#REMOVE_TAGS},
 * {@code folderId} for {@link AssetBatchOperation#MOVE} and {@code metadata} for {@link
 * AssetBatchOperation#UPDATE_METADATA}. The API refuses an argument the operation doesn't take.
 */
public final class AssetBatchParams extends ApiParams {
  @Required private final @Nullable List<String> assetIds;
  @Required private final @Nullable AssetBatchOperation operation;
  private final @Nullable List<String> tags;
  private final @Nullable Patch<String> folderId;
  private final @Nullable List<MetadataItemParams> metadata;

  private AssetBatchParams(Builder builder) {
    super(builder);
    this.assetIds = builder.assetIds;
    this.operation = builder.operation;
    this.tags = builder.tags;
    this.folderId = builder.folderId;
    this.metadata = builder.metadata;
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

  /** @return the metadata items to set or, with a null value, remove; empty when unset */
  public java.util.Optional<List<MetadataItemParams>> getMetadata() { return java.util.Optional.ofNullable(metadata); }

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
    private @Nullable List<MetadataItemParams> metadata;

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
     * @param value for {@code update-metadata}: 1 to 100 items, each set by ID, or removed when its value is null; an asset keeps its other items; null unsets it
     * @return this builder
     */
    public Builder setMetadata(@Nullable List<MetadataItemParams> value) { this.metadata = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AssetBatchParams build() { return checkRequired(new AssetBatchParams(this)); }
  }
}
