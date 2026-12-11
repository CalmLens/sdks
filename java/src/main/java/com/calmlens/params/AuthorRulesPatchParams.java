package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.models.AuthorRuleStatus;
import org.jspecify.annotations.Nullable;

/** Changes to the author rule, as a JSON Merge Patch: only the options you set change. */
public final class AuthorRulesPatchParams extends ApiParams {
  private final @Nullable Patch<Boolean> enabled;
  private final @Nullable Patch<Integer> strikes;
  private final @Nullable Patch<Integer> windowDays;
  private final @Nullable Patch<AuthorRuleStatus> status;
  private final @Nullable Patch<Integer> durationDays;

  private AuthorRulesPatchParams(Builder builder) {
    super(builder);
    this.enabled = builder.enabled;
    this.strikes = builder.strikes;
    this.windowDays = builder.windowDays;
    this.status = builder.status;
    this.durationDays = builder.durationDays;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether the rule gives statuses automatically: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getEnabled() { return java.util.Optional.ofNullable(enabled == null ? null : enabled.get()); }

  /** @return how many strikes within the window give the status, 1 to 100: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getStrikes() { return java.util.Optional.ofNullable(strikes == null ? null : strikes.get()); }

  /** @return how many days back strikes count, 1 to 365: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getWindowDays() { return java.util.Optional.ofNullable(windowDays == null ? null : windowDays.get()); }

  /** @return the status the rule gives: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<AuthorRuleStatus> getStatus() { return java.util.Optional.ofNullable(status == null ? null : status.get()); }

  /** @return how many days the status lasts, 1 to 365: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getDurationDays() { return java.util.Optional.ofNullable(durationDays == null ? null : durationDays.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return name.equals("enabled") && enabled != null && enabled.isClear() || name.equals("strikes") && strikes != null && strikes.isClear() || name.equals("windowDays") && windowDays != null && windowDays.isClear() || name.equals("status") && status != null && status.isClear() || name.equals("durationDays") && durationDays != null && durationDays.isClear(); }

  /** Builds {@link AuthorRulesPatchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<Boolean> enabled;
    private @Nullable Patch<Integer> strikes;
    private @Nullable Patch<Integer> windowDays;
    private @Nullable Patch<AuthorRuleStatus> status;
    private @Nullable Patch<Integer> durationDays;

    private Builder() {}

    /**
     * @param value whether the rule gives statuses automatically; null unsets it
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
     * @param value how many strikes within the window give the status, 1 to 100; null unsets it
     * @return this builder
     */
    public Builder setStrikes(@Nullable Integer value) { this.strikes = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for strikes. The API refuses that, as every option is required; clear the whole
     * setting instead to return it to its default.
     *
     * @return this builder
     */
    public Builder clearStrikes() { this.strikes = Patch.clear(); return this; }

    /**
     * @param value how many days back strikes count, 1 to 365; null unsets it
     * @return this builder
     */
    public Builder setWindowDays(@Nullable Integer value) { this.windowDays = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for windowDays. The API refuses that, as every option is required; clear the whole
     * setting instead to return it to its default.
     *
     * @return this builder
     */
    public Builder clearWindowDays() { this.windowDays = Patch.clear(); return this; }

    /**
     * @param value the status the rule gives; null unsets it
     * @return this builder
     */
    public Builder setStatus(@Nullable AuthorRuleStatus value) { this.status = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for status. The API refuses that, as every option is required; clear the whole
     * setting instead to return it to its default.
     *
     * @return this builder
     */
    public Builder clearStatus() { this.status = Patch.clear(); return this; }

    /**
     * @param value how many days the status lasts, 1 to 365; null unsets it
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
    public AuthorRulesPatchParams build() { return checkRequired(new AuthorRulesPatchParams(this)); }
  }
}
