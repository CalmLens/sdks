package com.calmlens.app;

import com.google.gson.JsonObject;

/**
 * A thread and its project's settings.
 *
 * @param threadId the thread's ID, or null before its first comment
 * @param status {@code open} or {@code closed}
 * @param commentCount the comments readers can see
 * @param ssoSignIn whether readers sign in with a token the project's server signs, the only sign-in apps offer
 * @param emailSignIn whether the project's web pages offer email sign-in
 * @param reactions whether readers can like comments
 * @param avatarUploaderId the uploader commenters' pictures go through, or null
 * @param attachmentUploaderId the uploader readers' comment attachments go through, or null
 * @param sort the project's default order: {@code newest}, {@code oldest} or {@code top}
 * @param theme the project's theme
 * @param branding whether the thread shows the "Comments by CalmLens" link
 */
public record CommentThread(String threadId, String status, long commentCount, boolean ssoSignIn, boolean emailSignIn,
    boolean reactions, String avatarUploaderId, String attachmentUploaderId, String sort, UploaderTheme theme, boolean branding) {

  /** @return whether readers can post */
  public boolean isOpen() { return "open".equals(status); }

  static CommentThread from(JsonObject o) {
    JsonObject settings = JsonValues.object(o, "settings");
    if (settings == null) settings = new JsonObject();
    JsonObject signIn = JsonValues.object(settings, "signIn");
    if (signIn == null) signIn = new JsonObject();
    String sort = JsonValues.string(settings, "sort");
    return new CommentThread(JsonValues.string(o, "threadId"), JsonValues.requiredString(o, "status"), JsonValues.number(o, "commentCount", 0),
        JsonValues.bool(signIn, "sso"), JsonValues.bool(signIn, "email"), JsonValues.bool(settings, "reactions"),
        JsonValues.string(settings, "avatarUploaderId"), JsonValues.string(settings, "attachmentUploaderId"),
        sort == null ? "newest" : sort, UploaderTheme.from(JsonValues.object(settings, "theme")),
        JsonValues.bool(settings, "branding"));
  }
}
