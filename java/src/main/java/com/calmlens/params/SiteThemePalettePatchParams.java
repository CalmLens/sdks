package com.calmlens.params;

import com.calmlens.internal.Patch;
import org.jspecify.annotations.Nullable;

/** Changes to a theme palette, as a JSON Merge Patch. */
public final class SiteThemePalettePatchParams extends ApiParams {
  private final @Nullable Patch<String> primary;
  private final @Nullable Patch<String> surface;

  private SiteThemePalettePatchParams(Builder builder) {
    super(builder);
    this.primary = builder.primary;
    this.surface = builder.surface;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the colour of buttons, links and highlights, such as {@code #5b4cf5}: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getPrimary() { return java.util.Optional.ofNullable(primary == null ? null : primary.get()); }

  /** @return the colour behind each comment, the comment box, the uploader's files and menus: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getSurface() { return java.util.Optional.ofNullable(surface == null ? null : surface.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("primary") && primary != null && primary.isClear())
        || (name.equals("surface") && surface != null && surface.isClear());
  }

  /** Builds {@link SiteThemePalettePatchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<String> primary;
    private @Nullable Patch<String> surface;

    private Builder() {}

    /**
     * @param value the colour of buttons, links and highlights, such as {@code #5b4cf5}; null unsets it
     * @return this builder
     */
    public Builder setPrimary(@Nullable String value) { this.primary = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for primary: the default colour.
     *
     * @return this builder
     */
    public Builder clearPrimary() { this.primary = Patch.clear(); return this; }

    /**
     * @param value the colour behind each comment, the comment box, the uploader's files and menus, such as {@code #ffffff}; null unsets it
     * @return this builder
     */
    public Builder setSurface(@Nullable String value) { this.surface = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for surface: the default colour.
     *
     * @return this builder
     */
    public Builder clearSurface() { this.surface = Patch.clear(); return this; }

    /** @return the params */
    public SiteThemePalettePatchParams build() { return new SiteThemePalettePatchParams(this); }
  }
}
