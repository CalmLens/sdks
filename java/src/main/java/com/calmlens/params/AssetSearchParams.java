package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.AssetModerationStatus;
import com.calmlens.models.SearchMode;
import org.jspecify.annotations.Nullable;

/** Options for {@code assets().search}. */
public final class AssetSearchParams extends ApiParams {
  @Required private final @Nullable String query;
  private final @Nullable Integer pageSize;
  private final @Nullable SearchMode mode;
  private final @Nullable String uploaderId;
  private final @Nullable String folderId;
  private final @Nullable String accept;
  private final @Nullable AssetModerationStatus decision;
  private final @Nullable String cursor;

  private AssetSearchParams(Builder builder) {
    super(builder);
    this.query = builder.query;
    this.pageSize = builder.pageSize;
    this.mode = builder.mode;
    this.uploaderId = builder.uploaderId;
    this.folderId = builder.folderId;
    this.accept = builder.accept;
    this.decision = builder.decision;
    this.cursor = builder.cursor;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the text to search for; empty when unset */
  public java.util.Optional<String> getQuery() { return java.util.Optional.ofNullable(query); }

  /** @return how many of the best matches to return, 1 to 20 (default 10); empty when unset */
  public java.util.Optional<Integer> getPageSize() { return java.util.Optional.ofNullable(pageSize); }

  /** @return how to search; {@code hybrid} when unset; empty when unset */
  public java.util.Optional<SearchMode> getMode() { return java.util.Optional.ofNullable(mode); }

  /** @return only assets uploaded through this uploader; empty when unset */
  public java.util.Optional<String> getUploaderId() { return java.util.Optional.ofNullable(uploaderId); }

  /** @return folder ID (and its sub-folders) to restrict search results to; empty when unset */
  public java.util.Optional<String> getFolderId() { return java.util.Optional.ofNullable(folderId); }

  /** @return comma-separated file types to limit results to: asset types, MIME types or extensions (such as {@code image,video/mp4,.pdf}); empty when unset */
  public java.util.Optional<String> getAccept() { return java.util.Optional.ofNullable(accept); }

  /** @return only assets with this moderation status or decision; empty when unset */
  public java.util.Optional<AssetModerationStatus> getDecision() { return java.util.Optional.ofNullable(decision); }

  /** @return cursor from a previous search response's {@code nextCursor}; empty when unset */
  public java.util.Optional<String> getCursor() { return java.util.Optional.ofNullable(cursor); }

  /** Builds {@link AssetSearchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String query;
    private @Nullable Integer pageSize;
    private @Nullable SearchMode mode;
    private @Nullable String uploaderId;
    private @Nullable String folderId;
    private @Nullable String accept;
    private @Nullable AssetModerationStatus decision;
    private @Nullable String cursor;

    private Builder() {}

    /**
     * @param value the text to search for
     * @return this builder
     */
    public Builder setQuery(@Nullable String value) { this.query = value; return this; }

    /**
     * @param value how many of the best matches to return, 1 to 20 (default 10); null unsets it
     * @return this builder
     */
    public Builder setPageSize(@Nullable Integer value) { this.pageSize = value; return this; }

    /**
     * @param value how to search; {@code hybrid} when unset; null unsets it
     * @return this builder
     */
    public Builder setMode(@Nullable SearchMode value) { this.mode = value; return this; }

    /**
     * @param value only assets uploaded through this uploader; null unsets it
     * @return this builder
     */
    public Builder setUploaderId(@Nullable String value) { this.uploaderId = value; return this; }

    /**
     * @param value folder ID (and its sub-folders) to restrict search results to; null unsets it
     * @return this builder
     */
    public Builder setFolderId(@Nullable String value) { this.folderId = value; return this; }

    /**
     * @param value comma-separated file types to limit results to: asset types, MIME types or extensions (such as {@code image,video/mp4,.pdf}); null unsets it
     * @return this builder
     */
    public Builder setAccept(@Nullable String value) { this.accept = value; return this; }

    /**
     * @param value only assets with this moderation status or decision; null unsets it
     * @return this builder
     */
    public Builder setDecision(@Nullable AssetModerationStatus value) { this.decision = value; return this; }

    /**
     * @param value cursor from a previous search response's {@code nextCursor}; null unsets it
     * @return this builder
     */
    public Builder setCursor(@Nullable String value) { this.cursor = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AssetSearchParams build() { return checkRequired(new AssetSearchParams(this)); }
  }
}
