package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** Options for {@code uploadTokens().sign}. */
public final class UploadTokenSignParams extends ApiParams {
  @Required private final @Nullable String uploaderId;
  private final @Nullable String externalId;
  private final @Nullable String authorId;
  private final @Nullable String parentId;
  private final @Nullable Integer expiresIn;

  private UploadTokenSignParams(Builder builder) {
    super(builder);
    this.uploaderId = builder.uploaderId;
    this.externalId = builder.externalId;
    this.authorId = builder.authorId;
    this.parentId = builder.parentId;
    this.expiresIn = builder.expiresIn;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the uploader the token may upload through; empty when unset */
  public java.util.Optional<String> getUploaderId() { return java.util.Optional.ofNullable(uploaderId); }

  /** @return the external ID the uploaded asset gets; must not be empty; empty when unset */
  public java.util.Optional<String> getExternalId() { return java.util.Optional.ofNullable(externalId); }

  /**
   * @return your ID for the person uploading, which the uploaded asset gets as its author ID, so
   *     moderation counts it towards their strikes and the browser can't name another author; must
   *     not be empty; empty when unset
   */
  public java.util.Optional<String> getAuthorId() { return java.util.Optional.ofNullable(authorId); }

  /**
   * @return an open bundle the upload joins as one of its sub-assets; must not be empty; empty when
   *     unset
   */
  public java.util.Optional<String> getParentId() { return java.util.Optional.ofNullable(parentId); }

  /** @return the lifetime in seconds, from 1 to 3600 (default 600); empty when unset */
  public java.util.Optional<Integer> getExpiresIn() { return java.util.Optional.ofNullable(expiresIn); }

  /** Builds {@link UploadTokenSignParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String uploaderId;
    private @Nullable String externalId;
    private @Nullable String authorId;
    private @Nullable String parentId;
    private @Nullable Integer expiresIn;

    private Builder() {}

    /**
     * @param value the uploader the token may upload through
     * @return this builder
     */
    public Builder setUploaderId(@Nullable String value) { this.uploaderId = value; return this; }

    /**
     * @param value the external ID the uploaded asset gets; must not be empty; null unsets it
     * @return this builder
     */
    public Builder setExternalId(@Nullable String value) { this.externalId = value; return this; }

    /**
     * @param value your ID for the person uploading, which the uploaded asset gets as its author
     *     ID; must not be empty; null unsets it
     * @return this builder
     */
    public Builder setAuthorId(@Nullable String value) { this.authorId = value; return this; }

    /**
     * An open bundle the upload joins as one of its sub-assets. Create the bundle on your server with
     * {@code assets().create} and type {@code bundle}, sign a token for each sub-asset, and complete the
     * bundle with {@code assets().completeBundle} once the browser has uploaded them.
     *
     * @param value the bundle's ID; must not be empty; null unsets it
     * @return this builder
     */
    public Builder setParentId(@Nullable String value) { this.parentId = value; return this; }

    /**
     * @param value the lifetime in seconds, from 1 to 3600 (default 600); null unsets it
     * @return this builder
     */
    public Builder setExpiresIn(@Nullable Integer value) { this.expiresIn = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public UploadTokenSignParams build() { return checkRequired(new UploadTokenSignParams(this)); }
  }
}
