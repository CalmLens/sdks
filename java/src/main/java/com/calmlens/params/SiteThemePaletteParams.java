package com.calmlens.params;

import com.calmlens.internal.Patch;
import org.jspecify.annotations.Nullable;

/**
 * A theme's colours for one colour scheme. The palette is sent whole: a colour left unset or cleared is
 * sent as null, which keeps the default.
 */
public final class SiteThemePaletteParams extends ApiParams {
  private final Patch<String> primary;
  private final Patch<String> surface;

  private SiteThemePaletteParams(Builder builder) {
    super(builder);
    this.primary = builder.primary;
    this.surface = builder.surface;
  }

  /** @return a builder with both colours at their defaults */
  public static Builder builder() { return new Builder(); }

  /** @return the colour of buttons, links and highlights, such as {@code #5b4cf5}; empty for the default, sent as null */
  public java.util.Optional<String> getPrimary() { return java.util.Optional.ofNullable(primary == null ? null : primary.get()); }

  /** @return the colour behind each comment, the comment box, the uploader's files and menus; empty for the default, sent as null */
  public java.util.Optional<String> getSurface() { return java.util.Optional.ofNullable(surface == null ? null : surface.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is sent as null: the default colour
   */
  public boolean isCleared(String name) {
    return (name.equals("primary") && primary != null && primary.isClear())
        || (name.equals("surface") && surface != null && surface.isClear());
  }

  /** Builds {@link SiteThemePaletteParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private Patch<String> primary = Patch.clear();
    private Patch<String> surface = Patch.clear();

    private Builder() {}

    /**
     * @param value the colour of buttons, links and highlights, such as {@code #5b4cf5}; null for the default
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
     * @param value the colour behind each comment, the comment box, the uploader's files and menus, such as {@code #ffffff}; null for the default
     * @return this builder
     */
    public Builder setSurface(@Nullable String value) { this.surface = value == null ? Patch.clear() : Patch.value(value); return this; }

    /**
     * Sends null for surface: the default colour.
     *
     * @return this builder
     */
    public Builder clearSurface() { this.surface = Patch.clear(); return this; }

    /** @return the params */
    public SiteThemePaletteParams build() { return new SiteThemePaletteParams(this); }
  }
}
