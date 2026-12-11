package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * Preview. Gives authors a status automatically when they collect {@code strikes} strikes within
 * {@code windowDays} days: they become {@code status} for {@code durationDays} days.
 */
public final class AuthorRules extends CalmLensObject {
  @Required private Boolean enabled;
  @Required private Integer strikes;
  @Required private Integer windowDays;
  @Required private AuthorRuleStatus status;
  @Required private Integer durationDays;

  private AuthorRules() {}

  /** @return whether the rule gives statuses automatically */
  public boolean getEnabled() { return required(enabled, "enabled"); }

  /** @return how many strikes within the window give the status, 1 to 100 */
  public int getStrikes() { return required(strikes, "strikes"); }

  /** @return how many days back strikes count, 1 to 365 */
  public int getWindowDays() { return required(windowDays, "windowDays"); }

  /** @return the status the rule gives */
  public AuthorRuleStatus getStatus() { return required(status, "status"); }

  /** @return how many days the status lasts, 1 to 365 */
  public int getDurationDays() { return required(durationDays, "durationDays"); }
}
