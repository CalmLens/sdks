package com.calmlens;

import java.time.Duration;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.jspecify.annotations.Nullable;

/**
 * How long CalmLens itself spent on a request, read from the response's {@code Server-Timing}
 * header: the whole handler ({@link #getTotal()}), its named phases, such as {@code db} or {@code
 * moderation}, and whether the request started a new server instance ({@link #isCold()}). The rest
 * of an attempt's duration was spent outside CalmLens: the network, TLS, sending the request body
 * and the caller's own machine.
 */
public final class ServerTiming {
  private static final Pattern DURATION = Pattern.compile("[0-9]+(\\.[0-9]+)?");
  private final Duration total;
  private final Map<String, Duration> phases;
  private final boolean cold;

  private ServerTiming(Duration total, Map<String, Duration> phases, boolean cold) {
    this.total = total;
    this.phases = Collections.unmodifiableMap(phases);
    this.cold = cold;
  }

  /** @return the server's time on the request: the {@code total} metric */
  public Duration getTotal() { return total; }

  /** @return every other metric with a duration, by name, in the header's order */
  public Map<String, Duration> getPhases() { return phases; }

  /** @return whether the request was the first a new server instance handled (the {@code cold} metric) */
  public boolean isCold() { return cold; }

  /**
   * Parses {@code Server-Timing} header values. It never throws: a header without a valid {@code
   * total} duration gives null, and a metric it can't read is left out.
   *
   * @param values the header's values, each a comma-separated list of metrics, or null
   * @return the timing, or null when there is none
   */
  public static @Nullable ServerTiming parse(@Nullable List<String> values) {
    if (values == null || values.isEmpty()) return null;
    return parse(String.join(",", values));
  }

  /**
   * Parses a {@code Server-Timing} header value. It never throws: a header without a valid {@code
   * total} duration gives null, and a metric it can't read is left out.
   *
   * @param header the header, a comma-separated list of metrics, or null
   * @return the timing, or null when there is none
   */
  public static @Nullable ServerTiming parse(@Nullable String header) {
    if (header == null) return null;
    Duration total = null;
    boolean cold = false;
    Set<String> seen = new HashSet<>();
    Map<String, Duration> phases = new LinkedHashMap<>();
    for (String metric : split(header, ',')) {
      List<String> parts = split(metric, ';');
      String name = trim(parts.get(0));
      // Only the first metric of each name counts.
      if (name.isEmpty() || !seen.add(name)) continue;
      String dur = null;
      boolean hasDur = false;
      for (String parameter : parts.subList(1, parts.size())) {
        int equals = parameter.indexOf('=');
        String key = trim(equals < 0 ? parameter : parameter.substring(0, equals)).toLowerCase(Locale.ROOT);
        if (!key.equals("dur") || hasDur) continue;
        hasDur = true;
        dur = equals < 0 ? null : trim(parameter.substring(equals + 1));
      }
      Duration duration = dur != null && DURATION.matcher(dur).matches() ? millis(Double.parseDouble(dur)) : null;
      if (name.equals("cold")) cold = true;
      else if (duration == null) continue;
      else if (name.equals("total")) total = duration;
      else phases.put(name, duration);
    }
    return total == null ? null : new ServerTiming(total, phases, cold);
  }

  /**
   * The part of an attempt spent outside CalmLens: {@code duration} less the server's total, never
   * below zero; null without a timing. Internal: not part of the public API.
   */
  static @Nullable Duration clientOverhead(@Nullable Duration duration, @Nullable ServerTiming timing) {
    if (duration == null || timing == null) return null;
    Duration overhead = duration.minus(timing.total);
    return overhead.isNegative() ? Duration.ZERO : overhead;
  }

  /** A {@code Server-Timing} duration, in fractional milliseconds, to the nanosecond. */
  private static Duration millis(double milliseconds) { return Duration.ofNanos(Math.round(milliseconds * 1e6)); }

  /** Splits on {@code separator} outside double-quoted strings. */
  private static List<String> split(String text, char separator) {
    List<String> parts = new ArrayList<>();
    StringBuilder part = new StringBuilder();
    boolean quoted = false;
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      if (quoted && c == '\\' && i + 1 < text.length()) { part.append(c).append(text.charAt(++i)); continue; }
      if (c == '"') quoted = !quoted;
      if (c == separator && !quoted) { parts.add(part.toString()); part.setLength(0); }
      else part.append(c);
    }
    parts.add(part.toString());
    return parts;
  }

  /** {@code text} without leading and trailing spaces and tabs. */
  private static String trim(String text) {
    int start = 0, end = text.length();
    while (start < end && (text.charAt(start) == ' ' || text.charAt(start) == '\t')) start++;
    while (end > start && (text.charAt(end - 1) == ' ' || text.charAt(end - 1) == '\t')) end--;
    return text.substring(start, end);
  }

  @Override public boolean equals(Object other) {
    return other instanceof ServerTiming timing && timing.total.equals(total) && timing.cold == cold && timing.phases.equals(phases);
  }

  @Override public int hashCode() { return java.util.Objects.hash(total, phases, cold); }

  @Override public String toString() {
    return "ServerTiming[total=" + total + " phases=" + phases + (cold ? " cold" : "") + "]";
  }
}
