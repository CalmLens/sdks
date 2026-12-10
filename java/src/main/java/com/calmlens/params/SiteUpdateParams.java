package com.calmlens.params;

import java.util.List;
import org.jspecify.annotations.Nullable;

/** Options for {@code sites().update}; unset options keep their value. */
public final class SiteUpdateParams extends ApiParams {
  private final @Nullable String name;
  private final @Nullable List<String> origins;
  private final @Nullable CommentSettingsParams comments;
  private final @Nullable Integer revision;

  private SiteUpdateParams(Builder builder) {
    super(builder);
    this.name = builder.name;
    this.origins = builder.origins;
    this.comments = builder.comments;
    this.revision = builder.revision;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the new display name; empty when unset */
  public java.util.Optional<String> getName() { return java.util.Optional.ofNullable(name); }

  /** @return the origins the site's pages load from, replacing the current ones; empty when unset */
  public java.util.Optional<List<String>> getOrigins() { return java.util.Optional.ofNullable(origins); }

  /** @return comments settings to change; anything left out stays as it is; empty when unset */
  public java.util.Optional<CommentSettingsParams> getComments() { return java.util.Optional.ofNullable(comments); }

  /** @return the site's {@code revision} you last read, so the update is refused with {@code site/changed} if the site changed since; empty when unset */
  public java.util.Optional<Integer> getRevision() { return java.util.Optional.ofNullable(revision); }

  /** Builds {@link SiteUpdateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String name;
    private @Nullable List<String> origins;
    private @Nullable CommentSettingsParams comments;
    private @Nullable Integer revision;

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
     * @param value the site's {@code revision} you last read, so the update is refused with {@code site/changed} if the site changed since; null unsets it
     * @return this builder
     */
    public Builder setRevision(@Nullable Integer value) { this.revision = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public SiteUpdateParams build() { return checkRequired(new SiteUpdateParams(this)); }
  }
}
