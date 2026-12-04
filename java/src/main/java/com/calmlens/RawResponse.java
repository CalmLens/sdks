package com.calmlens;

import com.calmlens.exception.CalmLensException;
import com.calmlens.internal.Json;
import com.calmlens.models.ApiResponse;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonParseException;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * The response of {@link CalmLensServerClient#request}: its status, headers, request ID and body.
 * The body is kept as it came: read it as JSON with {@link #getBody()} or {@link #getBodyAs(Class)},
 * or as it is with {@link #getBodyText()} and {@link #getBodyBytes()}.
 */
public final class RawResponse {
  private final ApiResponse response;
  private final byte[] body;

  RawResponse(ApiResponse response, byte[] body) {
    this.response = response;
    this.body = body;
  }

  /** @return the HTTP status */
  public int getStatus() { return response.getStatus(); }

  /** @return the response headers, with case-insensitive names */
  public Map<String, List<String>> getHeaders() { return response.getHeaders(); }

  /** @return the {@code X-Request-Id} CalmLens gave the request */
  public Optional<String> getRequestId() { return response.getRequestId(); }

  /** @return the body's bytes, as they came */
  public byte[] getBodyBytes() { return body.clone(); }

  /** @return the body as UTF-8 text, such as the health check's {@code OK} */
  public String getBodyText() { return new String(body, StandardCharsets.UTF_8); }

  /**
   * Reads the body as JSON.
   *
   * @return the JSON body; {@code JsonNull} when it was empty
   * @throws com.calmlens.exception.InvalidResponseException {@code sdk/invalid-response} when the body isn't JSON
   */
  public JsonElement getBody() {
    if (body.length == 0) return JsonNull.INSTANCE;
    try {
      return Json.GSON.fromJson(getBodyText(), JsonElement.class);
    } catch (JsonParseException failure) {
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_RESPONSE, "Invalid JSON response (HTTP " + getStatus() + ")", null,
          getStatus(), getHeaders(), null, getBodyText(), failure);
    }
  }

  /**
   * Reads the body as a model or other type, such as {@code Asset.class}.
   *
   * @param <T> the type
   * @param type the class
   * @return the body as that type
   * @throws com.calmlens.exception.InvalidResponseException {@code sdk/invalid-response} when the body isn't JSON
   */
  public <T> T getBodyAs(Class<T> type) {
    T value = Json.GSON.fromJson(getBody(), type);
    if (value instanceof com.calmlens.models.CalmLensObject model) Json.setLastResponse(model, response);
    return value;
  }

  @Override public String toString() { return "RawResponse[status=" + getStatus() + ", requestId=" + getRequestId().orElse(null) + "]"; }
}
