package com.calmlens.app;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import java.util.ArrayList;
import java.util.List;

/**
 * A page of a thread's posts, or of one post's replies, with what the view needs about the
 * thread and its project.
 *
 * @param thread the thread and its project's settings
 * @param posts the posts, top-level ones with their first replies
 * @param nextCursor the next page's cursor, or null on the last page
 * @param restriction the signed-in reader's suspension or ban, when they can't post; null otherwise
 * @param viewerReview the signed-in viewer's own top-level review on this thread, when one exists
 */
public record CommentPage(CommentThread thread, List<Comment> posts, String nextCursor, AuthorRestriction restriction,
    Comment viewerReview) {

  /** Backwards-compatible constructor for pages without a viewer review. */
  public CommentPage(CommentThread thread, List<Comment> posts, String nextCursor, AuthorRestriction restriction) {
    this(thread, posts, nextCursor, restriction, null);
  }

  static CommentPage from(JsonObject o) {
    List<Comment> posts = new ArrayList<>();
    for (JsonElement post : JsonValues.array(o, "posts")) posts.add(Comment.from(post.getAsJsonObject()));
    JsonObject thread = JsonValues.object(o, "thread");
    if (thread == null) throw AppConnection.invalidResponse("The page has no thread");
    JsonObject viewer = JsonValues.object(o, "viewerReview");
    return new CommentPage(CommentThread.from(thread), List.copyOf(posts), JsonValues.string(o, "nextCursor"),
        AuthorRestriction.from(JsonValues.object(o, "restriction")), viewer == null ? null : Comment.from(viewer));
  }
}
