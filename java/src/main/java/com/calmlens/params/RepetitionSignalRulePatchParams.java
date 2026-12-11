package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.models.AuthorSignalEffect;
import org.jspecify.annotations.Nullable;

/** Changes to the repetition signal, as a JSON Merge Patch: only the options you set change. */
public final class RepetitionSignalRulePatchParams extends ApiParams {
  private final @Nullable Patch<Boolean> enabled;
  private final @Nullable Patch<Integer> copies;
  private final @Nullable Patch<Integer> windowHours;
  private final @Nullable Patch<Boolean> acrossAuthors;
  private final @Nullable Patch<AuthorSignalEffect> effect;
  private final @Nullable Patch<Integer> durationDays;

  private RepetitionSignalRulePatchParams(Builder builder) {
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

  /** @return whether the repetition signal is on: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getEnabled() { return java.util.Optional.ofNullable(enabled == null ? null : enabled.get()); }

  /** @return how many copies of the same text or image within the window give the signal, 2 to 100: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getCopies() { return java.util.Optional.ofNullable(copies == null ? null : copies.get()); }

  /** @return how many hours back copies count, 1 to 168: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getWindowHours() { return java.util.Optional.ofNullable(windowHours == null ? null : windowHours.get()); }

  /** @return whether copies from other authors count too: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getAcrossAuthors() { return java.util.Optional.ofNullable(acrossAuthors == null ? null : acrossAuthors.get()); }

  /** @return what the signal does: give the author a strike, or watch them: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<AuthorSignalEffect> getEffect() { return java.util.Optional.ofNullable(effect == null ? null : effect.get()); }

  /** @return how many days a watch lasts, 1 to 365: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getDurationDays() { return java.util.Optional.ofNullable(durationDays == null ? null : durationDays.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return name.equals("enabled") && enabled != null && enabled.isClear() || name.equals("copies") && copies != null && copies.isClear() || name.equals("windowHours") && windowHours != null && windowHours.isClear() || name.equals("acrossAuthors") && acrossAuthors != null && acrossAuthors.isClear() || name.equals("effect") && effect != null && effect.isClear() || name.equals("durationDays") && durationDays != null && durationDays.isClear(); }

  /** Builds {@link RepetitionSignalRulePatchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<Boolean> enabled;
    private @Nullable Patch<Integer> copies;
    private @Nullable Patch<Integer> windowHours;
    private @Nullable Patch<Boolean> acrossAuthors;
    private @Nullable Patch<AuthorSignalEffect> effect;
    private @Nullable Patch<Integer> durationDays;

    private Builder() {}

    /**
     * @param value whether the repetition signal is on; null unsets it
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
     * @param value how many copies of the same text or image within the window give the signal, 2 to 100; null unsets it
     * @return this builder
     */
    public Builder setCopies(@Nullable Integer value) { this.copies = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for copies. The API refuses that, as every option is required; clear the whole
     * setting instead to return it to its default.
     *
     * @return this builder
     */
    public Builder clearCopies() { this.copies = Patch.clear(); return this; }

    /**
     * @param value how many hours back copies count, 1 to 168; null unsets it
     * @return this builder
     */
    public Builder setWindowHours(@Nullable Integer value) { this.windowHours = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for windowHours. The API refuses that, as every option is required; clear the whole
     * setting instead to return it to its default.
     *
     * @return this builder
     */
    public Builder clearWindowHours() { this.windowHours = Patch.clear(); return this; }

    /**
     * @param value whether copies from other authors count too; null unsets it
     * @return this builder
     */
    public Builder setAcrossAuthors(@Nullable Boolean value) { this.acrossAuthors = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for acrossAuthors. The API refuses that, as every option is required; clear the whole
     * setting instead to return it to its default.
     *
     * @return this builder
     */
    public Builder clearAcrossAuthors() { this.acrossAuthors = Patch.clear(); return this; }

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
    public RepetitionSignalRulePatchParams build() { return checkRequired(new RepetitionSignalRulePatchParams(this)); }
  }
}
