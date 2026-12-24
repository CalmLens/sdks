package com.calmlens.models;

import java.util.Optional;

/** How many faces an uploaded image must show to be delivered; at least one of {@code min} and {@code max} is set. */
public final class FaceRequirement extends CalmLensObject {
  private Integer min;
  private Integer max;
  private IfNotEvaluated ifNotEvaluated;

  private FaceRequirement() {}

  /** @return the fewest faces the image may show; empty when the API sends none */
  public Optional<Integer> getMin() { return Optional.ofNullable(min); }

  /** @return the most faces the image may show; empty when the API sends none */
  public Optional<Integer> getMax() { return Optional.ofNullable(max); }

  /** @return what happens to an image that couldn't be checked: refused unless {@code accept}; empty when the API sends none */
  public Optional<IfNotEvaluated> getIfNotEvaluated() { return Optional.ofNullable(ifNotEvaluated); }
}
