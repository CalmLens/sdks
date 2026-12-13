package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.models.SiteColorScheme;
import org.jspecify.annotations.Nullable;

/**
 * Theme values to set; anything left unset stays as it is, or takes its default on a new project. A cleared
 * value keeps the default. A palette given replaces that whole palette.
 */
public final class SiteThemeParams extends ApiParams {
  private final @Nullable SiteColorScheme colorScheme;
  private final @Nullable SiteThemePaletteParams light;
  private final @Nullable SiteThemePaletteParams dark;
  private final @Nullable Patch<Integer> radius;
  private final @Nullable Patch<String> fontFamily;

  private SiteThemeParams(Builder builder) {
    super(builder);
    this.colorScheme = builder.colorScheme;
    this.light = builder.light;
    this.dark = builder.dark;
    this.radius = builder.radius;
    this.fontFamily = builder.fontFamily;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return which palette readers see: light, dark, or {@code auto} to follow the page and the visitor's system setting; empty when unset */
  public java.util.Optional<SiteColorScheme> getColorScheme() { return java.util.Optional.ofNullable(colorScheme); }

  /** @return the colours in light mode, replacing the whole light palette; empty when unset */
  public java.util.Optional<SiteThemePaletteParams> getLight() { return java.util.Optional.ofNullable(light); }

  /** @return the colours in dark mode, replacing the whole dark palette; empty when unset */
  public java.util.Optional<SiteThemePaletteParams> getDark() { return java.util.Optional.ofNullable(dark); }

  /** @return the corner radius in pixels, 0 to 24: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getRadius() { return java.util.Optional.ofNullable(radius == null ? null : radius.get()); }

  /** @return a Google Fonts family name, such as {@code Lora}: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getFontFamily() { return java.util.Optional.ofNullable(fontFamily == null ? null : fontFamily.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("radius") && radius != null && radius.isClear())
        || (name.equals("fontFamily") && fontFamily != null && fontFamily.isClear());
  }

  /** Builds {@link SiteThemeParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable SiteColorScheme colorScheme;
    private @Nullable SiteThemePaletteParams light;
    private @Nullable SiteThemePaletteParams dark;
    private @Nullable Patch<Integer> radius;
    private @Nullable Patch<String> fontFamily;

    private Builder() {}

    /**
     * @param value which palette readers see: light, dark, or {@code auto} to follow the page and the visitor's system setting
     * @return this builder
     */
    public Builder setColorScheme(@Nullable SiteColorScheme value) { this.colorScheme = value; return this; }

    /**
     * @param value the colours in light mode, replacing the whole light palette; null unsets it
     * @return this builder
     */
    public Builder setLight(@Nullable SiteThemePaletteParams value) { this.light = value; return this; }

    /**
     * @param value the colours in dark mode, replacing the whole dark palette; null unsets it
     * @return this builder
     */
    public Builder setDark(@Nullable SiteThemePaletteParams value) { this.dark = value; return this; }

    /**
     * @param value the corner radius in pixels, 0 to 24; null clears it, as {@link #clearRadius()} does
     * @return this builder
     */
    public Builder setRadius(@Nullable Integer value) { this.radius = value == null ? Patch.clear() : Patch.value(value); return this; }

    /**
     * Sends null for radius: the default radius.
     *
     * @return this builder
     */
    public Builder clearRadius() { this.radius = Patch.clear(); return this; }

    /**
     * @param value a Google Fonts family name, such as {@code Lora}; null clears it, as {@link #clearFontFamily()} does
     * @return this builder
     */
    public Builder setFontFamily(@Nullable String value) { this.fontFamily = value == null ? Patch.clear() : Patch.value(value); return this; }

    /**
     * Sends null for fontFamily: the page's font.
     *
     * @return this builder
     */
    public Builder clearFontFamily() { this.fontFamily = Patch.clear(); return this; }

    /** @return the params */
    public SiteThemeParams build() { return new SiteThemeParams(this); }
  }
}
