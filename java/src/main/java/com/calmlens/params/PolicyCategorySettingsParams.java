package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.PolicyAction;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** One category's settings. */
public final class PolicyCategorySettingsParams extends ApiParams {
  @Required private final @Nullable PolicyAction action;
  @Required private final @Nullable List<PolicyRuleParams> allowances;
  @Required private final @Nullable List<PolicyRuleParams> restrictions;
  private final @Nullable Boolean mask;
  private final @Nullable Boolean review;

  private PolicyCategorySettingsParams(Builder builder) {
    super(builder);
    this.action = builder.action;
    this.allowances = builder.allowances;
    this.restrictions = builder.restrictions;
    this.mask = builder.mask;
    this.review = builder.review;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the category's action; empty when unset */
  public java.util.Optional<PolicyAction> getAction() { return java.util.Optional.ofNullable(action); }

  /** @return rules that relax the action; empty when unset */
  public java.util.Optional<List<PolicyRuleParams>> getAllowances() { return java.util.Optional.ofNullable(allowances); }

  /** @return rules that tighten it; empty when unset */
  public java.util.Optional<List<PolicyRuleParams>> getRestrictions() { return java.util.Optional.ofNullable(restrictions); }

  /** @return profanity only: whether to hide strong swear words in text from the people it is shown to; empty when unset */
  public java.util.Optional<Boolean> getMask() { return java.util.Optional.ofNullable(mask); }

  /** @return whether content also joins the human review queue when the category's own action applies, whatever the action does with it meanwhile; empty when unset */
  public java.util.Optional<Boolean> getReview() { return java.util.Optional.ofNullable(review); }

  /** Builds {@link PolicyCategorySettingsParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable PolicyAction action;
    private @Nullable List<PolicyRuleParams> allowances;
    private @Nullable List<PolicyRuleParams> restrictions;
    private @Nullable Boolean mask;
    private @Nullable Boolean review;

    private Builder() {}

    /**
     * @param value the category's action
     * @return this builder
     */
    public Builder setAction(@Nullable PolicyAction value) { this.action = value; return this; }

    /**
     * @param value rules that relax the action
     * @return this builder
     */
    public Builder setAllowances(@Nullable List<PolicyRuleParams> value) { this.allowances = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value rules that tighten it
     * @return this builder
     */
    public Builder setRestrictions(@Nullable List<PolicyRuleParams> value) { this.restrictions = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value profanity only: whether to hide strong swear words in text from the people it is shown to; null unsets it
     * @return this builder
     */
    public Builder setMask(@Nullable Boolean value) { this.mask = value; return this; }

    /**
     * @param value whether content also joins the human review queue when the category's own action applies, whatever the action does with it meanwhile; null unsets it
     * @return this builder
     */
    public Builder setReview(@Nullable Boolean value) { this.review = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public PolicyCategorySettingsParams build() { return checkRequired(new PolicyCategorySettingsParams(this)); }
  }
}
