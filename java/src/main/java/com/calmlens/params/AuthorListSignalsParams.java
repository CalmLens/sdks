package com.calmlens.params;

import org.jspecify.annotations.Nullable;

/** Options for {@code authors().listSignals}. */
public final class AuthorListSignalsParams extends ApiParams {
  private final @Nullable Integer pageSize;

  private AuthorListSignalsParams(Builder builder) {
    super(builder);
    this.pageSize = builder.pageSize;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return maximum number of signal records to return, 1 to 100 (default 50); empty when unset */
  public java.util.Optional<Integer> getPageSize() { return java.util.Optional.ofNullable(pageSize); }

  /** Builds {@link AuthorListSignalsParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Integer pageSize;

    private Builder() {}

    /**
     * @param value maximum number of signal records to return, 1 to 100 (default 50); null unsets it
     * @return this builder
     */
    public Builder setPageSize(@Nullable Integer value) { this.pageSize = value; return this; }

    /** @return the params */
    public AuthorListSignalsParams build() { return new AuthorListSignalsParams(this); }
  }
}
