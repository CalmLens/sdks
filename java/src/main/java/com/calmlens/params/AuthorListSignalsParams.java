package com.calmlens.params;

import org.jspecify.annotations.Nullable;

/** Options for {@code authors().listSignals}. */
public final class AuthorListSignalsParams extends ApiParams {
  private final @Nullable Integer limit;

  private AuthorListSignalsParams(Builder builder) {
    super(builder);
    this.limit = builder.limit;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return maximum number of signal records to return, 1 to 100 (default 50); empty when unset */
  public java.util.Optional<Integer> getLimit() { return java.util.Optional.ofNullable(limit); }

  /** Builds {@link AuthorListSignalsParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Integer limit;

    private Builder() {}

    /**
     * @param value maximum number of signal records to return, 1 to 100 (default 50); null unsets it
     * @return this builder
     */
    public Builder setLimit(@Nullable Integer value) { this.limit = value; return this; }

    /** @return the params */
    public AuthorListSignalsParams build() { return new AuthorListSignalsParams(this); }
  }
}
