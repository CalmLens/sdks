package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * A signed client token ({@code clct_…}).
 */
public final class SignedClientToken extends CalmLensObject {
  @Required private String token;
  @Required private Long expiresAt;

  private SignedClientToken() {}

  /**
   * @return the {@code clct_…} token, to pass to {@code CalmLensMediaPicker},
   *     {@code CalmLensUploader}, {@code CalmLensComments}, or {@code CalmLensAppClient}
   */
  public String getToken() { return required(token, "token"); }

  /** @return when it expires, in milliseconds since the Unix epoch */
  public long getExpiresAt() { return required(expiresAt, "expiresAt"); }
}
