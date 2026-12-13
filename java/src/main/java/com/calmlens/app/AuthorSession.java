package com.calmlens.app;

import com.google.gson.JsonObject;

/**
 * A signed-in reader's session.
 *
 * @param session the session token, sent as {@code Authorization: Bearer}; keep it in the app's
 *     secure storage to stay signed in
 * @param expiresAt when it expires, in milliseconds since the Unix epoch
 * @param author the reader
 */
public record AuthorSession(String session, long expiresAt, DiscussionAuthor author) {
  @Override public String toString() { return "AuthorSession[expiresAt=" + expiresAt + ", author=" + author + "]"; }

  static AuthorSession from(JsonObject o) {
    JsonObject author = JsonValues.object(o, "author");
    if (author == null) throw AppConnection.invalidResponse("The session has no author");
    return new AuthorSession(JsonValues.requiredString(o, "session"), JsonValues.number(o, "expiresAt", 0), DiscussionAuthor.from(author));
  }
}
