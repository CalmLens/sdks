package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * The velocity signal: an author, or the visitor address their comments come from, posting
 * {@code uploads} uploads within {@code windowMinutes} minutes.
 */
public final class VelocitySignalRule extends CalmLensObject {
  @Required private Boolean enabled;
  @Required private Integer uploads;
  @Required private Integer windowMinutes;
  @Required private AuthorSignalEffect effect;
  @Required private Integer durationDays;

  private VelocitySignalRule() {}

  /** @return whether the velocity signal is on */
  public boolean getEnabled() { return required(enabled, "enabled"); }

  /** @return how many uploads within the window give the signal, 5 to 1000 */
  public int getUploads() { return required(uploads, "uploads"); }

  /** @return how many minutes back uploads count, 1 to 1440 */
  public int getWindowMinutes() { return required(windowMinutes, "windowMinutes"); }

  /** @return what the signal does: give the author a strike, or watch them */
  public AuthorSignalEffect getEffect() { return required(effect, "effect"); }

  /** @return how many days a watch lasts, 1 to 365 */
  public int getDurationDays() { return required(durationDays, "durationDays"); }
}
