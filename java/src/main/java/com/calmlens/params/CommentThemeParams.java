package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.CommentColorScheme;
import org.jspecify.annotations.Nullable;

/** How the comments widget looks: a whole theme. Each value left unset is sent as null, which keeps the widget's default. */
public final class CommentThemeParams extends ApiParams {
  @Required private final @Nullable CommentColorScheme colorScheme;
  private final @Nullable Patch<String> primary;
  private final @Nullable Patch<String> background;
  private final @Nullable Patch<String> surface;
  private final @Nullable Patch<String> text;
  private final @Nullable Patch<String> border;
  private final @Nullable Patch<Integer> radius;
  private final @Nullable Patch<String> fontFamily;

  private CommentThemeParams(Builder builder) {
    super(builder);
    this.colorScheme = builder.colorScheme;
    this.primary = builder.primary;
    this.background = builder.background;
    this.surface = builder.surface;
    this.text = builder.text;
    this.border = builder.border;
    this.radius = builder.radius;
    this.fontFamily = builder.fontFamily;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return light, dark, or {@code auto} to follow the reader's system setting; empty when unset */
  public java.util.Optional<CommentColorScheme> getColorScheme() { return java.util.Optional.ofNullable(colorScheme); }

  /** @return the colour of buttons, links and highlights, such as {@code #5b4cf5}: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getPrimary() { return java.util.Optional.ofNullable(primary == null ? null : primary.get()); }

  /** @return the colour behind the comments, such as {@code #ffffff}: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getBackground() { return java.util.Optional.ofNullable(background == null ? null : background.get()); }

  /** @return the colour behind each comment and the comment box: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getSurface() { return java.util.Optional.ofNullable(surface == null ? null : surface.get()); }

  /** @return the text colour: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getText() { return java.util.Optional.ofNullable(text == null ? null : text.get()); }

  /** @return the colour of lines and outlines: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getBorder() { return java.util.Optional.ofNullable(border == null ? null : border.get()); }

  /** @return the corner radius in pixels, 0 to 24: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getRadius() { return java.util.Optional.ofNullable(radius == null ? null : radius.get()); }

  /** @return a CSS font list, such as {@code Georgia, serif}: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getFontFamily() { return java.util.Optional.ofNullable(fontFamily == null ? null : fontFamily.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("primary") && primary != null && primary.isClear())
        || (name.equals("background") && background != null && background.isClear())
        || (name.equals("surface") && surface != null && surface.isClear())
        || (name.equals("text") && text != null && text.isClear())
        || (name.equals("border") && border != null && border.isClear())
        || (name.equals("radius") && radius != null && radius.isClear())
        || (name.equals("fontFamily") && fontFamily != null && fontFamily.isClear());
  }

  /** Builds {@link CommentThemeParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable CommentColorScheme colorScheme;
    private @Nullable Patch<String> primary = Patch.clear();
    private @Nullable Patch<String> background = Patch.clear();
    private @Nullable Patch<String> surface = Patch.clear();
    private @Nullable Patch<String> text = Patch.clear();
    private @Nullable Patch<String> border = Patch.clear();
    private @Nullable Patch<Integer> radius = Patch.clear();
    private @Nullable Patch<String> fontFamily = Patch.clear();

    private Builder() {}

    /**
     * @param value light, dark, or {@code auto} to follow the reader's system setting
     * @return this builder
     */
    public Builder setColorScheme(@Nullable CommentColorScheme value) { this.colorScheme = value; return this; }

    /**
     * @param value the colour of buttons, links and highlights, such as {@code #5b4cf5}; null sends null, as {@link #clearPrimary()} does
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
     * @param value the colour behind the comments, such as {@code #ffffff}; null sends null, as {@link #clearBackground()} does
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
     * @param value the colour behind each comment and the comment box; null sends null, as {@link #clearSurface()} does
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
     * @param value the text colour; null sends null, as {@link #clearText()} does
     * @return this builder
     */
    public Builder setText(@Nullable String value) { this.text = value == null ? Patch.clear() : Patch.value(value); return this; }

    /**
     * Sends null for text: the default colour.
     *
     * @return this builder
     */
    public Builder clearText() { this.text = Patch.clear(); return this; }

    /**
     * @param value the colour of lines and outlines; null sends null, as {@link #clearBorder()} does
     * @return this builder
     */
    public Builder setBorder(@Nullable String value) { this.border = value == null ? Patch.clear() : Patch.value(value); return this; }

    /**
     * Sends null for border: the default colour.
     *
     * @return this builder
     */
    public Builder clearBorder() { this.border = Patch.clear(); return this; }

    /**
     * @param value the corner radius in pixels, 0 to 24; null sends null, as {@link #clearRadius()} does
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
     * @param value a CSS font list, such as {@code Georgia, serif}; null sends null, as {@link #clearFontFamily()} does
     * @return this builder
     */
    public Builder setFontFamily(@Nullable String value) { this.fontFamily = value == null ? Patch.clear() : Patch.value(value); return this; }

    /**
     * Sends null for fontFamily: the page's font.
     *
     * @return this builder
     */
    public Builder clearFontFamily() { this.fontFamily = Patch.clear(); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public CommentThemeParams build() { return checkRequired(new CommentThemeParams(this)); }
  }
}
