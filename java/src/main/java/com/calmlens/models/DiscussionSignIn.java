package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * How readers sign in to discuss.
 */
public final class DiscussionSignIn extends CalmLensObject {
  @Required private Boolean sso;
  @Required private Boolean email;

  private DiscussionSignIn() {}

  /** @return whether readers sign in with a token your server signs for its signed-in user */
  public boolean getSso() { return required(sso, "sso"); }

  /** @return whether readers sign in with a code sent to their email address */
  public boolean getEmail() { return required(email, "email"); }
}
