package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** Options for {@code assets().list} and {@code assets().iterate}. */
public final class AssetListParams extends ApiParams {
  private final @Nullable String cursor;
  private final @Nullable Integer pageSize;
  private final @Nullable String sort;
  private final @Nullable String filter;
  private final @Nullable Boolean trashed;
  private final @Nullable String siteId;
  private final @Nullable String uploaderId;

  private AssetListParams(Builder builder) {
    super(builder);
    this.cursor = builder.cursor;
    this.pageSize = builder.pageSize;
    this.sort = builder.sort;
    this.filter = builder.filter;
    this.trashed = builder.trashed;
    this.siteId = builder.siteId;
    this.uploaderId = builder.uploaderId;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the previous page's {@code nextCursor}; empty when unset */
  public java.util.Optional<String> getCursor() { return java.util.Optional.ofNullable(cursor); }

  /** @return items per page, 1 to 100 (default 50); empty when unset */
  public java.util.Optional<Integer> getPageSize() { return java.util.Optional.ofNullable(pageSize); }

  /** @return comma-separated fields, each ascending unless prefixed with {@code -}, such as {@code -createdAt,id}; empty when unset */
  public java.util.Optional<String> getSort() { return java.util.Optional.ofNullable(sort); }

  /** @return an RSQL filter such as {@code classification.status==completed}, or {@code folderId==fldr_...} ({@code folderId==null} for the project root); empty when unset */
  public java.util.Optional<String> getFilter() { return java.util.Optional.ofNullable(filter); }

  /** @return true to list only the assets in the trash (in the folders where the key holds {@code assets:trash}), false or unset for the others; empty when unset */
  public java.util.Optional<Boolean> getTrashed() { return java.util.Optional.ofNullable(trashed); }

  /** @return only assets that came from this site; empty when unset */
  public java.util.Optional<String> getSiteId() { return java.util.Optional.ofNullable(siteId); }

  /** @return only assets uploaded through this uploader; empty when unset */
  public java.util.Optional<String> getUploaderId() { return java.util.Optional.ofNullable(uploaderId); }

  /** Builds {@link AssetListParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String cursor;
    private @Nullable Integer pageSize;
    private @Nullable String sort;
    private @Nullable String filter;
    private @Nullable Boolean trashed;
    private @Nullable String siteId;
    private @Nullable String uploaderId;

    private Builder() {}

    /**
     * @param value the previous page's {@code nextCursor}; null unsets it
     * @return this builder
     */
    public Builder setCursor(@Nullable String value) { this.cursor = value; return this; }

    /**
     * @param value items per page, 1 to 100 (default 50); null unsets it
     * @return this builder
     */
    public Builder setPageSize(@Nullable Integer value) { this.pageSize = value; return this; }

    /**
     * @param value comma-separated fields, each ascending unless prefixed with {@code -}, such as {@code -createdAt,id}; null unsets it
     * @return this builder
     */
    public Builder setSort(@Nullable String value) { this.sort = value; return this; }

    /**
     * @param value an RSQL filter such as {@code classification.status==completed}, or {@code folderId==fldr_...} ({@code folderId==null} for the project root); null unsets it
     * @return this builder
     */
    public Builder setFilter(@Nullable String value) { this.filter = value; return this; }

    /**
     * Lists the project's trash instead of its other assets. Assets replaced by a newer version
     * ({@code overwrite}) are never listed; read them with {@code assets().listVersions}.
     *
     * @param value true to list only the assets in the trash (in the folders where the key holds {@code assets:trash}); null unsets it
     * @return this builder
     */
    public Builder setTrashed(@Nullable Boolean value) { this.trashed = value; return this; }

    /**
     * @param value only assets that came from this site; null unsets it
     * @return this builder
     */
    public Builder setSiteId(@Nullable String value) { this.siteId = value; return this; }

    /**
     * @param value only assets uploaded through this uploader; null unsets it
     * @return this builder
     */
    public Builder setUploaderId(@Nullable String value) { this.uploaderId = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AssetListParams build() { return checkRequired(new AssetListParams(this)); }
  }
}
