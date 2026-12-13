package com.calmlens.params;

import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** Person or face detection to run on a stored image. */
public final class AssetClassifyFeaturesParams extends ApiParams {
  @Required private final DetectionFeaturesParams features;

  private AssetClassifyFeaturesParams(Builder builder) {
    super(builder);
    this.features = builder.features;
  }

  /** @return requested detections */
  public DetectionFeaturesParams getFeatures() { return features; }
  /** @return a builder */
  public static Builder builder() { return new Builder(); }

  /** Builds the request. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable DetectionFeaturesParams features;
    private Builder() {}
    /** @param value detections to add
     * @return this builder */
    public Builder setFeatures(DetectionFeaturesParams value) { features = value; return this; }
    /** @return request options */
    public AssetClassifyFeaturesParams build() { return checkRequired(new AssetClassifyFeaturesParams(this)); }
  }
}
