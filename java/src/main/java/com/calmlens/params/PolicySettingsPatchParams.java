package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/** Changes to a policy's settings, as a JSON Merge Patch: only the categories and options you set change. The patched settings must still define every category. */
public final class PolicySettingsPatchParams extends ApiParams {
  private final @Nullable Map<String, PolicyCategorySettingsPatchParams> categorySettings;

  private PolicySettingsPatchParams(Builder builder) {
    super(builder);
    this.categorySettings = builder.categorySettings;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the changes to each category's settings, by category; categories left out keep their settings; empty when unset */
  public java.util.Optional<Map<String, PolicyCategorySettingsPatchParams>> getCategorySettings() { return java.util.Optional.ofNullable(categorySettings); }

  /** Builds {@link PolicySettingsPatchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Map<String, PolicyCategorySettingsPatchParams> categorySettings;

    private Builder() {}

    /**
     * @param value the changes to each category's settings, by category; categories left out keep their settings; null unsets it
     * @return this builder
     */
    public Builder setCategorySettings(@Nullable Map<String, PolicyCategorySettingsPatchParams> value) { this.categorySettings = value == null ? null : java.util.Collections.unmodifiableMap(new java.util.LinkedHashMap<>(value)); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public PolicySettingsPatchParams build() { return checkRequired(new PolicySettingsPatchParams(this)); }
  }
}
