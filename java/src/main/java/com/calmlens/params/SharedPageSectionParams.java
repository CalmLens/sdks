package com.calmlens.params;

import java.util.List;
import org.jspecify.annotations.Nullable;

/** A folder, or up to 100 assets, for a shared page to show: set one of the two. */
public final class SharedPageSectionParams extends ApiParams {
  private final @Nullable String title;
  private final @Nullable String folderId;
  private final @Nullable Boolean includeSubfolders;
  private final @Nullable List<String> assetIds;

  private SharedPageSectionParams(Builder builder) {
    super(builder);
    this.title = builder.title;
    this.folderId = builder.folderId;
    this.includeSubfolders = builder.includeSubfolders;
    this.assetIds = builder.assetIds;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the section's heading, up to 120 characters; empty when unset */
  public java.util.Optional<String> getTitle() { return java.util.Optional.ofNullable(title); }

  /** @return the folder to show, including files added to it later; empty when unset */
  public java.util.Optional<String> getFolderId() { return java.util.Optional.ofNullable(folderId); }

  /** @return whether the folder's subfolders open too (default true); empty when unset */
  public java.util.Optional<Boolean> getIncludeSubfolders() { return java.util.Optional.ofNullable(includeSubfolders); }

  /** @return 1 to 100 asset IDs to show; empty when unset */
  public java.util.Optional<List<String>> getAssetIds() { return java.util.Optional.ofNullable(assetIds); }

  /** Builds {@link SharedPageSectionParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String title;
    private @Nullable String folderId;
    private @Nullable Boolean includeSubfolders;
    private @Nullable List<String> assetIds;

    private Builder() {}

    /**
     * @param value the section's heading, up to 120 characters; null unsets it
     * @return this builder
     */
    public Builder setTitle(@Nullable String value) { this.title = value; return this; }

    /**
     * @param value the folder to show, including files added to it later; null unsets it
     * @return this builder
     */
    public Builder setFolderId(@Nullable String value) { this.folderId = value; return this; }

    /**
     * @param value whether the folder's subfolders open too (default true); null unsets it
     * @return this builder
     */
    public Builder setIncludeSubfolders(@Nullable Boolean value) { this.includeSubfolders = value; return this; }

    /**
     * @param value 1 to 100 asset IDs to show; null unsets it
     * @return this builder
     */
    public Builder setAssetIds(@Nullable List<String> value) { this.assetIds = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public SharedPageSectionParams build() { return checkRequired(new SharedPageSectionParams(this)); }
  }
}
