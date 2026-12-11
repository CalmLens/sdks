package com.calmlens.app;

import com.google.gson.JsonObject;

/**
 * The signed-in reader.
 *
 * @param id their commenter ID, also their author ID
 * @param externalId your user ID, from the token your server signed
 * @param name their display name
 * @param avatarUrl their picture once it is allowed, or null
 * @param email their email address for reply emails, or null
 * @param replyEmails whether they get reply emails
 */
public record Commenter(String id, String externalId, String name, String avatarUrl, String email, boolean replyEmails) {
  static Commenter from(JsonObject o) {
    JsonObject avatar = JsonValues.object(o, "avatar");
    return new Commenter(JsonValues.requiredString(o, "id"), JsonValues.string(o, "externalId"), JsonValues.requiredString(o, "name"),
        avatar == null ? null : JsonValues.string(avatar, "url"), JsonValues.string(o, "email"), JsonValues.bool(o, "replyEmails"));
  }
}
