package com.calmlens;

import java.time.Duration;
import java.util.Comparator;
import java.util.Map;
import java.util.Optional;
import java.util.stream.Collectors;
import org.jspecify.annotations.Nullable;

/**
 * One attempt of a request, as {@link RequestListener#onAttempt} receives it. It never holds the
 * API key, request or response bodies, query strings or signed URLs.
 */
public final class RequestEvent {
  private final @Nullable String operation;
  private final String method, path;
  private final int attempt;
  private final @Nullable Duration delay;
  private final int status;
  private final @Nullable String requestId, errorCode;
  private final Duration duration;
  private final @Nullable ServerTiming serverTiming;

  RequestEvent(@Nullable String operation, String method, String path, int attempt, @Nullable Duration delay, int status,
      @Nullable String requestId, @Nullable String errorCode, Duration duration, @Nullable ServerTiming serverTiming) {
    this.operation = operation;
    this.method = method;
    this.path = path;
    this.attempt = attempt;
    this.delay = delay;
    this.status = status;
    this.requestId = requestId;
    this.errorCode = errorCode;
    this.duration = duration;
    this.serverTiming = serverTiming;
  }

  /** @return the SDK operation, such as {@code assets.retrieve}; empty for {@code request} and CDN fetches */
  public Optional<String> getOperation() { return Optional.ofNullable(operation); }

  /** @return the HTTP method */
  public String getMethod() { return method; }

  /** @return the request path without its query; signed asset grants are redacted */
  public String getPath() { return path; }

  /** @return the attempt, 1 for the first */
  public int getAttempt() { return attempt; }

  /** @return the wait before the next attempt; empty when the request won't be retried */
  public Optional<Duration> getDelay() { return Optional.ofNullable(delay); }

  /** @return the HTTP status, or 0 when no response arrived */
  public int getStatus() { return status; }

  /** @return the response's request ID */
  public Optional<String> getRequestId() { return Optional.ofNullable(requestId); }

  /** @return the error code of a failed attempt */
  public Optional<String> getErrorCode() { return Optional.ofNullable(errorCode); }

  /** @return how long the attempt took */
  public Duration getDuration() { return duration; }

  /**
   * The server's own time on the attempt, from the response's {@code Server-Timing} header.
   *
   * @return the timing; empty when no response arrived (a timeout or connection failure), the
   *     header is missing or unreadable, or the offline mock answered
   */
  public Optional<ServerTiming> getServerTiming() { return Optional.ofNullable(serverTiming); }

  /**
   * The attempt's time outside CalmLens: {@link #getDuration()} less the server's total (never
   * below zero), spent on the network, TLS, sending the request body and the caller's own machine.
   *
   * @return the overhead; empty when {@link #getServerTiming()} is
   */
  public Optional<Duration> getClientOverhead() {
    return Optional.ofNullable(ServerTiming.clientOverhead(duration, serverTiming));
  }

  /** The log line: {@code text.classify POST /v1/text/classify 200 1240 ms (server 380 ms: db 120, moderation 210; client 860 ms) req …}. */
  String logLine() {
    StringBuilder line = new StringBuilder();
    if (operation != null) line.append(operation).append(' ');
    line.append(method).append(' ').append(path).append(' ').append(status == 0 && errorCode != null ? errorCode : String.valueOf(status))
        .append(' ').append(duration.toMillis()).append(" ms");
    if (serverTiming != null) {
      line.append(" (server ").append(roundedMillis(serverTiming.getTotal())).append(" ms");
      String largest = serverTiming.getPhases().entrySet().stream()
          .sorted(Map.Entry.<String, Duration>comparingByValue(Comparator.reverseOrder())).limit(3)
          .map(phase -> phase.getKey() + " " + roundedMillis(phase.getValue())).collect(Collectors.joining(", "));
      if (!largest.isEmpty()) line.append(": ").append(largest);
      if (serverTiming.isCold()) line.append(", cold start");
      line.append("; client ").append(roundedMillis(getClientOverhead().orElseThrow())).append(" ms)");
    }
    if (status != 0 && errorCode != null) line.append(' ').append(errorCode);
    if (requestId != null) line.append(" req ").append(requestId);
    if (delay != null) line.append("; retrying in ").append(delay.toMillis()).append(" ms");
    return line.toString();
  }

  /** {@code duration} in whole milliseconds, rounded. */
  private static long roundedMillis(Duration duration) { return Math.round(duration.toNanos() / 1e6); }

  @Override public String toString() {
    return "RequestEvent[" + (operation == null ? "" : operation + " ") + method + " " + path + " attempt=" + attempt + " status=" + status
        + (requestId == null ? "" : " requestId=" + requestId) + (errorCode == null ? "" : " error=" + errorCode)
        + " duration=" + duration.toMillis() + "ms"
        + (serverTiming == null ? "" : " server=" + roundedMillis(serverTiming.getTotal()) + "ms client=" + roundedMillis(getClientOverhead().orElseThrow()) + "ms")
        + (delay == null ? "" : " retryIn=" + delay.toMillis() + "ms") + "]";
  }
}
