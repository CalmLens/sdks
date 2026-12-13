package com.calmlens.app;

import com.google.gson.JsonObject;

/**
 * The signed-in author.
 *
 * @param authorId the author's ID on this project
 * @param name their display name
 * @param avatarUrl their picture once it is allowed, or null
 * @param email their email address for reply emails, or null
 * @param replyEmails whether they get reply emails
 * @param publishedPosts their posts that readers can see
 * @param createdAt when the author was first seen, in milliseconds since the Unix epoch
 * @param lastSeenAt when the author was last seen, in milliseconds since the Unix epoch
 */
public record DiscussionAuthor(String authorId, String name, String avatarUrl, String email, boolean replyEmails,
    long publishedPosts, long createdAt, long lastSeenAt) {
  static DiscussionAuthor from(JsonObject o) {
    JsonObject avatar = JsonValues.object(o, "avatar");
    return new DiscussionAuthor(JsonValues.requiredString(o, "authorId"), JsonValues.requiredString(o, "name"),
        avatar == null ? null : JsonValues.string(avatar, "url"), JsonValues.string(o, "email"),
        JsonValues.bool(o, "replyEmails"), JsonValues.number(o, "publishedPosts", 0),
        JsonValues.number(o, "createdAt", 0), JsonValues.number(o, "lastSeenAt", 0));
  }
}
