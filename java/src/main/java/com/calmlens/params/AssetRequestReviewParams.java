package com.calmlens.params;

import org.jspecify.annotations.Nullable;

/** Options for {@code assets().requestReview}: an optional note reviewers see, such as why one of your users reported the asset, and who reported it. Each call records a {@code reported} entry in the asset's history. */
public final class AssetRequestReviewParams extends ApiParams {
  private final @Nullable String note;
  private final @Nullable String reporterId;

  private AssetRequestReviewParams(Builder builder) {
    super(builder);
    this.note = builder.note;
    this.reporterId = builder.reporterId;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the note reviewers see, 1 to 1499 characters after trimming; empty when unset */
  public java.util.Optional<String> getNote() { return java.util.Optional.ofNullable(note); }

  /** @return your identifier for who reported the asset, up to 256 characters; empty when unset */
  public java.util.Optional<String> getReporterId() { return java.util.Optional.ofNullable(reporterId); }

  /** Builds {@link AssetRequestReviewParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String note;
    private @Nullable String reporterId;

    private Builder() {}

    /**
     * @param value the note reviewers see, 1 to 1499 characters after trimming; null unsets it
     * @return this builder
     */
    public Builder setNote(@Nullable String value) { this.note = value; return this; }

    /**
     * @param value your identifier for who reported the asset, up to 256 characters. CalmLens stores
     *     it with the report in the asset's history and never looks it up, so use an opaque ID rather
     *     than personal data; null unsets it
     * @return this builder
     */
    public Builder setReporterId(@Nullable String value) { this.reporterId = value; return this; }

    /** @return the params */
    public AssetRequestReviewParams build() { return checkRequired(new AssetRequestReviewParams(this)); }
  }
}
