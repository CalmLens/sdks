package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** The author of a comment to import, found by their ID or created as the site's commenter. */
public final class CommentImportAuthorParams extends ApiParams {
  @Required private final @Nullable String id;
  @Required private final @Nullable String name;
  private final @Nullable Patch<String> email;
  private final @Nullable Patch<String> avatarUrl;

  private CommentImportAuthorParams(Builder builder) {
    super(builder);
    this.id = builder.id;
    this.name = builder.name;
    this.email = builder.email;
    this.avatarUrl = builder.avatarUrl;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the author's ID in the source system, 1 to 256 characters; empty when unset */
  public java.util.Optional<String> getId() { return java.util.Optional.ofNullable(id); }

  /** @return the name readers see, up to 64 characters once trimmed; empty when unset */
  public java.util.Optional<String> getName() { return java.util.Optional.ofNullable(name); }

  /** @return their email address: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getEmail() { return java.util.Optional.ofNullable(email == null ? null : email.get()); }

  /** @return their avatar image URL: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getAvatarUrl() { return java.util.Optional.ofNullable(avatarUrl == null ? null : avatarUrl.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("email") && email != null && email.isClear())
        || (name.equals("avatarUrl") && avatarUrl != null && avatarUrl.isClear());
  }

  /** Builds {@link CommentImportAuthorParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String id;
    private @Nullable String name;
    private @Nullable Patch<String> email;
    private @Nullable Patch<String> avatarUrl;

    private Builder() {}

    /**
     * @param value the author's ID in the source system, 1 to 256 characters
     * @return this builder
     */
    public Builder setId(@Nullable String value) { this.id = value; return this; }

    /**
     * @param value the name readers see, up to 64 characters once trimmed
     * @return this builder
     */
    public Builder setName(@Nullable String value) { this.name = value; return this; }

    /**
     * @param value their email address; null unsets it
     * @return this builder
     */
    public Builder setEmail(@Nullable String value) { this.email = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for email: no email address.
     *
     * @return this builder
     */
    public Builder clearEmail() { this.email = Patch.clear(); return this; }

    /**
     * @param value their avatar image URL; null unsets it
     * @return this builder
     */
    public Builder setAvatarUrl(@Nullable String value) { this.avatarUrl = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for avatarUrl: no avatar.
     *
     * @return this builder
     */
    public Builder clearAvatarUrl() { this.avatarUrl = Patch.clear(); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public CommentImportAuthorParams build() { return checkRequired(new CommentImportAuthorParams(this)); }
  }
}
