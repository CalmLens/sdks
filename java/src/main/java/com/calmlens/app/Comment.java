package com.calmlens.app;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;

/**
 * A comment as a reader sees it.
 *
 * @param id the comment ID
 * @param parentId the comment it replies to, or null
 * @param depth 0 for a top-level comment, 1 for a reply, and so on
 * @param authorId the author's ID
 * @param authorName the author's display name
 * @param authorAvatarUrl the author's picture, or null
 * @param title optional review headline, or null
 * @param body the text, or null for a removed or deleted placeholder
 * @param masked whether some of its words are hidden from other people: its author's own {@code title} and {@code body}
 *     keep them, everyone else's have them replaced
 * @param rating star rating ({@code 1}–{@code 5}) for a top-level review, or null
 * @param verified whether the author held a verified claim for this thread when posting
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
    String title, String body, boolean masked, Integer rating, boolean verified, List<CommentAttachment> attachments,
    String status, boolean featured, long likes, boolean liked, boolean own, long replyCount, long createdAt,
    Long editedAt, List<Comment> replies) {

  /** Backwards-compatible constructor for comments with no masked words. */
  public Comment(String id, String parentId, int depth, String authorId, String authorName, String authorAvatarUrl,
      String title, String body, Integer rating, boolean verified, List<CommentAttachment> attachments, String status,
      boolean featured, long likes, boolean liked, boolean own, long replyCount, long createdAt, Long editedAt,
      List<Comment> replies) {
    this(id, parentId, depth, authorId, authorName, authorAvatarUrl, title, body, false, rating, verified, attachments,
        status, featured, likes, liked, own, replyCount, createdAt, editedAt, replies);
  }

  /** Backwards-compatible constructor for comments without review fields. */
  public Comment(String id, String parentId, int depth, String authorId, String authorName, String authorAvatarUrl,
      String body, List<CommentAttachment> attachments, String status, boolean featured, long likes, boolean liked,
      boolean own, long replyCount, long createdAt, Long editedAt, List<Comment> replies) {
    this(id, parentId, depth, authorId, authorName, authorAvatarUrl, null, body, null, false, attachments, status,
        featured, likes, liked, own, replyCount, createdAt, editedAt, replies);
  }

  /** @return a copy with these likes */
  public Comment withLikes(long likes, boolean liked) {
    return new Comment(id, parentId, depth, authorId, authorName, authorAvatarUrl, title, body, masked, rating, verified,
        attachments, status, featured, likes, liked, own, replyCount, createdAt, editedAt, replies);
  }

  /** @return a copy with these replies */
  public Comment withReplies(List<Comment> replies, long replyCount) {
    return new Comment(id, parentId, depth, authorId, authorName, authorAvatarUrl, title, body, masked, rating, verified,
        attachments, status, featured, likes, liked, own, replyCount, createdAt, editedAt, List.copyOf(replies));
  }

  /**
   * This comment updated by a live message. The message goes to every reader, so it says nothing of
   * whose comment it is or who likes it, and a masked one lacks its author's own words: the text the
   * author was given stays, unless the comment was edited since.
   *
   * @param arrived the comment the message sent
   * @return the comment to show
   */
  public Comment withLive(Comment arrived) {
    boolean keepsText = own && arrived.masked && Objects.equals(arrived.editedAt, editedAt);
    return new Comment(arrived.id, arrived.parentId, arrived.depth, arrived.authorId, arrived.authorName, arrived.authorAvatarUrl,
        keepsText ? title : arrived.title, keepsText ? body : arrived.body, arrived.masked, arrived.rating, arrived.verified,
        arrived.attachments, arrived.status, arrived.featured, arrived.likes, liked, own, arrived.replyCount,
        arrived.createdAt, arrived.editedAt, replies);
  }

  static Comment from(JsonObject o) {
    JsonObject author = JsonValues.object(o, "author");
    if (author == null) throw AppConnection.invalidResponse("The comment has no author");
    List<CommentAttachment> attachments = new ArrayList<>();
    for (JsonElement attachment : JsonValues.array(o, "attachments")) attachments.add(CommentAttachment.from(attachment.getAsJsonObject()));
    List<Comment> replies = new ArrayList<>();
    for (JsonElement reply : JsonValues.array(o, "replies")) replies.add(from(reply.getAsJsonObject()));
    Long rawRating = JsonValues.optionalNumber(o, "rating");
    return new Comment(JsonValues.requiredString(o, "id"), JsonValues.string(o, "parentId"), (int) JsonValues.number(o, "depth", 0),
        JsonValues.requiredString(author, "authorId"), JsonValues.requiredString(author, "name"), JsonValues.string(author, "avatarUrl"),
        JsonValues.string(o, "title"), JsonValues.string(o, "body"), JsonValues.bool(o, "masked"), rawRating == null ? null : rawRating.intValue(),
        JsonValues.bool(o, "verified"), List.copyOf(attachments), JsonValues.requiredString(o, "status"),
        JsonValues.bool(o, "featured"), JsonValues.number(o, "likes", 0), JsonValues.bool(o, "liked"),
        JsonValues.bool(o, "own"), JsonValues.number(o, "replyCount", 0), JsonValues.number(o, "createdAt", 0),
        JsonValues.optionalNumber(o, "editedAt"), List.copyOf(replies));
  }
}
