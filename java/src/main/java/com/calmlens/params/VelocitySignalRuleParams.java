package com.calmlens.params;

import com.calmlens.internal.Required;
import com.calmlens.models.AuthorSignalEffect;
import org.jspecify.annotations.Nullable;

/** The velocity signal: an author posting {@code uploads} uploads within {@code windowMinutes} minutes. */
public final class VelocitySignalRuleParams extends ApiParams {
  @Required private final @Nullable Boolean enabled;
  @Required private final @Nullable Integer uploads;
  @Required private final @Nullable Integer windowMinutes;
  @Required private final @Nullable AuthorSignalEffect effect;
  @Required private final @Nullable Integer durationDays;

  private VelocitySignalRuleParams(Builder builder) {
    super(builder);
    this.enabled = builder.enabled;
    this.uploads = builder.uploads;
    this.windowMinutes = builder.windowMinutes;
    this.effect = builder.effect;
    this.durationDays = builder.durationDays;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether the velocity signal is on; empty when unset */
  public java.util.Optional<Boolean> getEnabled() { return java.util.Optional.ofNullable(enabled); }

  /** @return how many uploads within the window give the signal, 5 to 1000; empty when unset */
  public java.util.Optional<Integer> getUploads() { return java.util.Optional.ofNullable(uploads); }

  /** @return how many minutes back uploads count, 1 to 1440; empty when unset */
  public java.util.Optional<Integer> getWindowMinutes() { return java.util.Optional.ofNullable(windowMinutes); }

  /** @return what the signal does: give the author a strike, or watch them; empty when unset */
  public java.util.Optional<AuthorSignalEffect> getEffect() { return java.util.Optional.ofNullable(effect); }

  /** @return how many days a watch lasts, 1 to 365; empty when unset */
  public java.util.Optional<Integer> getDurationDays() { return java.util.Optional.ofNullable(durationDays); }

  /** Builds {@link VelocitySignalRuleParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Boolean enabled;
    private @Nullable Integer uploads;
    private @Nullable Integer windowMinutes;
    private @Nullable AuthorSignalEffect effect;
    private @Nullable Integer durationDays;

    private Builder() {}

    /**
     * @param value whether the velocity signal is on; required
     * @return this builder
     */
    public Builder setEnabled(@Nullable Boolean value) { this.enabled = value; return this; }

    /**
     * @param value how many uploads within the window give the signal, 5 to 1000; required
     * @return this builder
     */
    public Builder setUploads(@Nullable Integer value) { this.uploads = value; return this; }

    /**
     * @param value how many minutes back uploads count, 1 to 1440; required
     * @return this builder
     */
    public Builder setWindowMinutes(@Nullable Integer value) { this.windowMinutes = value; return this; }

    /**
     * @param value what the signal does: give the author a strike, or watch them; required
     * @return this builder
     */
    public Builder setEffect(@Nullable AuthorSignalEffect value) { this.effect = value; return this; }

    /**
     * @param value how many days a watch lasts, 1 to 365; required
     * @return this builder
     */
    public Builder setDurationDays(@Nullable Integer value) { this.durationDays = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public VelocitySignalRuleParams build() { return checkRequired(new VelocitySignalRuleParams(this)); }
  }
}
