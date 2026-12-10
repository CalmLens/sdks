package com.calmlens.params;

import com.calmlens.internal.Required;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Options for {@code sites().create}. */
public final class SiteCreateParams extends ApiParams {
  @Required private final @Nullable String name;
  @Required private final @Nullable List<String> origins;
  private final @Nullable CommentSettingsParams comments;

  private SiteCreateParams(Builder builder) {
    super(builder);
    this.name = builder.name;
    this.origins = builder.origins;
    this.comments = builder.comments;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the display name; empty when unset */
  public java.util.Optional<String> getName() { return java.util.Optional.ofNullable(name); }

  /** @return the origins the site's pages load from, such as {@code https://example.com}, up to 20; requests from visitors are accepted only from these; empty when unset */
  public java.util.Optional<List<String>> getOrigins() { return java.util.Optional.ofNullable(origins); }

  /** @return comments settings; anything left out takes its default; empty when unset */
  public java.util.Optional<CommentSettingsParams> getComments() { return java.util.Optional.ofNullable(comments); }

  /** Builds {@link SiteCreateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String name;
    private @Nullable List<String> origins;
    private @Nullable CommentSettingsParams comments;

    private Builder() {}

    /**
     * @param value the display name
     * @return this builder
     */
    public Builder setName(@Nullable String value) { this.name = value; return this; }

    /**
     * @param value the origins the site's pages load from, such as {@code https://example.com}, up to 20; requests from visitors are accepted only from these
     * @return this builder
     */
    public Builder setOrigins(@Nullable List<String> value) { this.origins = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value comments settings; anything left out takes its default; null unsets it
     * @return this builder
     */
    public Builder setComments(@Nullable CommentSettingsParams value) { this.comments = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public SiteCreateParams build() { return checkRequired(new SiteCreateParams(this)); }
  }
}
