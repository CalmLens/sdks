package com.calmlens.app;

import com.google.gson.JsonObject;

import java.util.Map;

/**
 * Why a signed-in reader can't comment for now: the project suspended or banned them.
 *
 * @param status {@code suspended} or {@code banned}
 * @param until when a suspension ends, in milliseconds since the epoch; null for a ban
 */
public record CommenterRestriction(String status, Long until) {
  static CommenterRestriction from(JsonObject o) {
    if (o == null) return null;
    String status = JsonValues.string(o, "status");
    return status == null ? null : new CommenterRestriction(status, JsonValues.optionalNumber(o, "until"));
  }

  /**
   * The restriction a {@code commenter/restricted} error's details describe, or a suspension when
   * they say nothing.
   *
   * @param details the error's details
   * @return the restriction
   */
  public static CommenterRestriction fromDetails(Map<String, Object> details) {
    Object status = details.get("status");
    Object until = details.get("until");
    return new CommenterRestriction(status instanceof String s ? s : "suspended", until instanceof Number n ? n.longValue() : null);
  }
}
