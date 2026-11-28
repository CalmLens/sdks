package com.calmlens.params;

import org.jspecify.annotations.Nullable;

/** Options for {@code assets().requestReview}: an optional note reviewers see, such as why one of your users reported the asset. */
public final class AssetRequestReviewParams extends ApiParams {
  private final @Nullable String note;

  private AssetRequestReviewParams(Builder builder) {
    super(builder);
    this.note = builder.note;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the note reviewers see, 1 to 1499 characters after trimming; empty when unset */
  public java.util.Optional<String> getNote() { return java.util.Optional.ofNullable(note); }

  /** Builds {@link AssetRequestReviewParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String note;

    private Builder() {}

    /**
     * @param value the note reviewers see, 1 to 1499 characters after trimming; null unsets it
     * @return this builder
     */
    public Builder setNote(@Nullable String value) { this.note = value; return this; }

    /** @return the params */
    public AssetRequestReviewParams build() { return checkRequired(new AssetRequestReviewParams(this)); }
  }
}
