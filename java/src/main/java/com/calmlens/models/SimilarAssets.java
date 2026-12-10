package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;

/**
 * Assets like a given one, from {@code assets().findSimilar}.
 */
public final class SimilarAssets extends CalmLensObject {
  @Required private SimilarAssetsMode mode;
  @Required private List<SimilarAsset> items;
  @Required private SimilarAssetsStatus status;

  private SimilarAssets() {}

  /** @return how the assets were compared */
  public SimilarAssetsMode getMode() { return required(mode, "mode"); }

  /** @return the closest assets, closest first */
  public List<SimilarAsset> getItems() { return required(items, "items"); }

  /** @return whether the asset could be compared */
  public SimilarAssetsStatus getStatus() { return required(status, "status"); }
}
