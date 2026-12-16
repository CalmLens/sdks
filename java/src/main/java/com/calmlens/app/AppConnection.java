package com.calmlens.app;

import com.calmlens.ErrorCodes;
import com.calmlens.Transport;
import com.calmlens.UrlConnectionTransport;
import com.calmlens.exception.CalmLensException;
import com.calmlens.internal.JdkHttpTransport;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonSyntaxException;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InterruptedIOException;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;

/**
 * Sends the app clients' requests: JSON in and out, API refusals as {@link CalmLensException} with
 * the API's code, status and details, and retries of requests that are safe to repeat.
 */
final class AppConnection {
  static final String DEFAULT_BASE_URL = "https://api.calmlens.com/v1";
  static final String DEFAULT_CDN_BASE_URL = "https://cdn.calmlens.com/v1";
  static final String VERSION = loadVersion();
  static final String USER_AGENT = "calmlens-app-java/" + VERSION;
  /** Error bodies and JSON responses larger than this are refused. */
  private static final int MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

  final String baseUrl;
  final Transport transport;
  final Duration timeout;
  final int maxRetries;
  private final Sleeper sleeper;

  /** Waits between retries; tests pass one that doesn't. */
  interface Sleeper { void sleep(Duration delay) throws InterruptedException; }

  AppConnection(String baseUrl, Transport transport, Duration timeout, int maxRetries, Sleeper sleeper) {
    this.baseUrl = trimBase(baseUrl == null ? DEFAULT_BASE_URL : baseUrl, "baseUrl");
    this.transport = transport != null ? transport : defaultTransport();
    this.timeout = timeout;
    this.maxRetries = maxRetries;
    this.sleeper = sleeper != null ? sleeper : delay -> Thread.sleep(delay.toMillis());
  }

  /**
   * {@code java.net.http} where the runtime has it (the JVM), else {@link HttpURLConnection}
   * (Android). Only the class's name is looked up, so Android never loads it.
   */
  static Transport defaultTransport() {
    try {
      Class.forName("java.net.http.HttpClient");
    } catch (ClassNotFoundException | LinkageError android) {
      return new UrlConnectionTransport();
    }
    return JdkTransportHolder.create();
  }

  /** Kept apart so that only a runtime with {@code java.net.http} loads it. */
  @com.calmlens.internal.JvmOnly
  private static final class JdkTransportHolder {
    static Transport create() {
      return new JdkHttpTransport(java.net.http.HttpClient.newBuilder()
          .followRedirects(java.net.http.HttpClient.Redirect.NEVER).connectTimeout(Duration.ofSeconds(10)).build());
    }
  }

  private static String loadVersion() {
    try (InputStream in = AppConnection.class.getResourceAsStream("/com/calmlens/sdk.properties")) {
      java.util.Properties properties = new java.util.Properties();
      if (in != null) properties.load(in);
      String version = properties.getProperty("version", "");
      return version.isEmpty() || version.startsWith("$") ? "0.0.0-dev" : version;
    } catch (IOException e) {
      return "0.0.0-dev";
    }
  }

  static String trimBase(String url, String name) {
    String trimmed = url.replaceAll("/+$", "");
    URI uri;
    try { uri = URI.create(trimmed); } catch (IllegalArgumentException e) { throw config(name + " must be an absolute http(s) URL"); }
    if (uri.getScheme() == null || !(uri.getScheme().equals("https") || uri.getScheme().equals("http")) || uri.getHost() == null)
      throw config(name + " must be an absolute http(s) URL");
    return trimmed;
  }

  static CalmLensException config(String message) { return CalmLensException.of(ErrorCodes.SDK_INVALID_CONFIG, message); }

