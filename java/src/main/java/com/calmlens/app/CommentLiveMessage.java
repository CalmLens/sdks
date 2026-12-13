package com.calmlens.app;

import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

/**
 * What a thread's live connection sends: a post that appeared or changed ({@code post}), a
 * post moderation removed ({@code removed}), the thread's post count ({@code count}), or the
 * thread's status when it's closed or reopened ({@code thread}). Connect to
 * {@link CalmLensCommentsClient#liveUrl(String)} with a WebSocket and parse each text message.
 *
 * @param type {@code post}, {@code removed}, {@code count} or {@code thread}
 * @param post the post, for {@code post}
 * @param postId the removed post's ID, for {@code removed}
 * @param postCount the posts readers can see, for {@code count}
 * @param status {@code open} or {@code closed}, for {@code thread}
 */
public record CommentLiveMessage(String type, Comment post, String postId, Long postCount, String status) {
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
        case "post": {
          JsonObject post = JsonValues.object(o, "post");
          return post == null ? null : new CommentLiveMessage(type, Comment.from(post), null, null, null);
        }
        case "removed": {
          String id = JsonValues.string(o, "postId");
          return id == null ? null : new CommentLiveMessage(type, null, id, null, null);
        }
        case "count": {
          Long count = JsonValues.optionalNumber(o, "postCount");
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
