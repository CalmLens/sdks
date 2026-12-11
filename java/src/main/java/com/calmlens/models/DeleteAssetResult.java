package com.calmlens.models;

import java.util.Optional;

/** What {@code assets.delete} returns. */
public final class DeleteAssetResult extends CalmLensObject {
  private Asset asset;

  private DeleteAssetResult() {}

  /** @return the asset in the trash, with its {@code trashedAt}; empty once it is deleted for good */
  public Optional<Asset> getAsset() { return Optional.ofNullable(asset); }
}
