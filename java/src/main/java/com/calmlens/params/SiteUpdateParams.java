package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.models.SiteHumanCheck;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Options for {@code sites().update}; unset options keep their value. */
public final class SiteUpdateParams extends ApiParams {
  private final @Nullable String name;
  private final @Nullable List<String> origins;
  private final @Nullable CommentSettingsParams comments;
  private final @Nullable SiteThemeParams theme;
  private final @Nullable SiteHumanCheck humanCheck;
  private final @Nullable Boolean nativeApps;
  private final @Nullable Integer revision;
  private final @Nullable Patch<String> defaultFolderId;

  private SiteUpdateParams(Builder builder) {
    super(builder);
    this.name = builder.name;
    this.origins = builder.origins;
    this.comments = builder.comments;
    this.theme = builder.theme;
    this.humanCheck = builder.humanCheck;
    this.nativeApps = builder.nativeApps;
    this.revision = builder.revision;
    this.defaultFolderId = builder.defaultFolderId;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the new display name; empty when unset */
  public java.util.Optional<String> getName() { return java.util.Optional.ofNullable(name); }

  /** @return the origins the site's pages load from, replacing the current ones; empty when unset */
  public java.util.Optional<List<String>> getOrigins() { return java.util.Optional.ofNullable(origins); }

  /** @return comments settings to change; anything left out stays as it is; empty when unset */
  public java.util.Optional<CommentSettingsParams> getComments() { return java.util.Optional.ofNullable(comments); }

  /** @return theme values to change; anything left out stays as it is; empty when unset */
  public java.util.Optional<SiteThemeParams> getTheme() { return java.util.Optional.ofNullable(theme); }

  /** @return how the site checks visitors are people before they post a comment or start an upload through one of its uploaders: {@code off}, {@code invisible} (runs in the background and asks for a click only when needed) or {@code always}; server uploads with an API key are never checked; empty when unset */
  public java.util.Optional<SiteHumanCheck> getHumanCheck() { return java.util.Optional.ofNullable(humanCheck); }

  /** @return whether the site's native and React Native apps, which send no {@code Origin}, may upload and comment; empty when unset */
  public java.util.Optional<Boolean> getNativeApps() { return java.util.Optional.ofNullable(nativeApps); }

  /** @return the site's {@code revision} you last read, so the update is refused with {@code site/changed} if the site changed since; empty when unset */
  public java.util.Optional<Integer> getRevision() { return java.util.Optional.ofNullable(revision); }

  /** @return the folder new uploads from the site's visitors go into, through its uploaders and comments, unless an uploader names its own; cleared, the project's root: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getDefaultFolderId() { return java.util.Optional.ofNullable(defaultFolderId == null ? null : defaultFolderId.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return name.equals("defaultFolderId") && defaultFolderId != null && defaultFolderId.isClear(); }

  /** Builds {@link SiteUpdateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String name;
    private @Nullable List<String> origins;
    private @Nullable CommentSettingsParams comments;
    private @Nullable SiteThemeParams theme;
    private @Nullable SiteHumanCheck humanCheck;
    private @Nullable Boolean nativeApps;
    private @Nullable Integer revision;
    private @Nullable Patch<String> defaultFolderId;

    private Builder() {}

    /**
     * @param value the new display name; null unsets it
     * @return this builder
     */
    public Builder setName(@Nullable String value) { this.name = value; return this; }

    /**
     * @param value the origins the site's pages load from, replacing the current ones; null unsets it
     * @return this builder
     */
    public Builder setOrigins(@Nullable List<String> value) { this.origins = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value comments settings to change; anything left out stays as it is; null unsets it
     * @return this builder
     */
    public Builder setComments(@Nullable CommentSettingsParams value) { this.comments = value; return this; }

    /**
     * @param value theme values to change; anything left out stays as it is; null unsets it
     * @return this builder
     */
    public Builder setTheme(@Nullable SiteThemeParams value) { this.theme = value; return this; }

    /**
     * @param value how the site checks visitors are people before they post a comment or start an upload through one of its uploaders: {@code off}, {@code invisible} (runs in the background and asks for a click only when needed) or {@code always}; server uploads with an API key are never checked; null unsets it
     * @return this builder
     */
    public Builder setHumanCheck(@Nullable SiteHumanCheck value) { this.humanCheck = value; return this; }

    /**
     * @param value whether the site's native and React Native apps, which send no {@code Origin}, may upload and comment; null unsets it
     * @return this builder
     */
    public Builder setNativeApps(@Nullable Boolean value) { this.nativeApps = value; return this; }

    /**
     * @param value the site's {@code revision} you last read, so the update is refused with {@code site/changed} if the site changed since; null unsets it
     * @return this builder
     */
    public Builder setRevision(@Nullable Integer value) { this.revision = value; return this; }

    /**
     * @param value the folder new uploads from the site's visitors go into, through its uploaders and comments, unless an uploader names its own; cleared, the project's root; null unsets it
     * @return this builder
     */
    public Builder setDefaultFolderId(@Nullable String value) { this.defaultFolderId = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for defaultFolderId, clearing it.
     *
     * @return this builder
     */
    public Builder clearDefaultFolderId() { this.defaultFolderId = Patch.clear(); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public SiteUpdateParams build() { return checkRequired(new SiteUpdateParams(this)); }
  }
}
