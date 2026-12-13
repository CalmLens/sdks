package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Optional;

/**
 * How Discussions works on a project.
 */
public final class DiscussionSettings extends CalmLensObject {
  @Required private Boolean enabled;
  @Required private DiscussionSignIn signIn;
  @Required private DiscussionPremoderation premoderation;
  @Required private Integer newAuthorPosts;
  @Required private DiscussionSort sort;
  @Required private Boolean reactions;
  @Required private Boolean replyEmails;
  @Required private Boolean avatarUploads;
  @Required private Boolean attachments;
  private Integer closeAfterDays;
  @Required private Boolean branding;

  private DiscussionSettings() {}

  /** @return whether the project's threads accept and show posts */
  public boolean getEnabled() { return required(enabled, "enabled"); }

  /** @return how readers sign in to post */
  public DiscussionSignIn getSignIn() { return required(signIn, "signIn"); }

  /** @return which posts wait for a moderator before they appear */
  public DiscussionPremoderation getPremoderation() { return required(premoderation, "premoderation"); }

  /** @return how many published posts an author needs before they are no longer new */
  public int getNewAuthorPosts() { return required(newAuthorPosts, "newAuthorPosts"); }

  /** @return the order threads open in */
  public DiscussionSort getSort() { return required(sort, "sort"); }

  /** @return whether readers can like posts */
  public boolean getReactions() { return required(reactions, "reactions"); }

  /** @return whether authors who gave an email address are told about replies */
  public boolean getReplyEmails() { return required(replyEmails, "replyEmails"); }

  /** @return whether authors can upload their own profile picture */
  public boolean getAvatarUploads() { return required(avatarUploads, "avatarUploads"); }

  /** @return whether readers can attach pictures and videos to their posts, up to 4 each */
  public boolean getAttachments() { return required(attachments, "attachments"); }

  /** @return threads close to new posts this many days after their first; empty when they never close */
  public Optional<Integer> getCloseAfterDays() { return Optional.ofNullable(closeAfterDays); }

  /**
   * @return whether the widget shows a "Comments by CalmLens" link under the thread; the link shows
   *     while the organisation has no payment method, whatever this says
   */
  public boolean getBranding() { return required(branding, "branding"); }
}
