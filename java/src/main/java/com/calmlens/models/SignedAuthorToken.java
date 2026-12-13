package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * A signed author token.
 */
public final class SignedAuthorToken extends CalmLensObject {
  @Required private String token;
  @Required private Long expiresAt;

  private SignedAuthorToken() {}

  /** @return the token, to pass to the comments widget on your page */
  public String getToken() { return required(token, "token"); }

  /** @return when it stops signing in, in milliseconds since the Unix epoch */
  public long getExpiresAt() { return required(expiresAt, "expiresAt"); }
}
