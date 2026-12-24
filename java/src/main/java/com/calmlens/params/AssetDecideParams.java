package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.AssetModerationDecision;
import com.calmlens.models.DecisionReason;
import com.calmlens.models.ModerationCategory;
import org.jspecify.annotations.Nullable;

/** Options for {@code assets().decide}: a reviewer's decision and the note recorded with it. Purging deletes the stored content and needs {@code setConfirmPurge(true)}. */
public final class AssetDecideParams extends ApiParams {
  @Required private final @Nullable AssetModerationDecision decision;
  @Required private final @Nullable String note;
  private final @Nullable Boolean confirmPurge;
  private final java.util.@Nullable List<ModerationCategory> categories;
  private final @Nullable DecisionReason reason;

  private AssetDecideParams(Builder builder) {
    super(builder);
    this.decision = builder.decision;
    this.note = builder.note;
    this.confirmPurge = builder.confirmPurge;
    this.categories = builder.categories == null ? null : java.util.List.copyOf(builder.categories);
    this.reason = builder.reason;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the new moderation decision; empty when unset */
  public java.util.Optional<AssetModerationDecision> getDecision() { return java.util.Optional.ofNullable(decision); }

  /** @return why the reviewer decided this, 1 to 1499 characters after trimming; empty when unset */
  public java.util.Optional<String> getNote() { return java.util.Optional.ofNullable(note); }

  /** @return must be true to purge: the content is deleted and can't be restored; empty when unset */
  public java.util.Optional<Boolean> getConfirmPurge() { return java.util.Optional.ofNullable(confirmPurge); }

  /** @return the categories the reviewer says the asset breaks, each once; empty when unset */
  public java.util.Optional<java.util.List<ModerationCategory>> getCategories() { return java.util.Optional.ofNullable(categories); }

  /** @return why, when no category says it; empty when unset */
  public java.util.Optional<DecisionReason> getReason() { return java.util.Optional.ofNullable(reason); }

  /** Builds {@link AssetDecideParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable AssetModerationDecision decision;
    private @Nullable String note;
    private @Nullable Boolean confirmPurge;
    private java.util.@Nullable List<ModerationCategory> categories;
    private @Nullable DecisionReason reason;

    private Builder() {}

    /**
     * @param value the new moderation decision
     * @return this builder
     */
    public Builder setDecision(@Nullable AssetModerationDecision value) { this.decision = value; return this; }

    /**
     * @param value why the reviewer decided this, 1 to 1499 characters after trimming
     * @return this builder
     */
    public Builder setNote(@Nullable String value) { this.note = value; return this; }

    /**
     * @param value must be true to purge: the content is deleted and can't be restored; null unsets it
     * @return this builder
     */
    public Builder setConfirmPurge(@Nullable Boolean value) { this.confirmPurge = value; return this; }

    /**
     * @param value the categories the reviewer says the asset breaks, each once. They are kept with
     *     the decision in the asset's history and sent as the decision event's {@code categories}; null unsets it
     * @return this builder
     */
    public Builder setCategories(java.util.@Nullable List<ModerationCategory> value) { this.categories = value; return this; }

    /**
     * @param value why, when no category says it; null unsets it
     * @return this builder
     */
    public Builder setReason(@Nullable DecisionReason value) { this.reason = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AssetDecideParams build() { return checkRequired(new AssetDecideParams(this)); }
  }
}
