package com.calmlens.params;

import com.calmlens.internal.Patch;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Changes to the unsigned transform allowance, as a JSON Merge Patch: each list you set replaces the current one whole, and a cleared one returns to its default. */
public final class UnsignedTransformsPatchParams extends ApiParams {
  private final @Nullable Patch<List<Integer>> widths;
  private final @Nullable Patch<List<Integer>> heights;

  private UnsignedTransformsPatchParams(Builder builder) {
    super(builder);
    this.widths = builder.widths;
    this.heights = builder.heights;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the widths in pixels an unsigned URL may ask for: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<List<Integer>> getWidths() { return java.util.Optional.ofNullable(widths == null ? null : widths.get()); }

  /** @return the heights in pixels an unsigned URL may ask for: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<List<Integer>> getHeights() { return java.util.Optional.ofNullable(heights == null ? null : heights.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return name.equals("widths") && widths != null && widths.isClear() || name.equals("heights") && heights != null && heights.isClear(); }

  /** Builds {@link UnsignedTransformsPatchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<List<Integer>> widths;
    private @Nullable Patch<List<Integer>> heights;

    private Builder() {}

    /**
     * @param value the widths in pixels, before {@code dpr}, an unsigned URL may ask for: at most 50, each unique; null unsets it
     * @return this builder
     */
    public Builder setWidths(@Nullable List<Integer> value) { this.widths = value == null ? null : Patch.value(java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value))); return this; }

    /**
     * Sends null for widths, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearWidths() { this.widths = Patch.clear(); return this; }

    /**
     * @param value the heights in pixels, before {@code dpr}, an unsigned URL may ask for: at most 50, each unique; null unsets it
     * @return this builder
     */
    public Builder setHeights(@Nullable List<Integer> value) { this.heights = value == null ? null : Patch.value(java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value))); return this; }

    /**
     * Sends null for heights, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearHeights() { this.heights = Patch.clear(); return this; }

    /** @return the params */
    public UnsignedTransformsPatchParams build() { return checkRequired(new UnsignedTransformsPatchParams(this)); }
  }
}
