package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Optional;

/**
 * How CalmLens Comments works on a project.
 */
public final class CommentSettings extends CalmLensObject {
  @Required private Boolean enabled;
  @Required private CommentSignIn signIn;
  @Required private CommentPremoderation premoderation;
  @Required private Integer newCommenterComments;
  @Required private CommentSort sort;
  @Required private Boolean reactions;
  @Required private Boolean replyEmails;
  @Required private Boolean avatarUploads;
  @Required private Boolean attachments;
  private Integer closeAfterDays;
  @Required private Boolean branding;

  private CommentSettings() {}

  /** @return whether the project's threads accept and show comments */
  public boolean getEnabled() { return required(enabled, "enabled"); }

  /** @return how readers sign in to comment */
  public CommentSignIn getSignIn() { return required(signIn, "signIn"); }

  /** @return which comments wait for a moderator before they appear */
  public CommentPremoderation getPremoderation() { return required(premoderation, "premoderation"); }

  /** @return how many published comments a commenter needs before they are no longer new */
  public int getNewCommenterComments() { return required(newCommenterComments, "newCommenterComments"); }

  /** @return the order threads open in */
  public CommentSort getSort() { return required(sort, "sort"); }

  /** @return whether readers can like comments */
  public boolean getReactions() { return required(reactions, "reactions"); }

  /** @return whether commenters who gave an email address are told about replies */
  public boolean getReplyEmails() { return required(replyEmails, "replyEmails"); }

  /** @return whether commenters can upload their own profile picture */
  public boolean getAvatarUploads() { return required(avatarUploads, "avatarUploads"); }

  /** @return whether readers can attach pictures and videos to their comments, up to 4 each */
  public boolean getAttachments() { return required(attachments, "attachments"); }

  /** @return threads close to new comments this many days after their first; empty when they never close */
  public Optional<Integer> getCloseAfterDays() { return Optional.ofNullable(closeAfterDays); }

  /**
   * @return whether the widget shows a "Comments by CalmLens" link under the thread; the link shows
   *     while the organisation has no payment method, whatever this says
   */
  public boolean getBranding() { return required(branding, "branding"); }
}
