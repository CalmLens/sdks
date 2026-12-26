package com.calmlens.params;

import com.calmlens.ErrorCodes;
import com.calmlens.exception.CalmLensException;
import com.calmlens.internal.Patch;
import java.util.List;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/** Options for {@code assets().move}: set the target folder, by its ID or its path, or clear the ID to move the asset to the project root. */
public final class AssetMoveParams extends ApiParams {
  private final @Nullable Patch<String> folderId;
  private final @Nullable UploadFolderParams folder;

  private AssetMoveParams(Builder builder) {
    super(builder);
    this.folderId = builder.folderId;
    this.folder = builder.folder;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the target folder: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getFolderId() { return java.util.Optional.ofNullable(folderId == null ? null : folderId.get()); }

  /** @return the target folder by its path from the project's root, instead of the folder ID; empty when unset */
  public java.util.Optional<UploadFolderParams> getFolder() { return java.util.Optional.ofNullable(folder); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return (name.equals("folderId") && folderId != null && folderId.isClear()); }

  /** Builds {@link AssetMoveParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<String> folderId;
    private @Nullable UploadFolderParams folder;

    private Builder() {}

    /**
     * @param value the target folder; null unsets it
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
     * The folder to move the asset to, by its path from the project's root, instead of the folder ID.
     * With {@code createIfMissing}, the folders that don't exist yet are created, which needs {@code
     * folders:create}; without it, a missing folder is refused with {@code folder/not-found}.
     *
     * @param value the folder's path, and whether to create it; null unsets it
     * @return this builder
     */
    public Builder setFolder(@Nullable UploadFolderParams value) { this.folder = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when neither the folder ID (set or cleared) nor the folder is given
     */
    public AssetMoveParams build() {
      AssetMoveParams params = new AssetMoveParams(this);
      Map<String, @Nullable Object> extra = params.getExtraParams();
      if (folderId == null && folder == null && !extra.containsKey("folderId") && !extra.containsKey("folder"))
        throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "folderId or folder is required", Map.of("missing", List.of("folderId")), 0, null, null, null, null);
      return params;
    }
  }
}
