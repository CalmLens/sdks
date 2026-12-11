package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * Preview. Bot and spam signals: what CalmLens does when an author posts faster than a person
 * plausibly could ({@code velocity}) or repeats the same content ({@code repetition}). A signal
 * never changes an upload's decision.
 */
public final class AuthorSignalRules extends CalmLensObject {
  @Required private VelocitySignalRule velocity;
  @Required private RepetitionSignalRule repetition;

  private AuthorSignalRules() {}

  /** @return the velocity signal: posting faster than a person plausibly could */
  public VelocitySignalRule getVelocity() { return required(velocity, "velocity"); }

  /** @return the repetition signal: the same or near-identical text or image posted again and again */
  public RepetitionSignalRule getRepetition() { return required(repetition, "repetition"); }
}
