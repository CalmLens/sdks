package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.models.SiteColorScheme;
import org.jspecify.annotations.Nullable;

/** Theme values to set; anything left unset stays as it is, or takes its default on a new project. A cleared value keeps the default. */
public final class SiteThemeParams extends ApiParams {
  private final @Nullable SiteColorScheme colorScheme;
  private final @Nullable Patch<String> primary;
  private final @Nullable Patch<String> background;
  private final @Nullable Patch<String> surface;
  private final @Nullable Patch<Integer> radius;
  private final @Nullable Patch<String> fontFamily;

  private SiteThemeParams(Builder builder) {
    super(builder);
    this.colorScheme = builder.colorScheme;
    this.primary = builder.primary;
    this.background = builder.background;
    this.surface = builder.surface;
    this.radius = builder.radius;
    this.fontFamily = builder.fontFamily;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return light, dark, or {@code auto} to follow the visitor's system setting; empty when unset */
  public java.util.Optional<SiteColorScheme> getColorScheme() { return java.util.Optional.ofNullable(colorScheme); }

  /** @return the colour of buttons, links and highlights, such as {@code #5b4cf5}: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getPrimary() { return java.util.Optional.ofNullable(primary == null ? null : primary.get()); }

  /** @return the colour behind the comments and the uploader, such as {@code #ffffff}: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getBackground() { return java.util.Optional.ofNullable(background == null ? null : background.get()); }

  /** @return the colour behind each comment, the comment box and the uploader's files: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getSurface() { return java.util.Optional.ofNullable(surface == null ? null : surface.get()); }

  /** @return the corner radius in pixels, 0 to 24: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getRadius() { return java.util.Optional.ofNullable(radius == null ? null : radius.get()); }

  /** @return a Google Fonts family name, such as {@code Lora}: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getFontFamily() { return java.util.Optional.ofNullable(fontFamily == null ? null : fontFamily.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("primary") && primary != null && primary.isClear())
        || (name.equals("background") && background != null && background.isClear())
        || (name.equals("surface") && surface != null && surface.isClear())
        || (name.equals("radius") && radius != null && radius.isClear())
        || (name.equals("fontFamily") && fontFamily != null && fontFamily.isClear());
  }

  /** Builds {@link SiteThemeParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable SiteColorScheme colorScheme;
    private @Nullable Patch<String> primary;
    private @Nullable Patch<String> background;
    private @Nullable Patch<String> surface;
    private @Nullable Patch<Integer> radius;
    private @Nullable Patch<String> fontFamily;

    private Builder() {}

    /**
     * @param value light, dark, or {@code auto} to follow the visitor's system setting
     * @return this builder
     */
    public Builder setColorScheme(@Nullable SiteColorScheme value) { this.colorScheme = value; return this; }

    /**
     * @param value the colour of buttons, links and highlights, such as {@code #5b4cf5}; null clears it, as {@link #clearPrimary()} does
     * @return this builder
     */
    public Builder setPrimary(@Nullable String value) { this.primary = value == null ? Patch.clear() : Patch.value(value); return this; }

    /**
     * Sends null for primary: the default colour.
     *
     * @return this builder
     */
    public Builder clearPrimary() { this.primary = Patch.clear(); return this; }

    /**
     * @param value the colour behind the comments and the uploader, such as {@code #ffffff}; null clears it, as {@link #clearBackground()} does
     * @return this builder
     */
    public Builder setBackground(@Nullable String value) { this.background = value == null ? Patch.clear() : Patch.value(value); return this; }

    /**
     * Sends null for background: the default colour.
     *
     * @return this builder
     */
    public Builder clearBackground() { this.background = Patch.clear(); return this; }

    /**
     * @param value the colour behind each comment, the comment box and the uploader's files; null clears it, as {@link #clearSurface()} does
     * @return this builder
     */
    public Builder setSurface(@Nullable String value) { this.surface = value == null ? Patch.clear() : Patch.value(value); return this; }

    /**
     * Sends null for surface: the default colour.
     *
     * @return this builder
     */
    public Builder clearSurface() { this.surface = Patch.clear(); return this; }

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
