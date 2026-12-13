package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** Which processing features run. */
public final class DetectionFeaturesParams extends ApiParams {
  private final @Nullable Patch<FeatureOptionsParams> personDetection;
  private final @Nullable Patch<FaceDetectionOptionsParams> faceDetection;

  private DetectionFeaturesParams(Builder builder) {
    super(builder);
    this.personDetection = builder.personDetection;
    this.faceDetection = builder.faceDetection;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return person detection: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<FeatureOptionsParams> getPersonDetection() { return java.util.Optional.ofNullable(personDetection == null ? null : personDetection.get()); }

  /** @return face detection: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<FaceDetectionOptionsParams> getFaceDetection() { return java.util.Optional.ofNullable(faceDetection == null ? null : faceDetection.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return (name.equals("personDetection") && personDetection != null && personDetection.isClear()) || (name.equals("faceDetection") && faceDetection != null && faceDetection.isClear()); }

  /** Builds {@link DetectionFeaturesParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<FeatureOptionsParams> personDetection;
    private @Nullable Patch<FaceDetectionOptionsParams> faceDetection;

    private Builder() {}

    /**
     * @param value person detection; null unsets it
     * @return this builder
     */
    public Builder setPersonDetection(@Nullable FeatureOptionsParams value) { this.personDetection = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for personDetection, clearing it.
     *
     * @return this builder
     */
    public Builder clearPersonDetection() { this.personDetection = Patch.clear(); return this; }

    /**
     * @param value face detection; null unsets it
     * @return this builder
     */
    public Builder setFaceDetection(@Nullable FaceDetectionOptionsParams value) { this.faceDetection = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for faceDetection, clearing it.
     *
     * @return this builder
     */
    public Builder clearFaceDetection() { this.faceDetection = Patch.clear(); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public DetectionFeaturesParams build() { return checkRequired(new DetectionFeaturesParams(this)); }
  }
}
