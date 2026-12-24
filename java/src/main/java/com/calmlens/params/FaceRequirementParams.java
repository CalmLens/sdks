package com.calmlens.params;

import com.calmlens.models.IfNotEvaluated;
import org.jspecify.annotations.Nullable;

/** How many faces an uploaded image must show to be delivered; set {@code min}, {@code max} or both. */
public final class FaceRequirementParams extends ApiParams {
  private final @Nullable Integer min;
  private final @Nullable Integer max;
  private final @Nullable IfNotEvaluated ifNotEvaluated;

  private FaceRequirementParams(Builder builder) {
    super(builder);
    this.min = builder.min;
    this.max = builder.max;
    this.ifNotEvaluated = builder.ifNotEvaluated;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the fewest faces the image may show; empty when unset */
  public java.util.Optional<Integer> getMin() { return java.util.Optional.ofNullable(min); }

  /** @return the most faces the image may show; empty when unset */
  public java.util.Optional<Integer> getMax() { return java.util.Optional.ofNullable(max); }

  /** @return what happens to an image that couldn't be checked; empty when unset */
  public java.util.Optional<IfNotEvaluated> getIfNotEvaluated() { return java.util.Optional.ofNullable(ifNotEvaluated); }

  /** Builds {@link FaceRequirementParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Integer min;
    private @Nullable Integer max;
    private @Nullable IfNotEvaluated ifNotEvaluated;

    private Builder() {}

    /**
     * @param value the fewest faces, 0 to 100; null unsets it
     * @return this builder
     */
    public Builder setMin(@Nullable Integer value) { this.min = value; return this; }

    /**
     * @param value the most faces, 0 to 100; null unsets it
     * @return this builder
     */
    public Builder setMax(@Nullable Integer value) { this.max = value; return this; }

    /**
     * @param value what happens to an image that couldn't be checked, {@code refuse} by default; null unsets it
     * @return this builder
     */
    public Builder setIfNotEvaluated(@Nullable IfNotEvaluated value) { this.ifNotEvaluated = value; return this; }

    /**
     * @return the params
     */
    public FaceRequirementParams build() { return checkRequired(new FaceRequirementParams(this)); }
  }
}
