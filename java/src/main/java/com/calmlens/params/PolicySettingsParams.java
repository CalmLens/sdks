package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import java.util.Map;
import org.jspecify.annotations.Nullable;

/** A policy's complete settings, defining every category. To change some of them, use {@link PolicySettingsPatchParams}. */
public final class PolicySettingsParams extends ApiParams {
  @Required private final @Nullable Map<String, PolicyCategorySettingsParams> categorySettings;

  private PolicySettingsParams(Builder builder) {
    super(builder);
    this.categorySettings = builder.categorySettings;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the settings of every category, by category; empty when unset */
  public java.util.Optional<Map<String, PolicyCategorySettingsParams>> getCategorySettings() { return java.util.Optional.ofNullable(categorySettings); }

  /** Builds {@link PolicySettingsParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Map<String, PolicyCategorySettingsParams> categorySettings;

    private Builder() {}

    /**
     * @param value the settings of every category, by category: each of {@code sexual},
     *     {@code violence}, {@code self-harm}, {@code harassment}, {@code hate}, {@code criminal-activity},
     *     {@code personal-information}, {@code profanity} and {@code spam} is required, and
     *     {@code ai-safety} is optional (left out, it is allowed)
     * @return this builder
     */
    public Builder setCategorySettings(@Nullable Map<String, PolicyCategorySettingsParams> value) { this.categorySettings = value == null ? null : java.util.Collections.unmodifiableMap(new java.util.LinkedHashMap<>(value)); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public PolicySettingsParams build() { return checkRequired(new PolicySettingsParams(this)); }
  }
}
