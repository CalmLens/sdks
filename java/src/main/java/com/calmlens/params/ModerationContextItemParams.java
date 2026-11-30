package com.calmlens.params;

import com.calmlens.internal.Required;
import org.jspecify.annotations.Nullable;

/**
 * An earlier post in the conversation: the asset it was moderated as, in the same project. CalmLens
 * reads its text and author from the asset.
 */
public final class ModerationContextItemParams extends ApiParams {
  @Required private final @Nullable String assetId;

  private ModerationContextItemParams(Builder builder) {
    super(builder);
    this.assetId = builder.assetId;
  }

  /**
   * @param assetId the ID of the earlier post's asset
   * @return the post
   */
  public static ModerationContextItemParams of(String assetId) { return builder().setAssetId(assetId).build(); }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the ID of the earlier post's asset; empty when unset */
  public java.util.Optional<String> getAssetId() { return java.util.Optional.ofNullable(assetId); }


  /** Builds {@link ModerationContextItemParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String assetId;

    private Builder() {}

    /**
     * @param value the ID of the earlier post's asset
     * @return this builder
     */
    public Builder setAssetId(@Nullable String value) { this.assetId = value; return this; }


    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public ModerationContextItemParams build() { return checkRequired(new ModerationContextItemParams(this)); }
  }
}
