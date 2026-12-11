package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.models.AuthorSignalEffect;
import org.jspecify.annotations.Nullable;

/** Changes to the velocity signal, as a JSON Merge Patch: only the options you set change. */
public final class VelocitySignalRulePatchParams extends ApiParams {
  private final @Nullable Patch<Boolean> enabled;
  private final @Nullable Patch<Integer> uploads;
  private final @Nullable Patch<Integer> windowMinutes;
  private final @Nullable Patch<AuthorSignalEffect> effect;
  private final @Nullable Patch<Integer> durationDays;

  private VelocitySignalRulePatchParams(Builder builder) {
    super(builder);
    this.enabled = builder.enabled;
    this.uploads = builder.uploads;
    this.windowMinutes = builder.windowMinutes;
    this.effect = builder.effect;
    this.durationDays = builder.durationDays;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether the velocity signal is on: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getEnabled() { return java.util.Optional.ofNullable(enabled == null ? null : enabled.get()); }

  /** @return how many uploads within the window give the signal, 5 to 1000: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getUploads() { return java.util.Optional.ofNullable(uploads == null ? null : uploads.get()); }

  /** @return how many minutes back uploads count, 1 to 1440: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getWindowMinutes() { return java.util.Optional.ofNullable(windowMinutes == null ? null : windowMinutes.get()); }

  /** @return what the signal does: give the author a strike, or watch them: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<AuthorSignalEffect> getEffect() { return java.util.Optional.ofNullable(effect == null ? null : effect.get()); }

  /** @return how many days a watch lasts, 1 to 365: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getDurationDays() { return java.util.Optional.ofNullable(durationDays == null ? null : durationDays.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return name.equals("enabled") && enabled != null && enabled.isClear() || name.equals("uploads") && uploads != null && uploads.isClear() || name.equals("windowMinutes") && windowMinutes != null && windowMinutes.isClear() || name.equals("effect") && effect != null && effect.isClear() || name.equals("durationDays") && durationDays != null && durationDays.isClear(); }

  /** Builds {@link VelocitySignalRulePatchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<Boolean> enabled;
    private @Nullable Patch<Integer> uploads;
    private @Nullable Patch<Integer> windowMinutes;
    private @Nullable Patch<AuthorSignalEffect> effect;
    private @Nullable Patch<Integer> durationDays;

    private Builder() {}

    /**
     * @param value whether the velocity signal is on; null unsets it
     * @return this builder
     */
    public Builder setEnabled(@Nullable Boolean value) { this.enabled = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for enabled. The API refuses that, as every option is required; clear the whole
     * setting instead to return it to its default.
     *
     * @return this builder
     */
    public Builder clearEnabled() { this.enabled = Patch.clear(); return this; }

    /**
     * @param value how many uploads within the window give the signal, 5 to 1000; null unsets it
     * @return this builder
     */
    public Builder setUploads(@Nullable Integer value) { this.uploads = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for uploads. The API refuses that, as every option is required; clear the whole
     * setting instead to return it to its default.
     *
     * @return this builder
     */
    public Builder clearUploads() { this.uploads = Patch.clear(); return this; }

    /**
     * @param value how many minutes back uploads count, 1 to 1440; null unsets it
     * @return this builder
     */
    public Builder setWindowMinutes(@Nullable Integer value) { this.windowMinutes = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for windowMinutes. The API refuses that, as every option is required; clear the whole
     * setting instead to return it to its default.
     *
     * @return this builder
     */
    public Builder clearWindowMinutes() { this.windowMinutes = Patch.clear(); return this; }

    /**
     * @param value what the signal does: give the author a strike, or watch them; null unsets it
     * @return this builder
     */
    public Builder setEffect(@Nullable AuthorSignalEffect value) { this.effect = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for effect. The API refuses that, as every option is required; clear the whole
     * setting instead to return it to its default.
     *
     * @return this builder
     */
    public Builder clearEffect() { this.effect = Patch.clear(); return this; }

    /**
     * @param value how many days a watch lasts, 1 to 365; null unsets it
     * @return this builder
     */
    public Builder setDurationDays(@Nullable Integer value) { this.durationDays = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for durationDays. The API refuses that, as every option is required; clear the whole
     * setting instead to return it to its default.
     *
     * @return this builder
     */
    public Builder clearDurationDays() { this.durationDays = Patch.clear(); return this; }

    /** @return the params */
    public VelocitySignalRulePatchParams build() { return checkRequired(new VelocitySignalRulePatchParams(this)); }
  }
}
