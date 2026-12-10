package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Optional;

/**
 * An asset like the given one.
 */
public final class SimilarAsset extends CalmLensObject {
  @Required private Asset asset;
  private Double score;
  private Integer distance;

  private SimilarAsset() {}

  /** @return the similar asset */
  public Asset getAsset() { return required(asset, "asset"); }

  /** @return how alike the two are in {@code similar} mode, higher meaning closer; empty in {@code duplicates} mode */
  public Optional<Double> getScore() { return Optional.ofNullable(score); }

  /** @return how many of the 256 bits of the two perceptual hashes differ in {@code duplicates} mode, 0 for the same picture; empty in {@code similar} mode */
  public Optional<Integer> getDistance() { return Optional.ofNullable(distance); }
}
