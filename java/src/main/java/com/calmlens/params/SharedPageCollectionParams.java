package com.calmlens.params;

import com.calmlens.internal.Patch;
import org.jspecify.annotations.Nullable;

/** Where to put the files people send through a shared page: the project's root when nothing is set. */
public final class SharedPageCollectionParams extends ApiParams {
  private final @Nullable Patch<String> folderId;

  private SharedPageCollectionParams(Builder builder) {
    super(builder);
    this.folderId = builder.folderId;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the folder the files go into: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getFolderId() { return java.util.Optional.ofNullable(folderId == null ? null : folderId.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("folderId") && folderId != null && folderId.isClear());
  }

  /** Builds {@link SharedPageCollectionParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<String> folderId;

    private Builder() {}

    /**
     * @param value the folder the files go into; null unsets it
     * @return this builder
     */
    public Builder setFolderId(@Nullable String value) { this.folderId = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for folderId: the files go into the project's root.
     *
     * @return this builder
     */
    public Builder clearFolderId() { this.folderId = Patch.clear(); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public SharedPageCollectionParams build() { return checkRequired(new SharedPageCollectionParams(this)); }
  }
}
