package com.calmlens.app;

import com.google.gson.JsonObject;

import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Aggregated star ratings for a review thread.
 *
 * @param count total number of published rated reviews
 * @param average mean star rating (0 when there are no ratings)
 * @param counts number of reviews per star value ({@code "1"} through {@code "5"})
 */
public record RatingSummary(long count, double average, Map<String, Long> counts) {
  /** Empty summary for threads without ratings. */
  public static final RatingSummary EMPTY = new RatingSummary(0L, 0.0, Map.of(
      "1", 0L,
      "2", 0L,
      "3", 0L,
      "4", 0L,
      "5", 0L));

  /** @param star star bucket ({@code 1}–{@code 5}) @return count of reviews with that rating */
  public long countFor(int star) {
    Long value = counts.get(String.valueOf(star));
    return value == null ? 0L : value;
  }

  static RatingSummary from(JsonObject o) {
    if (o == null) return EMPTY;
    JsonObject rawCounts = JsonValues.object(o, "counts");
    Map<String, Long> parsed = new LinkedHashMap<>();
    for (int star = 1; star <= 5; star++) {
      String key = String.valueOf(star);
      parsed.put(key, rawCounts == null ? 0L : JsonValues.number(rawCounts, key, 0L));
    }
    double average = o.has("average") && !o.get("average").isJsonNull() ? o.get("average").getAsDouble() : 0.0;
    return new RatingSummary(JsonValues.number(o, "count", 0L), average, Map.copyOf(parsed));
  }
}
