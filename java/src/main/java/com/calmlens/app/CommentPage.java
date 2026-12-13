package com.calmlens.app;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;

import java.util.ArrayList;
import java.util.List;

/**
 * A page of a thread's comments, or of one comment's replies, with what the view needs about the
 * thread and its project.
 *
 * @param thread the thread and its project's settings
 * @param comments the comments, top-level ones with their first replies
 * @param nextCursor the next page's cursor, or null on the last page
 * @param restriction the signed-in reader's suspension or ban, when they can't comment; null otherwise
 */
public record CommentPage(CommentThread thread, List<Comment> comments, String nextCursor, CommenterRestriction restriction) {
  static CommentPage from(JsonObject o) {
    List<Comment> comments = new ArrayList<>();
    for (JsonElement comment : JsonValues.array(o, "comments")) comments.add(Comment.from(comment.getAsJsonObject()));
    JsonObject thread = JsonValues.object(o, "thread");
    if (thread == null) throw AppConnection.invalidResponse("The page has no thread");
    return new CommentPage(CommentThread.from(thread), List.copyOf(comments), JsonValues.string(o, "nextCursor"),
        CommenterRestriction.from(JsonValues.object(o, "restriction")));
  }
}
