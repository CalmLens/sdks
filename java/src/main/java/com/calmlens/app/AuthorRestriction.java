package com.calmlens.app;

import com.google.gson.JsonObject;

import java.util.Map;

/**
 * Why a signed-in reader can't post for now: the project suspended or banned them.
 *
 * @param status {@code suspended} or {@code banned}
 * @param until when a suspension ends, in milliseconds since the epoch; null for a ban
 */
public record AuthorRestriction(String status, Long until) {
  static AuthorRestriction from(JsonObject o) {
    if (o == null) return null;
    String status = JsonValues.string(o, "status");
    return status == null ? null : new AuthorRestriction(status, JsonValues.optionalNumber(o, "until"));
  }

  /**
   * The restriction an {@code author/restricted} error's details describe, or a suspension when
   * they say nothing.
   *
   * @param details the error's details
   * @return the restriction
   */
  public static AuthorRestriction fromDetails(Map<String, Object> details) {
    Object status = details.get("status");
    Object until = details.get("until");
    return new AuthorRestriction(status instanceof String s ? s : "suspended", until instanceof Number n ? n.longValue() : null);
  }
}
