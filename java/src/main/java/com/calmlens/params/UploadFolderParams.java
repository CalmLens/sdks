package com.calmlens.params;

import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** A folder named by its path, such as {@code users/123}. */
public final class UploadFolderParams extends ApiParams {
  @Required private final @Nullable String path;
  private final @Nullable Boolean createIfMissing;

  private UploadFolderParams(Builder builder) {
    super(builder);
    this.path = builder.path;
    this.createIfMissing = builder.createIfMissing;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the folder names from the project's root down, separated by slashes; empty when unset */
  public java.util.Optional<String> getPath() { return java.util.Optional.ofNullable(path); }

  /** @return whether to create the folders in {@code path} that don't exist yet; empty when unset */
  public java.util.Optional<Boolean> getCreateIfMissing() { return java.util.Optional.ofNullable(createIfMissing); }

  /** Builds {@link UploadFolderParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String path;
    private @Nullable Boolean createIfMissing;

    private Builder() {}

    /**
     * @param value the folder names from the project's root down, separated by slashes: up to 10 levels. Names match exactly, including their case
     * @return this builder
     */
    public Builder setPath(@Nullable String value) { this.path = value; return this; }

    /**
     * @param value whether to create the folders in {@code path} that don't exist yet; false when unset; null unsets it
     * @return this builder
     */
    public Builder setCreateIfMissing(@Nullable Boolean value) { this.createIfMissing = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public UploadFolderParams build() { return checkRequired(new UploadFolderParams(this)); }
  }
}
