package com.calmlens.params;

import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** Preview. Bot and spam signals: what CalmLens does when an author posts faster than a person plausibly could ({@code velocity}) or repeats the same content ({@code repetition}). */
public final class AuthorSignalRulesParams extends ApiParams {
  @Required private final @Nullable VelocitySignalRuleParams velocity;
  @Required private final @Nullable RepetitionSignalRuleParams repetition;

  private AuthorSignalRulesParams(Builder builder) {
    super(builder);
    this.velocity = builder.velocity;
    this.repetition = builder.repetition;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the velocity signal; empty when unset */
  public java.util.Optional<VelocitySignalRuleParams> getVelocity() { return java.util.Optional.ofNullable(velocity); }

  /** @return the repetition signal; empty when unset */
  public java.util.Optional<RepetitionSignalRuleParams> getRepetition() { return java.util.Optional.ofNullable(repetition); }

  /** Builds {@link AuthorSignalRulesParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable VelocitySignalRuleParams velocity;
    private @Nullable RepetitionSignalRuleParams repetition;

    private Builder() {}

    /**
     * @param value the velocity signal; required
     * @return this builder
     */
    public Builder setVelocity(@Nullable VelocitySignalRuleParams value) { this.velocity = value; return this; }

    /**
     * @param value the repetition signal; required
     * @return this builder
     */
    public Builder setRepetition(@Nullable RepetitionSignalRuleParams value) { this.repetition = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AuthorSignalRulesParams build() { return checkRequired(new AuthorSignalRulesParams(this)); }
  }
}
