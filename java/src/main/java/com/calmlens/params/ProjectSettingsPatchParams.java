package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** Options for {@code projectSettings().patch}: settings left out keep their values. */
public final class ProjectSettingsPatchParams extends ApiParams {
  private final @Nullable Integer revision;
  @Required private final @Nullable ProjectSettingsValuesPatchParams settings;
  private final @Nullable Double searchIndexingBudgetUnits;

  private ProjectSettingsPatchParams(Builder builder) {
    super(builder);
    this.revision = builder.revision;
    this.settings = builder.settings;
    this.searchIndexingBudgetUnits = builder.searchIndexingBudgetUnits;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the revision you read, so a concurrent edit is refused; empty when unset */
  public java.util.Optional<Integer> getRevision() { return java.util.Optional.ofNullable(revision); }

  /** @return the changes to make; empty when unset */
  public java.util.Optional<ProjectSettingsValuesPatchParams> getSettings() { return java.util.Optional.ofNullable(settings); }

  /** @return the most indexing units you accept for the project's existing media, needed when turning on {@code aiMediaSearchEnabled}; empty when unset */
  public java.util.Optional<Double> getSearchIndexingBudgetUnits() { return java.util.Optional.ofNullable(searchIndexingBudgetUnits); }

  /** Builds {@link ProjectSettingsPatchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Integer revision;
    private @Nullable ProjectSettingsValuesPatchParams settings;
    private @Nullable Double searchIndexingBudgetUnits;

    private Builder() {}

    /**
     * @param value the revision you read, so a concurrent edit is refused; null unsets it
     * @return this builder
     */
    public Builder setRevision(@Nullable Integer value) { this.revision = value; return this; }

    /**
     * @param value the changes to make
     * @return this builder
     */
    public Builder setSettings(@Nullable ProjectSettingsValuesPatchParams value) { this.settings = value; return this; }

    /**
     * @param value the most indexing units you accept for the project's existing media, needed when turning on {@code aiMediaSearchEnabled}; null unsets it
     * @return this builder
     */
    public Builder setSearchIndexingBudgetUnits(@Nullable Double value) { this.searchIndexingBudgetUnits = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public ProjectSettingsPatchParams build() { return checkRequired(new ProjectSettingsPatchParams(this)); }
  }
}
