package com.calmlens.models;

import java.util.Optional;

/**
 * An uploader's settings for uploads of one file type.
 */
public final class UploaderTypeSettings extends CalmLensObject {
  private Long maxSizeInBytes;

  private UploaderTypeSettings() {}

  /** @return largest upload of the type it accepts; empty uses the uploader's own limit */
  public Optional<Long> getMaxSizeInBytes() { return Optional.ofNullable(maxSizeInBytes); }
}
