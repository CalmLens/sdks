package com.calmlens.app;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

/**
 * What a thread's live connection sends: a comment that appeared or changed ({@code comment}), a
 * comment moderation removed ({@code removed}), the thread's comment count ({@code count}), or the
 * thread's status when it's closed or reopened ({@code thread}). Connect to
 * {@link CalmLensCommentsClient#liveUrl(String)} with a WebSocket and parse each text message.
 *
 * @param type {@code comment}, {@code removed}, {@code count} or {@code thread}
 * @param comment the comment, for {@code comment}
 * @param commentId the removed comment's ID, for {@code removed}
 * @param commentCount the comments readers can see, for {@code count}
 * @param status {@code open} or {@code closed}, for {@code thread}
 */
public record CommentLiveMessage(String type, Comment comment, String commentId, Long commentCount, String status) {
  /**
   * Parses a live message.
   *
   * @param text the message's JSON text
   * @return the message, or null for one this version doesn't know
   */
  public static CommentLiveMessage parse(String text) {
    try {
      JsonObject o = JsonParser.parseString(text).getAsJsonObject();
      String type = JsonValues.string(o, "type");
      if (type == null) return null;
      switch (type) {
        case "comment": {
          JsonObject comment = JsonValues.object(o, "comment");
          return comment == null ? null : new CommentLiveMessage(type, Comment.from(comment), null, null, null);
        }
        case "removed": {
          String id = JsonValues.string(o, "commentId");
          return id == null ? null : new CommentLiveMessage(type, null, id, null, null);
        }
        case "count": {
          Long count = JsonValues.optionalNumber(o, "commentCount");
          return count == null ? null : new CommentLiveMessage(type, null, null, count, null);
        }
        case "thread": {
          String status = JsonValues.string(o, "status");
          return status == null ? null : new CommentLiveMessage(type, null, null, null, status);
        }
        default:
          return null;
      }
    } catch (RuntimeException unreadable) {
      return null;
    }
  }
}
