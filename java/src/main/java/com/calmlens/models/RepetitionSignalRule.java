package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * The repetition signal: {@code copies} copies of the same or near-identical text or image within
 * {@code windowHours} hours.
 */
public final class RepetitionSignalRule extends CalmLensObject {
  @Required private Boolean enabled;
  @Required private Integer copies;
  @Required private Integer windowHours;
  @Required private Boolean acrossAuthors;
  @Required private AuthorSignalEffect effect;
  @Required private Integer durationDays;

  private RepetitionSignalRule() {}

  /** @return whether the repetition signal is on */
  public boolean getEnabled() { return required(enabled, "enabled"); }

  /** @return how many copies of the same text or image within the window give the signal, 2 to 100 */
  public int getCopies() { return required(copies, "copies"); }

  /** @return how many hours back copies count, 1 to 168 */
  public int getWindowHours() { return required(windowHours, "windowHours"); }

  /** @return whether copies from other authors count too; false counts only the author's own repeats */
  public boolean getAcrossAuthors() { return required(acrossAuthors, "acrossAuthors"); }

  /** @return what the signal does: give the author a strike, or watch them */
  public AuthorSignalEffect getEffect() { return required(effect, "effect"); }

  /** @return how many days a watch lasts, 1 to 365 */
  public int getDurationDays() { return required(durationDays, "durationDays"); }
}
