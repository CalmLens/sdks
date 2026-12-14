package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.models.DiscussionPremoderation;
import com.calmlens.models.DiscussionSort;
import org.jspecify.annotations.Nullable;

/** Changes to CalmLens Discussions settings, as a JSON Merge Patch. */
public final class DiscussionSettingsPatchParams extends ApiParams {
  private final @Nullable Patch<Boolean> enabled;
  private final @Nullable Patch<DiscussionSignInPatchParams> signIn;
  private final @Nullable Patch<DiscussionPremoderation> premoderation;
  private final @Nullable Patch<Integer> newAuthorPosts;
  private final @Nullable Patch<DiscussionSort> sort;
  private final @Nullable Patch<Boolean> reactions;
  private final @Nullable Patch<Boolean> replyEmails;
  private final @Nullable Patch<Boolean> avatarUploads;
  private final @Nullable Patch<Boolean> attachments;
  private final @Nullable Patch<Integer> closeAfterDays;
  private final @Nullable Patch<Boolean> branding;

  private DiscussionSettingsPatchParams(Builder builder) {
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

  /** @return whether the project's threads accept and show posts: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getEnabled() { return java.util.Optional.ofNullable(enabled == null ? null : enabled.get()); }

  /** @return changes to how readers sign in to discuss: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<DiscussionSignInPatchParams> getSignIn() { return java.util.Optional.ofNullable(signIn == null ? null : signIn.get()); }

  /** @return which posts wait for a moderator before they appear: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<DiscussionPremoderation> getPremoderation() { return java.util.Optional.ofNullable(premoderation == null ? null : premoderation.get()); }

  /** @return how many published posts an author needs before they are no longer new, 1 to 50: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getNewAuthorPosts() { return java.util.Optional.ofNullable(newAuthorPosts == null ? null : newAuthorPosts.get()); }

  /** @return the order threads open in: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<DiscussionSort> getSort() { return java.util.Optional.ofNullable(sort == null ? null : sort.get()); }

  /** @return whether readers can like posts: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getReactions() { return java.util.Optional.ofNullable(reactions == null ? null : reactions.get()); }

  /** @return whether authors who gave an email address are told about replies: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getReplyEmails() { return java.util.Optional.ofNullable(replyEmails == null ? null : replyEmails.get()); }

  /** @return whether authors can upload their own profile picture: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getAvatarUploads() { return java.util.Optional.ofNullable(avatarUploads == null ? null : avatarUploads.get()); }

  /** @return whether readers can attach pictures and videos to their posts, up to 4 each: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getAttachments() { return java.util.Optional.ofNullable(attachments == null ? null : attachments.get()); }

  /** @return threads close to new posts this many days after their first, 1 to 3650: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Integer> getCloseAfterDays() { return java.util.Optional.ofNullable(closeAfterDays == null ? null : closeAfterDays.get()); }

  /** @return whether the widget shows the "Comments by CalmLens" link: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Boolean> getBranding() { return java.util.Optional.ofNullable(branding == null ? null : branding.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("enabled") && enabled != null && enabled.isClear())
        || (name.equals("signIn") && signIn != null && signIn.isClear())
        || (name.equals("premoderation") && premoderation != null && premoderation.isClear())
        || (name.equals("newAuthorPosts") && newAuthorPosts != null && newAuthorPosts.isClear())
        || (name.equals("sort") && sort != null && sort.isClear())
        || (name.equals("reactions") && reactions != null && reactions.isClear())
        || (name.equals("replyEmails") && replyEmails != null && replyEmails.isClear())
        || (name.equals("avatarUploads") && avatarUploads != null && avatarUploads.isClear())
        || (name.equals("attachments") && attachments != null && attachments.isClear())
        || (name.equals("closeAfterDays") && closeAfterDays != null && closeAfterDays.isClear())
        || (name.equals("branding") && branding != null && branding.isClear());
  }

  /** Builds {@link DiscussionSettingsPatchParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Patch<Boolean> enabled;
    private @Nullable Patch<DiscussionSignInPatchParams> signIn;
    private @Nullable Patch<DiscussionPremoderation> premoderation;
    private @Nullable Patch<Integer> newAuthorPosts;
    private @Nullable Patch<DiscussionSort> sort;
    private @Nullable Patch<Boolean> reactions;
    private @Nullable Patch<Boolean> replyEmails;
    private @Nullable Patch<Boolean> avatarUploads;
    private @Nullable Patch<Boolean> attachments;
    private @Nullable Patch<Integer> closeAfterDays;
    private @Nullable Patch<Boolean> branding;

    private Builder() {}

    /**
     * @param value whether the project's threads accept and show posts; null unsets it
     * @return this builder
     */
    public Builder setEnabled(@Nullable Boolean value) { this.enabled = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for enabled, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearEnabled() { this.enabled = Patch.clear(); return this; }

    /**
     * @param value changes to how readers sign in to discuss; null unsets it
     * @return this builder
     */
    public Builder setSignIn(@Nullable DiscussionSignInPatchParams value) { this.signIn = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for signIn, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearSignIn() { this.signIn = Patch.clear(); return this; }

    /**
     * @param value which posts wait for a moderator before they appear; null unsets it
     * @return this builder
     */
    public Builder setPremoderation(@Nullable DiscussionPremoderation value) { this.premoderation = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for premoderation, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearPremoderation() { this.premoderation = Patch.clear(); return this; }

    /**
     * @param value how many published posts an author needs before they are no longer new, 1 to 50; null unsets it
     * @return this builder
     */
    public Builder setNewAuthorPosts(@Nullable Integer value) { this.newAuthorPosts = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for newAuthorPosts, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearNewAuthorPosts() { this.newAuthorPosts = Patch.clear(); return this; }

    /**
     * @param value the order threads open in; null unsets it
     * @return this builder
     */
    public Builder setSort(@Nullable DiscussionSort value) { this.sort = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for sort, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearSort() { this.sort = Patch.clear(); return this; }

    /**
     * @param value whether readers can like posts; null unsets it
     * @return this builder
     */
    public Builder setReactions(@Nullable Boolean value) { this.reactions = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for reactions, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearReactions() { this.reactions = Patch.clear(); return this; }

    /**
     * @param value whether authors who gave an email address are told about replies; null unsets it
     * @return this builder
     */
    public Builder setReplyEmails(@Nullable Boolean value) { this.replyEmails = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for replyEmails, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearReplyEmails() { this.replyEmails = Patch.clear(); return this; }

    /**
     * @param value whether authors can upload their own profile picture; null unsets it
     * @return this builder
     */
    public Builder setAvatarUploads(@Nullable Boolean value) { this.avatarUploads = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for avatarUploads, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearAvatarUploads() { this.avatarUploads = Patch.clear(); return this; }

    /**
     * @param value whether readers can attach pictures and videos to their posts, up to 4 each; null unsets it
     * @return this builder
     */
    public Builder setAttachments(@Nullable Boolean value) { this.attachments = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for attachments, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearAttachments() { this.attachments = Patch.clear(); return this; }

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
     * @param value whether the widget shows a "Comments by CalmLens" link under the thread; null unsets it
     * @return this builder
     */
    public Builder setBranding(@Nullable Boolean value) { this.branding = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for branding, returning it to its default.
     *
     * @return this builder
     */
    public Builder clearBranding() { this.branding = Patch.clear(); return this; }

    /** @return the params */
    public DiscussionSettingsPatchParams build() { return new DiscussionSettingsPatchParams(this); }
  }
}
