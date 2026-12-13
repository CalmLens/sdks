package com.calmlens.app;

import com.google.gson.JsonObject;

/**
 * A pass from a project's human check, sent with requests until it expires.
 *
 * @param pass the pass, sent as {@code x-calmlens-human-pass}
 * @param expiresAt when it expires, in milliseconds since the Unix epoch
 */
record HumanPass(String pass, long expiresAt) {
  static HumanPass from(JsonObject o) {
    return new HumanPass(JsonValues.requiredString(o, "pass"), JsonValues.number(o, "expiresAt", 0));
  }
}
