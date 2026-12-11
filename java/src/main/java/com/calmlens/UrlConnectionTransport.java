package com.calmlens;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.time.Duration;
import java.util.List;
import java.util.Map;

/**
 * Sends requests with {@link HttpURLConnection}, which Android and every JVM have: the app
 * client's transport on Android, where {@code java.net.http} doesn't exist. Redirects are not
 * followed, and bodies are streamed: fixed-length when the length is known, chunked otherwise.
 *
 * <p>On Android, {@code HttpURLConnection} sends every method the API uses, {@code PATCH}
 * included. The JDK's own implementation refuses {@code PATCH}, so on the JVM the clients use
 * {@code java.net.http} by default instead.
 */
public final class UrlConnectionTransport implements Transport {
  private final Duration connectTimeout;

  /** A transport that allows 10 seconds to connect. */
  public UrlConnectionTransport() { this(Duration.ofSeconds(10)); }

  /** @param connectTimeout time allowed to connect */
  public UrlConnectionTransport(Duration connectTimeout) {
    if (connectTimeout == null || connectTimeout.isNegative() || connectTimeout.isZero())
      throw new IllegalArgumentException("connectTimeout must be positive");
    this.connectTimeout = connectTimeout;
  }

  @Override public Response send(Request request) throws IOException {
    HttpURLConnection connection = (HttpURLConnection) request.uri().toURL().openConnection();
    connection.setInstanceFollowRedirects(false);
    connection.setUseCaches(false);
    connection.setConnectTimeout((int) Math.min(Integer.MAX_VALUE, connectTimeout.toMillis()));
    if (request.timeout() != null) connection.setReadTimeout((int) Math.max(1, Math.min(Integer.MAX_VALUE, request.timeout().toMillis())));
    connection.setRequestMethod(request.method());
    request.headers().forEach(connection::setRequestProperty);
    Body body = request.body();
    if (body != null && body.length() != 0) {
      connection.setDoOutput(true);
      if (body.length() > 0) connection.setFixedLengthStreamingMode(body.length());
      else connection.setChunkedStreamingMode(0);
      try (InputStream in = body.open(); OutputStream out = connection.getOutputStream()) {
        byte[] buffer = new byte[64 * 1024];
        for (int read; (read = in.read(buffer)) >= 0; ) out.write(buffer, 0, read);
      }
    }
    int status = connection.getResponseCode();
    Map<String, List<String>> headers = connection.getHeaderFields();
    InputStream stream = status >= 400 ? connection.getErrorStream() : connection.getInputStream();
    return new Response(status, headers, stream != null ? stream : new java.io.ByteArrayInputStream(new byte[0]));
  }
}
