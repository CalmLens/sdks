package com.calmlens.internal;

import com.calmlens.Transport;

import java.io.IOException;
import java.io.InputStream;
import java.io.UncheckedIOException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;

/**
 * Sends requests with {@link HttpClient}, streaming bodies from memory, files or streams: the
 * default transport on the JVM. Android has no {@code java.net.http}, so apps use {@link
 * com.calmlens.UrlConnectionTransport} instead.
 */
@JvmOnly
public final class JdkHttpTransport implements Transport {
  private final HttpClient http;

  /** @param http the client to send with; it should not follow redirects */
  public JdkHttpTransport(HttpClient http) { this.http = http; }

  @Override public Response send(Request request) throws IOException, InterruptedException {
    HttpRequest.Builder builder = HttpRequest.newBuilder(request.uri());
    if (request.timeout() != null) builder.timeout(request.timeout());
    request.headers().forEach(builder::header);
    Body body = request.body();
    HttpRequest.BodyPublisher publisher;
    if (body == null) publisher = HttpRequest.BodyPublishers.noBody();
    else if (body.bytes() != null) publisher = HttpRequest.BodyPublishers.ofByteArray(body.bytes());
    else if (body.file() != null) publisher = HttpRequest.BodyPublishers.ofFile(body.file());
    else {
      HttpRequest.BodyPublisher stream = HttpRequest.BodyPublishers.ofInputStream(() -> {
        try { return body.open(); } catch (IOException e) { throw new UncheckedIOException(e); }
      });
      // A stream of unknown length is sent chunked; an empty one has no body.
      publisher = body.length() < 0 ? stream : body.length() == 0 ? HttpRequest.BodyPublishers.noBody()
          : HttpRequest.BodyPublishers.fromPublisher(stream, body.length());
    }
    HttpResponse<InputStream> response = http.send(builder.method(request.method(), publisher).build(), HttpResponse.BodyHandlers.ofInputStream());
    return new Response(response.statusCode(), response.headers().map(), response.body());
  }
}
