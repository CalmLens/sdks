package com.calmlens.params;

import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/** A picture or video attached to a comment to import, fetched from its URL. */
public final class CommentImportAttachmentParams extends ApiParams {
  @Required private final @Nullable String url;

  private CommentImportAttachmentParams(Builder builder) {
    super(builder);
    this.url = builder.url;
  }

  /**
   * @param url where to fetch it from (an {@code http} or {@code https} URL)
   * @return the attachment
   */
  public static CommentImportAttachmentParams of(String url) { return builder().setUrl(url).build(); }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return where to fetch it from; empty when unset */
  public java.util.Optional<String> getUrl() { return java.util.Optional.ofNullable(url); }

  /** Builds {@link CommentImportAttachmentParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String url;

    private Builder() {}

    /**
     * @param value where to fetch it from (an {@code http} or {@code https} URL)
     * @return this builder
     */
    public Builder setUrl(@Nullable String value) { this.url = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public CommentImportAttachmentParams build() { return checkRequired(new CommentImportAttachmentParams(this)); }
  }
}
