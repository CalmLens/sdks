package com.calmlens.params;

import com.calmlens.internal.Required;
import com.calmlens.models.AuthorRuleStatus;
import org.jspecify.annotations.Nullable;

/** Preview. The author rule: authors who collect {@code strikes} strikes within {@code windowDays} days become {@code status} for {@code durationDays} days. */
public final class AuthorRulesParams extends ApiParams {
  @Required private final @Nullable Boolean enabled;
  @Required private final @Nullable Integer strikes;
  @Required private final @Nullable Integer windowDays;
  @Required private final @Nullable AuthorRuleStatus status;
  @Required private final @Nullable Integer durationDays;

  private AuthorRulesParams(Builder builder) {
    super(builder);
    this.enabled = builder.enabled;
    this.strikes = builder.strikes;
    this.windowDays = builder.windowDays;
    this.status = builder.status;
    this.durationDays = builder.durationDays;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether the rule gives statuses automatically; empty when unset */
  public java.util.Optional<Boolean> getEnabled() { return java.util.Optional.ofNullable(enabled); }

  /** @return how many strikes within the window give the status, 1 to 100; empty when unset */
  public java.util.Optional<Integer> getStrikes() { return java.util.Optional.ofNullable(strikes); }

  /** @return how many days back strikes count, 1 to 365; empty when unset */
  public java.util.Optional<Integer> getWindowDays() { return java.util.Optional.ofNullable(windowDays); }

  /** @return the status the rule gives; empty when unset */
  public java.util.Optional<AuthorRuleStatus> getStatus() { return java.util.Optional.ofNullable(status); }

  /** @return how many days the status lasts, 1 to 365; empty when unset */
  public java.util.Optional<Integer> getDurationDays() { return java.util.Optional.ofNullable(durationDays); }

  /** Builds {@link AuthorRulesParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Boolean enabled;
    private @Nullable Integer strikes;
    private @Nullable Integer windowDays;
    private @Nullable AuthorRuleStatus status;
    private @Nullable Integer durationDays;

    private Builder() {}

    /**
     * @param value whether the rule gives statuses automatically; required
     * @return this builder
     */
    public Builder setEnabled(@Nullable Boolean value) { this.enabled = value; return this; }

    /**
     * @param value how many strikes within the window give the status, 1 to 100; required
     * @return this builder
     */
    public Builder setStrikes(@Nullable Integer value) { this.strikes = value; return this; }

    /**
     * @param value how many days back strikes count, 1 to 365; required
     * @return this builder
     */
    public Builder setWindowDays(@Nullable Integer value) { this.windowDays = value; return this; }

    /**
     * @param value the status the rule gives; required
     * @return this builder
     */
    public Builder setStatus(@Nullable AuthorRuleStatus value) { this.status = value; return this; }

    /**
     * @param value how many days the status lasts, 1 to 365; required
     * @return this builder
     */
    public Builder setDurationDays(@Nullable Integer value) { this.durationDays = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AuthorRulesParams build() { return checkRequired(new AuthorRulesParams(this)); }
  }
}
