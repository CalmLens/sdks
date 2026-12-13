package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.models.DiscussionPremoderation;
import com.calmlens.models.DiscussionSort;
import org.jspecify.annotations.Nullable;

/** CalmLens Discussions settings to set; anything left unset stays as it is, or takes its default on a new project. */
public final class DiscussionSettingsParams extends ApiParams {
  private final @Nullable Boolean enabled;
  private final @Nullable DiscussionSignInParams signIn;
  private final @Nullable DiscussionPremoderation premoderation;
  private final @Nullable Integer newAuthorPosts;
  private final @Nullable DiscussionSort sort;
  private final @Nullable Boolean reactions;
  private final @Nullable Boolean replyEmails;
  private final @Nullable Boolean avatarUploads;
  private final @Nullable Boolean attachments;
  private final @Nullable Patch<Integer> closeAfterDays;
  private final @Nullable Boolean branding;

  private DiscussionSettingsParams(Builder builder) {
    super(builder);
    this.enabled = builder.enabled;
    this.signIn = builder.signIn;
    this.premoderation = builder.premoderation;
    this.newAuthorPosts = builder.newAuthorPosts;
    this.sort = builder.sort;
    this.reactions = builder.reactions;
    this.replyEmails = builder.replyEmails;
    this.avatarUploads = builder.avatarUploads;
    this.attachments = builder.attachments;
    this.closeAfterDays = builder.closeAfterDays;
    this.branding = builder.branding;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return whether the project's threads accept and show posts; empty when unset */
  public java.util.Optional<Boolean> getEnabled() { return java.util.Optional.ofNullable(enabled); }

  /** @return how readers sign in to discuss; empty when unset */
  public java.util.Optional<DiscussionSignInParams> getSignIn() { return java.util.Optional.ofNullable(signIn); }

  /** @return which posts wait for a moderator before they appear; empty when unset */
  public java.util.Optional<DiscussionPremoderation> getPremoderation() { return java.util.Optional.ofNullable(premoderation); }

  /** @return how many published posts an author needs before they are no longer new, 1 to 50; empty when unset */
  public java.util.Optional<Integer> getNewAuthorPosts() { return java.util.Optional.ofNullable(newAuthorPosts); }

  /** @return the order threads open in; empty when unset */
  public java.util.Optional<DiscussionSort> getSort() { return java.util.Optional.ofNullable(sort); }

  /** @return whether readers can like posts; empty when unset */
  public java.util.Optional<Boolean> getReactions() { return java.util.Optional.ofNullable(reactions); }

  /** @return whether authors who gave an email address are told about replies; empty when unset */
  public java.util.Optional<Boolean> getReplyEmails() { return java.util.Optional.ofNullable(replyEmails); }

  /** @return whether authors can upload their own profile picture; empty when unset */
  public java.util.Optional<Boolean> getAvatarUploads() { return java.util.Optional.ofNullable(avatarUploads); }

  /** @return whether readers can attach pictures and videos to their posts, up to 4 each; empty when unset */
  public java.util.Optional<Boolean> getAttachments() { return java.util.Optional.ofNullable(attachments); }

  /** @return threads close to new posts this many days after their first, 1 to 3650: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getCloseAfterDays() { return java.util.Optional.ofNullable(closeAfterDays == null ? null : closeAfterDays.get()); }

  /** @return whether the widget shows the "Comments by CalmLens" link; empty when unset */
  public java.util.Optional<Boolean> getBranding() { return java.util.Optional.ofNullable(branding); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("closeAfterDays") && closeAfterDays != null && closeAfterDays.isClear());
  }

  /** Builds {@link DiscussionSettingsParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Boolean enabled;
    private @Nullable DiscussionSignInParams signIn;
    private @Nullable DiscussionPremoderation premoderation;
    private @Nullable Integer newAuthorPosts;
    private @Nullable DiscussionSort sort;
    private @Nullable Boolean reactions;
    private @Nullable Boolean replyEmails;
    private @Nullable Boolean avatarUploads;
    private @Nullable Boolean attachments;
    private @Nullable Patch<Integer> closeAfterDays;
    private @Nullable Boolean branding;

    private Builder() {}

    /**
     * @param value whether the project's threads accept and show posts; null unsets it
     * @return this builder
     */
    public Builder setEnabled(@Nullable Boolean value) { this.enabled = value; return this; }

    /**
     * @param value how readers sign in to discuss; null unsets it
     * @return this builder
     */
    public Builder setSignIn(@Nullable DiscussionSignInParams value) { this.signIn = value; return this; }

    /**
     * @param value which posts wait for a moderator before they appear; null unsets it
     * @return this builder
     */
    public Builder setPremoderation(@Nullable DiscussionPremoderation value) { this.premoderation = value; return this; }

    /**
     * @param value how many published posts an author needs before they are no longer new, 1 to 50; null unsets it
     * @return this builder
     */
    public Builder setNewAuthorPosts(@Nullable Integer value) { this.newAuthorPosts = value; return this; }

    /**
     * @param value the order threads open in; null unsets it
     * @return this builder
     */
    public Builder setSort(@Nullable DiscussionSort value) { this.sort = value; return this; }

    /**
     * @param value whether readers can like posts; null unsets it
     * @return this builder
     */
    public Builder setReactions(@Nullable Boolean value) { this.reactions = value; return this; }

    /**
     * @param value whether authors who gave an email address are told about replies; null unsets it
     * @return this builder
     */
    public Builder setReplyEmails(@Nullable Boolean value) { this.replyEmails = value; return this; }

    /**
     * @param value whether authors can upload their own profile picture; null unsets it
     * @return this builder
     */
    public Builder setAvatarUploads(@Nullable Boolean value) { this.avatarUploads = value; return this; }

    /**
     * @param value whether readers can attach pictures and videos to their posts, up to 4 each; null unsets it
     * @return this builder
     */
    public Builder setAttachments(@Nullable Boolean value) { this.attachments = value; return this; }

    /**
     * @param value threads close to new posts this many days after their first, 1 to 3650; null unsets it
     * @return this builder
     */
    public Builder setCloseAfterDays(@Nullable Integer value) { this.closeAfterDays = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for closeAfterDays: threads never close.
     *
     * @return this builder
     */
    public Builder clearCloseAfterDays() { this.closeAfterDays = Patch.clear(); return this; }

    /**
     * @param value whether the widget shows a "Comments by CalmLens" link under the thread; turning
     *     it off needs a payment method in the organisation's billing; null unsets it
     * @return this builder
     */
    public Builder setBranding(@Nullable Boolean value) { this.branding = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public DiscussionSettingsParams build() { return checkRequired(new DiscussionSettingsParams(this)); }
  }
}
