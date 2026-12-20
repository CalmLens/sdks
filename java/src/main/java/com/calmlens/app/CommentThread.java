package com.calmlens.app;

import com.google.gson.JsonObject;

/**
 * A thread and its project's settings.
 *
 * @param threadId the thread's ID, or null before its first post
 * @param status {@code open} or {@code closed}
 * @param postCount the posts readers can see
 * @param ratingSummary aggregated star ratings for the thread
 * @param ssoSignIn whether readers sign in with a token the project's server signs, the only sign-in apps offer
 * @param emailSignIn whether the project's web pages offer email sign-in
 * @param reactions whether readers can like posts
 * @param avatarUploaderId the uploader authors' pictures go through, or null
 * @param attachmentUploaderId the uploader readers' post attachments go through, or null
 * @param sort the project's default order: {@code newest}, {@code oldest} or {@code top}
 * @param theme the project's theme
 * @param branding whether the thread shows the "Comments by CalmLens" link
 */
public record CommentThread(String threadId, String status, long postCount, RatingSummary ratingSummary,
    boolean ssoSignIn, boolean emailSignIn, boolean reactions, String avatarUploaderId, String attachmentUploaderId,
    String sort, UploaderTheme theme, boolean branding) {

  /** Backwards-compatible constructor for threads without rating summaries. */
  public CommentThread(String threadId, String status, long postCount, boolean ssoSignIn, boolean emailSignIn,
      boolean reactions, String avatarUploaderId, String attachmentUploaderId, String sort, UploaderTheme theme,
      boolean branding) {
    this(threadId, status, postCount, RatingSummary.EMPTY, ssoSignIn, emailSignIn, reactions, avatarUploaderId,
        attachmentUploaderId, sort, theme, branding);
  }

  /** @return whether readers can post */
  public boolean isOpen() { return "open".equals(status); }

  static CommentThread from(JsonObject o) {
    JsonObject settings = JsonValues.object(o, "settings");
    if (settings == null) settings = new JsonObject();
    JsonObject signIn = JsonValues.object(settings, "signIn");
    if (signIn == null) signIn = new JsonObject();
    String sort = JsonValues.string(settings, "sort");
    return new CommentThread(JsonValues.string(o, "threadId"), JsonValues.requiredString(o, "status"),
        JsonValues.number(o, "postCount", 0), RatingSummary.from(JsonValues.object(o, "ratingSummary")),
        JsonValues.bool(signIn, "sso"), JsonValues.bool(signIn, "email"), JsonValues.bool(settings, "reactions"),
        JsonValues.string(settings, "avatarUploaderId"), JsonValues.string(settings, "attachmentUploaderId"),
        sort == null ? "newest" : sort, UploaderTheme.from(JsonValues.object(settings, "theme")),
        JsonValues.bool(settings, "branding"));
  }
}
