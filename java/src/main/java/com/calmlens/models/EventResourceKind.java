package com.calmlens.models;

/**
 * The kind of resource an event is about. A value this SDK version doesn't know decodes as {@link
 * #UNKNOWN}; the resource's {@link CalmLensObject#getRawJsonObject()} still has it.
 */
public enum EventResourceKind implements ApiEnum {
  ASSET("asset"),
  MEMBER("member"),
  API_KEY("api-key"),
  AUTHOR("author"),
  POST("post"),
  THREAD("thread"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  EventResourceKind(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "asset"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static EventResourceKind fromValue(String value) { return ApiEnum.fromValue(EventResourceKind.class, value); }
}
