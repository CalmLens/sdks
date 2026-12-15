package com.calmlens.params;

import com.calmlens.models.ProjectUsagePeriodKind;
import org.jspecify.annotations.Nullable;

/** Options for {@code projects().retrieveUsage}. */
public final class RetrieveProjectUsageOptions extends ApiParams {
  private final @Nullable ProjectUsagePeriodKind period;

  private RetrieveProjectUsageOptions(Builder builder) {
    super(builder);
    this.period = builder.period;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return time period to summarise ({@code month} or {@code year}); empty when unset */
  public java.util.Optional<ProjectUsagePeriodKind> getPeriod() { return java.util.Optional.ofNullable(period); }

  /** Builds {@link RetrieveProjectUsageOptions}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable ProjectUsagePeriodKind period;

    private Builder() {}

    /**
     * @param value time period to summarise: {@code month} for the current billing period (default), or {@code year} for the past year; null unsets it
     * @return this builder
     */
    public Builder setPeriod(@Nullable ProjectUsagePeriodKind value) { this.period = value; return this; }

    /**
     * @return the params
     */
    public RetrieveProjectUsageOptions build() { return checkRequired(new RetrieveProjectUsageOptions(this)); }
  }
}
