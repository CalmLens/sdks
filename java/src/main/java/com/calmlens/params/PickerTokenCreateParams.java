package com.calmlens.params;

import org.jspecify.annotations.Nullable;

/** Options for {@code projects().createPickerToken}: how long the token lives, and what the picker may list. */
public final class PickerTokenCreateParams extends ApiParams {
  private final @Nullable Integer expiresInSeconds;
  private final @Nullable String folderId;
  private final @Nullable String accept;

  private PickerTokenCreateParams(Builder builder) {
    super(builder);
    this.expiresInSeconds = builder.expiresInSeconds;
    this.folderId = builder.folderId;
    this.accept = builder.accept;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the token's lifetime in seconds, from 1 to 3600 (default 600); empty when unset */
  public java.util.Optional<Integer> getExpiresInSeconds() { return java.util.Optional.ofNullable(expiresInSeconds); }

  /** @return the folder the picker is limited to, with its subfolders; empty when unset */
  public java.util.Optional<String> getFolderId() { return java.util.Optional.ofNullable(folderId); }

  /** @return the MIME types or patterns the picker lists, such as {@code image/*,video/mp4}; empty when unset */
  public java.util.Optional<String> getAccept() { return java.util.Optional.ofNullable(accept); }

  /** Builds {@link PickerTokenCreateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Integer expiresInSeconds;
    private @Nullable String folderId;
    private @Nullable String accept;

    private Builder() {}

    /**
     * @param value the token's lifetime in seconds, from 1 to 3600 (default 600); null unsets it
     * @return this builder
     */
    public Builder setExpiresInSeconds(@Nullable Integer value) { this.expiresInSeconds = value; return this; }

    /**
     * @param value one of the project's folders: the picker lists only it and its subfolders; null unsets it
     * @return this builder
     */
    public Builder setFolderId(@Nullable String value) { this.folderId = value; return this; }

    /**
     * @param value MIME types or patterns such as {@code image/*} or {@code video/mp4}, comma-separated,
     *     at most 20 and 500 characters: the picker lists only assets of those types; null unsets it
     * @return this builder
     */
    public Builder setAccept(@Nullable String value) { this.accept = value; return this; }

    /** @return the params */
    public PickerTokenCreateParams build() { return checkRequired(new PickerTokenCreateParams(this)); }
  }
}
