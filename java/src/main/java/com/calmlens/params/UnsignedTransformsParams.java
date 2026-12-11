package com.calmlens.params;

import com.calmlens.internal.Required;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** The widths and heights an unsigned delivery URL may ask for. */
public final class UnsignedTransformsParams extends ApiParams {
  @Required private final @Nullable List<Integer> widths;
  @Required private final @Nullable List<Integer> heights;

  private UnsignedTransformsParams(Builder builder) {
    super(builder);
    this.widths = builder.widths;
    this.heights = builder.heights;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the widths in pixels, before {@code dpr}, an unsigned URL may ask for: at most 50, each unique; empty when unset */
  public java.util.Optional<List<Integer>> getWidths() { return java.util.Optional.ofNullable(widths); }

  /** @return the heights in pixels, before {@code dpr}, an unsigned URL may ask for: at most 50, each unique; empty when unset */
  public java.util.Optional<List<Integer>> getHeights() { return java.util.Optional.ofNullable(heights); }

  /** Builds {@link UnsignedTransformsParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable List<Integer> widths;
    private @Nullable List<Integer> heights;

    private Builder() {}

    /**
     * @param value the widths in pixels, before {@code dpr}, an unsigned URL may ask for: at most 50, each unique
     * @return this builder
     */
    public Builder setWidths(@Nullable List<Integer> value) { this.widths = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value the heights in pixels, before {@code dpr}, an unsigned URL may ask for: at most 50, each unique
     * @return this builder
     */
    public Builder setHeights(@Nullable List<Integer> value) { this.heights = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public UnsignedTransformsParams build() { return checkRequired(new UnsignedTransformsParams(this)); }
  }
}
