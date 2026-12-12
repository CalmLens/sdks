package com.calmlens.app;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import java.util.ArrayList;
import java.util.List;

/**
 * A comment as a reader sees it.
 *
 * @param id the comment ID
 * @param parentId the comment it replies to, or null
 * @param depth 0 for a top-level comment, 1 for a reply, and so on
 * @param authorId the commenter's ID
 * @param authorName the commenter's display name
 * @param authorAvatarUrl the commenter's picture, or null
 * @param body the text, or null for a removed or deleted placeholder
 * @param attachments its pictures and videos
 * @param status {@code published}, {@code limited}, {@code pending}, {@code removed} or {@code deleted}
 * @param featured whether a moderator featured it
 * @param likes its likes
 * @param liked whether the signed-in reader likes it
 * @param own whether the signed-in reader wrote it
 * @param replyCount replies readers can see
 * @param createdAt when it was posted, in milliseconds since the Unix epoch
 * @param editedAt when it was last edited, or null
 * @param replies its first replies, in a thread listing
 */
public record Comment(String id, String parentId, int depth, String authorId, String authorName, String authorAvatarUrl,
    String body, List<CommentAttachment> attachments, String status, boolean featured, long likes, boolean liked, boolean own,
    long replyCount, long createdAt, Long editedAt, List<Comment> replies) {

  /** @return a copy with these likes */
  public Comment withLikes(long likes, boolean liked) {
    return new Comment(id, parentId, depth, authorId, authorName, authorAvatarUrl, body, attachments, status, featured, likes,
        liked, own, replyCount, createdAt, editedAt, replies);
  }

  /** @return a copy with these replies */
  public Comment withReplies(List<Comment> replies, long replyCount) {
    return new Comment(id, parentId, depth, authorId, authorName, authorAvatarUrl, body, attachments, status, featured, likes,
        liked, own, replyCount, createdAt, editedAt, List.copyOf(replies));
  }

  static Comment from(JsonObject o) {
    JsonObject author = JsonValues.object(o, "author");
    if (author == null) throw AppConnection.invalidResponse("The comment has no author");
    List<CommentAttachment> attachments = new ArrayList<>();
    for (JsonElement attachment : JsonValues.array(o, "attachments")) attachments.add(CommentAttachment.from(attachment.getAsJsonObject()));
    List<Comment> replies = new ArrayList<>();
    for (JsonElement reply : JsonValues.array(o, "replies")) replies.add(from(reply.getAsJsonObject()));
    return new Comment(JsonValues.requiredString(o, "id"), JsonValues.string(o, "parentId"), (int) JsonValues.number(o, "depth", 0),
        JsonValues.requiredString(author, "id"), JsonValues.requiredString(author, "name"), JsonValues.string(author, "avatarUrl"),
        JsonValues.string(o, "body"), List.copyOf(attachments), JsonValues.requiredString(o, "status"), JsonValues.bool(o, "featured"),
        JsonValues.number(o, "likes", 0), JsonValues.bool(o, "liked"), JsonValues.bool(o, "own"), JsonValues.number(o, "replyCount", 0),
        JsonValues.number(o, "createdAt", 0), JsonValues.optionalNumber(o, "editedAt"), List.copyOf(replies));
  }
}
