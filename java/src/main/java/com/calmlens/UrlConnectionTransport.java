package com.calmlens;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/**
 * Sends requests with {@link HttpURLConnection}, which Android and every JVM have: the app
 * client's transport on Android, where {@code java.net.http} doesn't exist. Redirects are not
 * followed, and bodies are streamed: fixed-length when the length is known, chunked otherwise.
 *
 * <p>A request's timeout bounds the whole exchange until the response headers arrive, and a body
 * write that makes no progress for the write timeout fails: {@code HttpURLConnection} has no write
 * timeout of its own, so a connection left on a network the device has switched away from would
 * otherwise block until the operating system gives up on it, many minutes later. Either one closes
 * the connection and throws {@link SocketTimeoutException}, which the clients retry.
 *
 * <p>On Android, {@code HttpURLConnection} sends every method the API uses, {@code PATCH}
 * included. The JDK's own implementation refuses {@code PATCH}, so on the JVM the clients use
 * {@code java.net.http} by default instead.
 */
public final class UrlConnectionTransport implements Transport {
  private static final ScheduledThreadPoolExecutor TIMER = new ScheduledThreadPoolExecutor(1, runnable -> {
    Thread thread = new Thread(runnable, "calmlens-url-connection-timeouts");
    thread.setDaemon(true);
    return thread;
  });

  static {
    TIMER.setRemoveOnCancelPolicy(true);
  }

  private final Duration connectTimeout;
  private final Duration writeTimeout;

  /** A transport that allows 10 seconds to connect and 30 seconds for each write of a body to progress. */
  public UrlConnectionTransport() { this(Duration.ofSeconds(10)); }

  /** @param connectTimeout time allowed to connect */
  public UrlConnectionTransport(Duration connectTimeout) { this(connectTimeout, Duration.ofSeconds(30)); }

  /**
   * @param connectTimeout time allowed to connect
   * @param writeTimeout time a body write may make no progress, as when the network goes away
   */
  public UrlConnectionTransport(Duration connectTimeout, Duration writeTimeout) {
    if (connectTimeout == null || connectTimeout.isNegative() || connectTimeout.isZero())
      throw new IllegalArgumentException("connectTimeout must be positive");
    if (writeTimeout == null || writeTimeout.isNegative() || writeTimeout.isZero())
      throw new IllegalArgumentException("writeTimeout must be positive");
    this.connectTimeout = connectTimeout;
    this.writeTimeout = writeTimeout;
  }

  @Override public Response send(Request request) throws IOException {
    HttpURLConnection connection = (HttpURLConnection) request.uri().toURL().openConnection();
    // What closed the connection: the request's deadline or a stalled write.
    AtomicReference<String> expired = new AtomicReference<>();
    ScheduledFuture<?> deadline = request.timeout() == null ? null
        : schedule(connection, expired, "No response within " + request.timeout(), request.timeout());
    ScheduledFuture<?> responseDeadline = null;
    try {
      connection.setInstanceFollowRedirects(false);
      connection.setUseCaches(false);
      connection.setConnectTimeout((int) Math.min(Integer.MAX_VALUE, connectTimeout.toMillis()));
      Duration readTimeout = request.timeout() != null ? request.timeout() : writeTimeout;
      connection.setReadTimeout((int) Math.max(1, Math.min(Integer.MAX_VALUE, readTimeout.toMillis())));
      connection.setRequestMethod(request.method());
      request.headers().forEach(connection::setRequestProperty);
      Body body = request.body();
      if (body != null && body.length() != 0) {
        connection.setDoOutput(true);
        if (body.length() > 0) connection.setFixedLengthStreamingMode(body.length());
        else connection.setChunkedStreamingMode(0);
        try (InputStream in = body.open(); OutputStream out = connection.getOutputStream()) {
          byte[] buffer = new byte[64 * 1024];
          for (int read; (read = in.read(buffer)) >= 0; ) {
            ScheduledFuture<?> stall = schedule(connection, expired, "The request body made no progress for " + writeTimeout, writeTimeout);
            try {
              out.write(buffer, 0, read);
            } finally {
              stall.cancel(false);
            }
          }
        }
      }
      if (request.timeout() == null) {
        responseDeadline = schedule(connection, expired, "No response within " + writeTimeout, writeTimeout);
      }
      int status = connection.getResponseCode();
      Map<String, List<String>> headers = connection.getHeaderFields();
      InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
      return new Response(status, headers, stream != null ? stream : new java.io.ByteArrayInputStream(new byte[0]));
    } catch (IOException failure) {
      String reason = expired.get();
      if (reason == null || failure instanceof SocketTimeoutException) throw failure;
      SocketTimeoutException timedOut = new SocketTimeoutException(reason);
      timedOut.initCause(failure);
      throw timedOut;
    } finally {
      if (responseDeadline != null) responseDeadline.cancel(false);
      if (deadline != null) deadline.cancel(false);
    }
  }

  /** Closes {@code connection} after {@code delay}, recording why, unless cancelled first. */
  private static ScheduledFuture<?> schedule(HttpURLConnection connection, AtomicReference<String> expired, String reason, Duration delay) {
    return TIMER.schedule(() -> {
      if (expired.compareAndSet(null, reason)) connection.disconnect();
    }, Math.max(1, delay.toMillis()), TimeUnit.MILLISECONDS);
  }
}
