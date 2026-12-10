package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * How readers sign in to comment.
 */
public final class CommentSignIn extends CalmLensObject {
  @Required private Boolean sso;
  @Required private Boolean email;

  private CommentSignIn() {}

  /** @return whether readers sign in with a token your server signs for its signed-in user */
  public boolean getSso() { return required(sso, "sso"); }

  /** @return whether readers sign in with a code sent to their email address */
  public boolean getEmail() { return required(email, "email"); }
}
