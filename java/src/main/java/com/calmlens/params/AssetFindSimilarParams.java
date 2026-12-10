package com.calmlens.params;

import com.calmlens.models.SimilarAssetsMode;
import org.jspecify.annotations.Nullable;

/** Options for {@code assets().findSimilar}. */
public final class AssetFindSimilarParams extends ApiParams {
  private final @Nullable SimilarAssetsMode mode;
  private final @Nullable String siteId;
  private final @Nullable Integer pageSize;

  private AssetFindSimilarParams(Builder builder) {
    super(builder);
    this.mode = builder.mode;
    this.siteId = builder.siteId;
    this.pageSize = builder.pageSize;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return how to compare: {@code similar} (default) by what the content shows or says, {@code duplicates} by the image's perceptual hash; empty when unset */
  public java.util.Optional<SimilarAssetsMode> getMode() { return java.util.Optional.ofNullable(mode); }

  /** @return only assets that came from this site; empty when unset */
  public java.util.Optional<String> getSiteId() { return java.util.Optional.ofNullable(siteId); }

  /** @return how many of the closest assets to return, 1 to 20 (default 10); empty when unset */
  public java.util.Optional<Integer> getPageSize() { return java.util.Optional.ofNullable(pageSize); }

  /** Builds {@link AssetFindSimilarParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable SimilarAssetsMode mode;
    private @Nullable String siteId;
    private @Nullable Integer pageSize;

    private Builder() {}

    /**
     * @param value how to compare: {@code similar} (default) or {@code duplicates}; null unsets it
     * @return this builder
     */
    public Builder setMode(@Nullable SimilarAssetsMode value) { this.mode = value; return this; }

    /**
     * @param value only assets that came from this site; null unsets it
     * @return this builder
     */
    public Builder setSiteId(@Nullable String value) { this.siteId = value; return this; }

    /**
     * @param value how many of the closest assets to return, 1 to 20 (default 10); null unsets it
     * @return this builder
     */
    public Builder setPageSize(@Nullable Integer value) { this.pageSize = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AssetFindSimilarParams build() { return checkRequired(new AssetFindSimilarParams(this)); }
  }
}
