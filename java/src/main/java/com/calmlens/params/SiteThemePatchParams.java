package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.models.SiteColorScheme;
import org.jspecify.annotations.Nullable;

/** Changes to theme values, as a JSON Merge Patch. */
public final class SiteThemePatchParams extends ApiParams {
  private final @Nullable Patch<SiteColorScheme> colorScheme;
  private final @Nullable Patch<SiteThemePalettePatchParams> light;
  private final @Nullable Patch<SiteThemePalettePatchParams> dark;
  private final @Nullable Patch<Integer> radius;
  private final @Nullable Patch<String> fontFamily;

  private SiteThemePatchParams(Builder builder) {
    super(builder);
    this.colorScheme = builder.colorScheme;
    this.light = builder.light;
    this.dark = builder.dark;
    this.radius = builder.radius;
    this.fontFamily = builder.fontFamily;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return which palette readers see: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<SiteColorScheme> getColorScheme() { return java.util.Optional.ofNullable(colorScheme == null ? null : colorScheme.get()); }

  /** @return changes to the light-mode palette: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<SiteThemePalettePatchParams> getLight() { return java.util.Optional.ofNullable(light == null ? null : light.get()); }

  /** @return changes to the dark-mode palette: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<SiteThemePalettePatchParams> getDark() { return java.util.Optional.ofNullable(dark == null ? null : dark.get()); }

  /** @return the corner radius in pixels, 0 to 24: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getRadius() { return java.util.Optional.ofNullable(radius == null ? null : radius.get()); }

  /** @return a Google Fonts family name, such as {@code Lora}: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getFontFamily() { return java.util.Optional.ofNullable(fontFamily == null ? null : fontFamily.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("colorScheme") && colorScheme != null && colorScheme.isClear())
        || (name.equals("light") && light != null && light.isClear())
        || (name.equals("dark") && dark != null && dark.isClear())
        || (name.equals("radius") && radius != null && radius.isClear())
        || (name.equals("fontFamily") && fontFamily != null && fontFamily.isClear());
  }

  /** Builds {@link SiteThemePatchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<SiteColorScheme> colorScheme;
    private @Nullable Patch<SiteThemePalettePatchParams> light;
    private @Nullable Patch<SiteThemePalettePatchParams> dark;
    private @Nullable Patch<Integer> radius;
    private @Nullable Patch<String> fontFamily;

    private Builder() {}

    /**
     * @param value which palette readers see; null unsets it
     * @return this builder
     */
    public Builder setColorScheme(@Nullable SiteColorScheme value) { this.colorScheme = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for colorScheme, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearColorScheme() { this.colorScheme = Patch.clear(); return this; }

    /**
     * @param value changes to the light-mode palette; null unsets it
     * @return this builder
     */
    public Builder setLight(@Nullable SiteThemePalettePatchParams value) { this.light = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for light, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearLight() { this.light = Patch.clear(); return this; }

    /**
     * @param value changes to the dark-mode palette; null unsets it
     * @return this builder
     */
    public Builder setDark(@Nullable SiteThemePalettePatchParams value) { this.dark = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for dark, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearDark() { this.dark = Patch.clear(); return this; }

    /**
     * @param value the corner radius in pixels, 0 to 24; null unsets it
     * @return this builder
     */
    public Builder setRadius(@Nullable Integer value) { this.radius = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for radius: the default radius.
     *
     * @return this builder
     */
    public Builder clearRadius() { this.radius = Patch.clear(); return this; }

    /**
     * @param value a Google Fonts family name, such as {@code Lora}; null unsets it
     * @return this builder
     */
    public Builder setFontFamily(@Nullable String value) { this.fontFamily = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for fontFamily: the page's font.
     *
     * @return this builder
     */
    public Builder clearFontFamily() { this.fontFamily = Patch.clear(); return this; }

    /** @return the params */
    public SiteThemePatchParams build() { return new SiteThemePatchParams(this); }
  }
}
