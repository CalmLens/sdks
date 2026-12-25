package com.calmlens.params;

import org.jspecify.annotations.Nullable;

/** An uploader's settings for uploads of one file type; those left out use the uploader's own. */
public final class UploaderTypeSettingsParams extends ApiParams {
  private final @Nullable Long maxSizeInBytes;

  private UploaderTypeSettingsParams(Builder builder) {
    super(builder);
    this.maxSizeInBytes = builder.maxSizeInBytes;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the largest upload of the type it accepts; empty when unset */
  public java.util.Optional<Long> getMaxSizeInBytes() { return java.util.Optional.ofNullable(maxSizeInBytes); }

  /** Builds {@link UploaderTypeSettingsParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Long maxSizeInBytes;

    private Builder() {}

    /**
     * @param value the largest upload of the type it accepts; null unsets it
     * @return this builder
     */
    public Builder setMaxSizeInBytes(@Nullable Long value) { this.maxSizeInBytes = value; return this; }

    /** @return the params */
    public UploaderTypeSettingsParams build() { return new UploaderTypeSettingsParams(this); }
  }
}
