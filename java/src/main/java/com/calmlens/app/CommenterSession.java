package com.calmlens.app;

import com.google.gson.JsonObject;

/**
 * A signed-in reader's session.
 *
 * @param session the session token, sent as {@code Authorization: Bearer}; keep it in the app's
 *     secure storage to stay signed in
 * @param expiresAt when it expires, in milliseconds since the Unix epoch
 * @param commenter the reader
 */
public record CommenterSession(String session, long expiresAt, Commenter commenter) {
  @Override public String toString() { return "CommenterSession[expiresAt=" + expiresAt + ", commenter=" + commenter + "]"; }

  static CommenterSession from(JsonObject o) {
    JsonObject commenter = JsonValues.object(o, "commenter");
    if (commenter == null) throw AppConnection.invalidResponse("The session has no commenter");
    return new CommenterSession(JsonValues.requiredString(o, "session"), JsonValues.number(o, "expiresAt", 0), Commenter.from(commenter));
  }
}
