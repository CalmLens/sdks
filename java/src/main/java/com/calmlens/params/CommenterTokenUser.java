package com.calmlens.params;

import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** Your server's signed-in user, as CalmLens Comments shows them. */
public final class CommenterTokenUser extends ApiParams {
  @Required private final @Nullable String id;
  @Required private final @Nullable String name;
  private final @Nullable String avatarUrl;
  private final @Nullable String email;

  private CommenterTokenUser(Builder builder) {
    super(builder);
    this.id = builder.id;
    this.name = builder.name;
    this.avatarUrl = builder.avatarUrl;
    this.email = builder.email;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return your user's ID, 1 to 256 characters: the same ID signs in as the same commenter; empty when unset */
  public java.util.Optional<String> getId() { return java.util.Optional.ofNullable(id); }

  /** @return the name readers see; empty when unset */
  public java.util.Optional<String> getName() { return java.util.Optional.ofNullable(name); }

  /**
   * @return the user's picture's URL; empty when unset. CalmLens imports it once per URL, moderates
   *     it and serves it from its CDN; a picture the commenter uploaded themselves takes precedence.
   */
  public java.util.Optional<String> getAvatarUrl() { return java.util.Optional.ofNullable(avatarUrl); }

  /** @return an email address for reply emails; empty when unset */
  public java.util.Optional<String> getEmail() { return java.util.Optional.ofNullable(email); }

  /** Builds {@link CommenterTokenUser}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String id;
    private @Nullable String name;
    private @Nullable String avatarUrl;
    private @Nullable String email;

    private Builder() {}

    /**
     * @param value your user's ID, 1 to 256 characters: the same ID signs in as the same commenter
     * @return this builder
     */
    public Builder setId(@Nullable String value) { this.id = value; return this; }

    /**
     * @param value the name readers see
     * @return this builder
     */
    public Builder setName(@Nullable String value) { this.name = value; return this; }

    /**
     * @param value the user's picture's URL, which CalmLens imports once per URL, moderates and
     *     serves from its CDN (a picture the commenter uploaded themselves takes precedence); null
     *     unsets it
     * @return this builder
     */
    public Builder setAvatarUrl(@Nullable String value) { this.avatarUrl = value; return this; }

    /**
     * @param value an email address for reply emails; null unsets it
     * @return this builder
     */
    public Builder setEmail(@Nullable String value) { this.email = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public CommenterTokenUser build() { return checkRequired(new CommenterTokenUser(this)); }
  }
}
