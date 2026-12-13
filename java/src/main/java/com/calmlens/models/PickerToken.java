package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * A short-lived, read-only token for the media picker on one of a project's pages.
 */
public final class PickerToken extends CalmLensObject {
  @Required private String token;
  @Required private Long expiresAt;

  private PickerToken() {}

  /** @return the token, to hand to the browser's media picker */
  public String getToken() { return required(token, "token"); }

  /** @return when it expires, in milliseconds since the Unix epoch */
  public long getExpiresAt() { return required(expiresAt, "expiresAt"); }
}
