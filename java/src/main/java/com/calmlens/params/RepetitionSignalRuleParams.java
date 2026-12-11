package com.calmlens.params;

import com.calmlens.internal.Required;
import com.calmlens.models.AuthorSignalEffect;
import org.jspecify.annotations.Nullable;

/** The repetition signal: {@code copies} copies of the same or near-identical text or image within {@code windowHours} hours. */
public final class RepetitionSignalRuleParams extends ApiParams {
  @Required private final @Nullable Boolean enabled;
  @Required private final @Nullable Integer copies;
  @Required private final @Nullable Integer windowHours;
  @Required private final @Nullable Boolean acrossAuthors;
  @Required private final @Nullable AuthorSignalEffect effect;
  @Required private final @Nullable Integer durationDays;

  private RepetitionSignalRuleParams(Builder builder) {
    super(builder);
    this.enabled = builder.enabled;
    this.copies = builder.copies;
    this.windowHours = builder.windowHours;
    this.acrossAuthors = builder.acrossAuthors;
    this.effect = builder.effect;
    this.durationDays = builder.durationDays;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether the repetition signal is on; empty when unset */
  public java.util.Optional<Boolean> getEnabled() { return java.util.Optional.ofNullable(enabled); }

  /** @return how many copies of the same text or image within the window give the signal, 2 to 100; empty when unset */
  public java.util.Optional<Integer> getCopies() { return java.util.Optional.ofNullable(copies); }

  /** @return how many hours back copies count, 1 to 168; empty when unset */
  public java.util.Optional<Integer> getWindowHours() { return java.util.Optional.ofNullable(windowHours); }

  /** @return whether copies from other authors count too; empty when unset */
  public java.util.Optional<Boolean> getAcrossAuthors() { return java.util.Optional.ofNullable(acrossAuthors); }

  /** @return what the signal does: give the author a strike, or watch them; empty when unset */
  public java.util.Optional<AuthorSignalEffect> getEffect() { return java.util.Optional.ofNullable(effect); }

  /** @return how many days a watch lasts, 1 to 365; empty when unset */
  public java.util.Optional<Integer> getDurationDays() { return java.util.Optional.ofNullable(durationDays); }

  /** Builds {@link RepetitionSignalRuleParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Boolean enabled;
    private @Nullable Integer copies;
    private @Nullable Integer windowHours;
    private @Nullable Boolean acrossAuthors;
    private @Nullable AuthorSignalEffect effect;
    private @Nullable Integer durationDays;

    private Builder() {}

    /**
     * @param value whether the repetition signal is on; required
     * @return this builder
     */
    public Builder setEnabled(@Nullable Boolean value) { this.enabled = value; return this; }

    /**
     * @param value how many copies of the same text or image within the window give the signal, 2 to 100; required
     * @return this builder
     */
    public Builder setCopies(@Nullable Integer value) { this.copies = value; return this; }

    /**
     * @param value how many hours back copies count, 1 to 168; required
     * @return this builder
     */
    public Builder setWindowHours(@Nullable Integer value) { this.windowHours = value; return this; }

    /**
     * @param value whether copies from other authors count too; required
     * @return this builder
     */
    public Builder setAcrossAuthors(@Nullable Boolean value) { this.acrossAuthors = value; return this; }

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
    public RepetitionSignalRuleParams build() { return checkRequired(new RepetitionSignalRuleParams(this)); }
  }
}
