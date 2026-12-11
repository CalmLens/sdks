package com.calmlens.params;

import com.calmlens.internal.Patch;
import org.jspecify.annotations.Nullable;

/** Changes to the bot and spam signals, as a JSON Merge Patch: each signal merges option by option. */
public final class AuthorSignalRulesPatchParams extends ApiParams {
  private final @Nullable Patch<VelocitySignalRulePatchParams> velocity;
  private final @Nullable Patch<RepetitionSignalRulePatchParams> repetition;

  private AuthorSignalRulesPatchParams(Builder builder) {
    super(builder);
    this.velocity = builder.velocity;
    this.repetition = builder.repetition;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return changes to the velocity signal: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<VelocitySignalRulePatchParams> getVelocity() { return java.util.Optional.ofNullable(velocity == null ? null : velocity.get()); }

  /** @return changes to the repetition signal: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<RepetitionSignalRulePatchParams> getRepetition() { return java.util.Optional.ofNullable(repetition == null ? null : repetition.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return name.equals("velocity") && velocity != null && velocity.isClear() || name.equals("repetition") && repetition != null && repetition.isClear(); }

  /** Builds {@link AuthorSignalRulesPatchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<VelocitySignalRulePatchParams> velocity;
    private @Nullable Patch<RepetitionSignalRulePatchParams> repetition;

    private Builder() {}

    /**
     * @param value changes to the velocity signal; null unsets it
     * @return this builder
     */
    public Builder setVelocity(@Nullable VelocitySignalRulePatchParams value) { this.velocity = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for velocity. The API refuses that, as every option is required; clear the whole
     * setting instead to return it to its default.
     *
     * @return this builder
     */
    public Builder clearVelocity() { this.velocity = Patch.clear(); return this; }

    /**
     * @param value changes to the repetition signal; null unsets it
     * @return this builder
     */
    public Builder setRepetition(@Nullable RepetitionSignalRulePatchParams value) { this.repetition = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for repetition. The API refuses that, as every option is required; clear the whole
     * setting instead to return it to its default.
     *
     * @return this builder
     */
    public Builder clearRepetition() { this.repetition = Patch.clear(); return this; }

    /** @return the params */
    public AuthorSignalRulesPatchParams build() { return checkRequired(new AuthorSignalRulesPatchParams(this)); }
  }
}
