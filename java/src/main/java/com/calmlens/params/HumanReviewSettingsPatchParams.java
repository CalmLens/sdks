package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** Changes to the human review settings, as a JSON Merge Patch: only the options you set change, and a cleared one returns to its default. */
public final class HumanReviewSettingsPatchParams extends ApiParams {
  private final @Nullable Patch<Double> allowedSamplePercent;
  private final @Nullable Patch<Double> restrictedSamplePercent;
  private final @Nullable Patch<Double> uncertaintyMarginPercent;
  private final @Nullable Patch<Boolean> reviewMissingEvidence;

  private HumanReviewSettingsPatchParams(Builder builder) {
    super(builder);
    this.allowedSamplePercent = builder.allowedSamplePercent;
    this.restrictedSamplePercent = builder.restrictedSamplePercent;
    this.uncertaintyMarginPercent = builder.uncertaintyMarginPercent;
    this.reviewMissingEvidence = builder.reviewMissingEvidence;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the share of allowed assets sampled for review, in percent: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Double> getAllowedSamplePercent() { return java.util.Optional.ofNullable(allowedSamplePercent == null ? null : allowedSamplePercent.get()); }

  /** @return the share of restricted assets sampled for review, in percent: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Double> getRestrictedSamplePercent() { return java.util.Optional.ofNullable(restrictedSamplePercent == null ? null : restrictedSamplePercent.get()); }

  /** @return how close to a policy threshold a decision is sent for review, in percentage points: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Double> getUncertaintyMarginPercent() { return java.util.Optional.ofNullable(uncertaintyMarginPercent == null ? null : uncertaintyMarginPercent.get()); }

  /** @return whether decisions missing evidence are sent for review: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getReviewMissingEvidence() { return java.util.Optional.ofNullable(reviewMissingEvidence == null ? null : reviewMissingEvidence.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return name.equals("allowedSamplePercent") && allowedSamplePercent != null && allowedSamplePercent.isClear() || name.equals("restrictedSamplePercent") && restrictedSamplePercent != null && restrictedSamplePercent.isClear() || name.equals("uncertaintyMarginPercent") && uncertaintyMarginPercent != null && uncertaintyMarginPercent.isClear() || name.equals("reviewMissingEvidence") && reviewMissingEvidence != null && reviewMissingEvidence.isClear(); }

  /** Builds {@link HumanReviewSettingsPatchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<Double> allowedSamplePercent;
    private @Nullable Patch<Double> restrictedSamplePercent;
    private @Nullable Patch<Double> uncertaintyMarginPercent;
    private @Nullable Patch<Boolean> reviewMissingEvidence;

    private Builder() {}

    /**
     * @param value the share of allowed assets sampled for review, in percent; null unsets it
     * @return this builder
     */
    public Builder setAllowedSamplePercent(@Nullable Double value) { this.allowedSamplePercent = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for allowedSamplePercent, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearAllowedSamplePercent() { this.allowedSamplePercent = Patch.clear(); return this; }

    /**
     * @param value the share of restricted assets sampled for review, in percent; null unsets it
     * @return this builder
     */
    public Builder setRestrictedSamplePercent(@Nullable Double value) { this.restrictedSamplePercent = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for restrictedSamplePercent, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearRestrictedSamplePercent() { this.restrictedSamplePercent = Patch.clear(); return this; }

    /**
     * @param value how close to a policy threshold a decision is sent for review, in percentage points; null unsets it
     * @return this builder
     */
    public Builder setUncertaintyMarginPercent(@Nullable Double value) { this.uncertaintyMarginPercent = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for uncertaintyMarginPercent, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearUncertaintyMarginPercent() { this.uncertaintyMarginPercent = Patch.clear(); return this; }

    /**
     * @param value whether decisions missing evidence are sent for review; null unsets it
     * @return this builder
     */
    public Builder setReviewMissingEvidence(@Nullable Boolean value) { this.reviewMissingEvidence = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for reviewMissingEvidence, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearReviewMissingEvidence() { this.reviewMissingEvidence = Patch.clear(); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public HumanReviewSettingsPatchParams build() { return checkRequired(new HumanReviewSettingsPatchParams(this)); }
  }
}
