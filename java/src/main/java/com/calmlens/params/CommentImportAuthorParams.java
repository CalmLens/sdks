package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** The author of a comment to import, found by their ID or email address or created as the project's commenter. */
public final class CommentImportAuthorParams extends ApiParams {
  private final @Nullable String id;
  @Required private final @Nullable String name;
  private final @Nullable Patch<String> email;

  private CommentImportAuthorParams(Builder builder) {
    super(builder);
    this.id = builder.id;
    this.name = builder.name;
    this.email = builder.email;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the author's user ID on your project, the {@code user.id} your commenter tokens give: their comments then belong to the reader who signs in with that account. Leave it out for a guest with an email address, whose comments then belong to the reader who signs in with that address by email code; empty when unset */
  public java.util.Optional<String> getId() { return java.util.Optional.ofNullable(id); }

  /** @return the name readers see, up to 64 characters once trimmed; empty when unset */
  public java.util.Optional<String> getName() { return java.util.Optional.ofNullable(name); }

  /** @return their email address, for reply emails; required without an ID: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getEmail() { return java.util.Optional.ofNullable(email == null ? null : email.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return name.equals("email") && email != null && email.isClear();
  }

  /** Builds {@link CommentImportAuthorParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String id;
    private @Nullable String name;
    private @Nullable Patch<String> email;

    private Builder() {}

    /**
     * @param value the author's user ID on your project, the {@code user.id} your commenter tokens give: their comments then belong to the reader who signs in with that account. Leave it out for a guest with an email address, whose comments then belong to the reader who signs in with that address by email code; 1 to 256 characters, null unsets it
     * @return this builder
     */
    public Builder setId(@Nullable String value) { this.id = value; return this; }

    /**
     * @param value the name readers see, up to 64 characters once trimmed
     * @return this builder
     */
    public Builder setName(@Nullable String value) { this.name = value; return this; }

    /**
     * @param value their email address, for reply emails; required without an ID; null unsets it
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
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public CommentImportAuthorParams build() { return checkRequired(new CommentImportAuthorParams(this)); }
  }
}