  static CalmLensException argument(String message) { return CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, message); }

  static CalmLensException invalidResponse(String message) { return CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, message); }

  static String newIdempotencyKey() { return UUID.randomUUID().toString(); }

  static String decodeTokenProjectId(String token) {
    JsonObject claims = decodeTokenClaims(token);
    return claims == null ? null : JsonValues.string(claims, "p");
  }

  static String decodeTokenRootFolderId(String token) {
    JsonObject claims = decodeTokenClaims(token);
    if (claims == null) return null;
    JsonObject read = JsonValues.object(claims, "r");
    return read == null ? null : JsonValues.string(read, "f");
  }

  private static JsonObject decodeTokenClaims(String token) {
    if (token == null || !token.startsWith("clct_")) return null;
    String rest = token.substring("clct_".length());
    int dot = rest.indexOf('.');
    if (dot <= 0 || dot == rest.length() - 1 || rest.indexOf('.', dot + 1) >= 0) return null;
    String body = rest.substring(0, dot);
    try {
      String json = new String(Base64.getUrlDecoder().decode(body), StandardCharsets.UTF_8);
      JsonElement parsed = JsonParser.parseString(json);
      return parsed.isJsonObject() ? parsed.getAsJsonObject() : null;
    } catch (RuntimeException ignored) {
      return null;
    }
  }

  static String fetchTokenFromUrl(Transport transport, Duration timeout, String tokenUrl, String projectId) {
    if (tokenUrl == null || tokenUrl.trim().isEmpty()) throw CalmLensException.of("client-token/missing", "No client token");
    AppConnection endpoint = new AppConnection(DEFAULT_BASE_URL, transport, timeout, 0, null);
    JsonObject body = new JsonObject();
    if (projectId != null && !projectId.trim().isEmpty()) body.addProperty("projectId", projectId);
    JsonObject response;
    try {
      response = endpoint.send("POST", tokenUrl, Map.of("Content-Type", "application/json"),
          Transport.Body.ofBytes(body.toString().getBytes(StandardCharsets.UTF_8)), false);
    } catch (CalmLensException e) {
      throw CalmLensException.of("client-token/refused", "Your token endpoint failed: " + e.getMessage(), e.getDetails(),
          e.getStatus(), e.getHeaders(), e.getRequestId().orElse(null), e.getTraceId().orElse(null), e.getBody().orElse(null), e);
    }
    String token = JsonValues.string(response, "token");
    if (token == null || token.trim().isEmpty()) {
      throw CalmLensException.of("client-token/refused", "Your token endpoint answered without a token");
    }
    return token;
  }

  /** HTTP status and parsed JSON object from one request. */
  record Reply(int status, JsonObject json) {}

  /** A JSON request to {@code path} beneath the base URL; the body, when given, is sent as JSON. */
  JsonObject json(String method, String path, JsonElement body, Map<String, String> headers, boolean retryable) {
    Map<String, String> sent = new LinkedHashMap<>(headers);
    Transport.Body payload = null;
    if (body != null) {
      sent.put("Content-Type", "application/json");
      payload = Transport.Body.ofBytes(body.toString().getBytes(StandardCharsets.UTF_8));
    }
    return send(method, baseUrl + path, sent, payload, retryable);
  }

  /** Sends a request and reads its JSON object response, retrying network failures and 429/5xx when allowed. */
  JsonObject send(String method, String url, Map<String, String> headers, Transport.Body body, boolean retryable) {
    return sendReply(method, url, headers, body, retryable).json();
  }

  /** Sends a request and returns its HTTP status and JSON object response. */
  Reply sendReply(String method, String url, Map<String, String> headers, Transport.Body body, boolean retryable) {
    Map<String, String> sent = new LinkedHashMap<>(headers);
    sent.putIfAbsent("Accept", "application/json");
    sent.put("User-Agent", USER_AGENT);
    boolean canRetry = retryable && (body == null || body.replayable());
    for (int attempt = 0; ; attempt++) {
      Transport.Response response;
      try {
        response = transport.send(new Transport.Request(method, URI.create(url), sent, body, timeout));
      } catch (InterruptedException e) {
        Thread.currentThread().interrupt();
        throw CalmLensException.of(ErrorCodes.SDK_CANCELLED, "The request was interrupted", e);
      } catch (IOException e) {
        // java.net.http's timeout is matched by name: Android doesn't have the class.
        boolean timedOut = e instanceof SocketTimeoutException || e.getClass().getName().equals("java.net.http.HttpTimeoutException");
        if (!timedOut && e instanceof InterruptedIOException)
          throw CalmLensException.of(ErrorCodes.SDK_CANCELLED, "The request was interrupted", e);
        if (canRetry && attempt < maxRetries) { pause(attempt, null); continue; }
        if (timedOut) throw CalmLensException.of(ErrorCodes.SDK_TIMEOUT, "The request timed out", e);
        throw CalmLensException.of(ErrorCodes.SDK_TRANSPORT_ERROR, "The request could not be sent: " + e.getMessage(), e);
      }
      String text;
      try (response) {
        text = read(response.body());
      } catch (IOException e) {
        if (canRetry && attempt < maxRetries) { pause(attempt, null); continue; }
        throw CalmLensException.of(ErrorCodes.SDK_TRANSPORT_ERROR, "The response could not be read", e);
      }
      int status = response.status();
      if (status >= 200 && status < 300) return new Reply(status, parseObject(text, status));
      if (canRetry && attempt < maxRetries && (status == 429 || status >= 500)) {
        pause(attempt, CalmLensException.retryAfter(response.header("Retry-After")));
        continue;
      }
      throw refusal(status, text, response);
    }
  }

  private void pause(int attempt, Duration retryAfter) {
    long base = Math.min(8000, 250L << Math.min(attempt, 5));
    Duration delay = retryAfter != null ? retryAfter : Duration.ofMillis(base / 2 + (long) (Math.random() * base / 2));
    try { sleeper.sleep(delay); } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      throw CalmLensException.of(ErrorCodes.SDK_CANCELLED, "The request was interrupted", e);
    }
  }

  static String read(InputStream in) throws IOException {
    ByteArrayOutputStream out = new ByteArrayOutputStream();
    byte[] buffer = new byte[16 * 1024];
    for (int read; (read = in.read(buffer)) >= 0; ) {
      out.write(buffer, 0, read);
      if (out.size() > MAX_RESPONSE_BYTES) throw new IOException("The response is too large");
    }
    return out.toString(StandardCharsets.UTF_8.name());
  }

  private static JsonObject parseObject(String text, int status) {
    if (text.trim().isEmpty()) return new JsonObject();
    try {
      JsonElement parsed = JsonParser.parseString(text);
      if (parsed.isJsonObject()) return parsed.getAsJsonObject();
    } catch (JsonSyntaxException ignored) { /* reported below */ }
    throw CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, "The API returned no JSON object", null, status, null, null, null, null);
  }

  /** An API refusal: its body's code, message and details, else {@code sdk/http-error}. */
  private static CalmLensException refusal(int status, String text, Transport.Response response) {
    String code = ErrorCodes.SDK_HTTP_ERROR, message = "HTTP " + status, requestId = null, traceId = null;
    Map<String, Object> details = null;
    try {
      JsonElement parsed = JsonParser.parseString(text);
      if (parsed.isJsonObject()) {
        JsonObject error = parsed.getAsJsonObject();
        if (error.has("code") && error.get("code").isJsonPrimitive()) code = error.get("code").getAsString();
        if (error.has("message") && error.get("message").isJsonPrimitive()) message = error.get("message").getAsString();
        if (error.has("requestId") && error.get("requestId").isJsonPrimitive()) requestId = error.get("requestId").getAsString();
        if (error.has("traceId") && error.get("traceId").isJsonPrimitive()) traceId = error.get("traceId").getAsString();
        if (error.has("details") && error.get("details").isJsonObject()) details = JsonValues.toMap(error.getAsJsonObject("details"));
      }
    } catch (JsonSyntaxException ignored) { /* no JSON body */ }
    return CalmLensException.of(code, message, details, status, response.headers(), requestId, traceId, text, null);
  }
}
