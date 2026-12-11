package com.calmlens.app;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonPrimitive;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Reads response fields, treating a missing or null field as absent. */
final class JsonValues {
  private JsonValues() {}

  static String string(JsonObject o, String key) {
    JsonElement value = o.get(key);
    return value == null || value.isJsonNull() ? null : value.getAsString();
  }

  static String requiredString(JsonObject o, String key) {
    String value = string(o, key);
    if (value == null) throw AppConnection.invalidResponse("The response has no " + key);
    return value;
  }

  static long number(JsonObject o, String key, long fallback) {
    JsonElement value = o.get(key);
    return value == null || value.isJsonNull() ? fallback : value.getAsLong();
  }

  static Long optionalNumber(JsonObject o, String key) {
    JsonElement value = o.get(key);
    return value == null || value.isJsonNull() ? null : value.getAsLong();
  }

  static boolean bool(JsonObject o, String key) {
    JsonElement value = o.get(key);
    return value != null && !value.isJsonNull() && value.getAsBoolean();
  }

  static JsonObject object(JsonObject o, String key) {
    JsonElement value = o.get(key);
    return value != null && value.isJsonObject() ? value.getAsJsonObject() : null;
  }

  static JsonArray array(JsonObject o, String key) {
    JsonElement value = o.get(key);
    return value != null && value.isJsonArray() ? value.getAsJsonArray() : new JsonArray();
  }

  static Map<String, Object> toMap(JsonObject object) {
    Map<String, Object> out = new LinkedHashMap<>();
    for (Map.Entry<String, JsonElement> entry : object.entrySet()) out.put(entry.getKey(), toValue(entry.getValue()));
    return out;
  }

  static Object toValue(JsonElement value) {
    if (value == null || value.isJsonNull()) return null;
    if (value.isJsonObject()) return toMap(value.getAsJsonObject());
    if (value.isJsonArray()) {
      List<Object> items = new ArrayList<>();
      for (JsonElement item : value.getAsJsonArray()) items.add(toValue(item));
      return items;
    }
    JsonPrimitive primitive = value.getAsJsonPrimitive();
    if (primitive.isBoolean()) return primitive.getAsBoolean();
    if (primitive.isNumber()) {
      double number = primitive.getAsDouble();
      return number == Math.rint(number) && Math.abs(number) < 9.0e15 ? (Object) primitive.getAsLong() : (Object) number;
    }
    return primitive.getAsString();
  }
}
