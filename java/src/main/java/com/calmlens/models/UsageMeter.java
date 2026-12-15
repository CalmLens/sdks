package com.calmlens.models;

/**
 * Usage meter reported in {@link ProjectUsage}. A value this SDK version doesn't know decodes as
 * {@link #UNKNOWN}; the model's {@link CalmLensObject#getRawJsonObject()} still has it.
 */
public enum UsageMeter implements ApiEnum {
  /** Website page ingestion. */
  WEBSITE_INGESTION("website_ingestion"),
  /** Link check. */
  LINK_CHECK("link_check"),
  /** Text classification tokens. */
  TEXT_CLASSIFICATION_TOKENS("text_classification_tokens"),
  /** Image classification. */
  IMAGE_CLASSIFICATION("image_classification"),
  /** Asset search queries. */
  ASSET_SEARCH("asset_search"),
  /** Asset media search indexing. */
  ASSET_MEDIA_SEARCH_INDEXING("asset_media_search_indexing"),
  /** Asset reads. */
  ASSET_READ("asset_read"),
  /** Asset storage megabyte-hours. */
  ASSET_STORAGE_MB_HOURS("asset_storage_mb_hours"),
  /** Image transformations. */
  IMAGE_TRANSFORMED("image_transformed"),
  /** OCR classification. */
  OCR_CLASSIFICATION("ocr_classification"),
  /** Person detection. */
  PERSON_DETECTION("person_detection"),
  /** Face detection. */
  FACE_DETECTION("face_detection"),
  /** Stream encoding minutes. */
  STREAM_ENCODING_MINUTES("stream_encoding_minutes"),
  /** Comment thread loads. */
  COMMENT_THREAD_LOAD("comment_thread_load"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  UsageMeter(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "image_classification"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static UsageMeter fromValue(String value) { return ApiEnum.fromValue(UsageMeter.class, value); }
}
