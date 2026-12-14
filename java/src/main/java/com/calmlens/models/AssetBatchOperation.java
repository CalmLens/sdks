package com.calmlens.models;

/**
 * What {@code assets.batch} does to every asset: {@link #DELETE} moves it with its child assets
 * into the project's trash, or deletes it for good when the project keeps no trash (an asset
 * already in the trash is not found); {@link #DELETE_PERMANENTLY} deletes it for good at once,
 * from the trash or not; {@link #RESTORE} brings a trashed asset back; {@link #REMOVE_CONTENT}
 * removes its stored content and keeps the record; {@link #ADD_TAGS} and {@link #REMOVE_TAGS}
 * change its tags; {@link #MOVE} moves it to a folder; {@link #UPDATE_METADATA} sets or removes
 * metadata items; {@link #AUTO_TAG} has an asset that isn't described yet ask for automatic
 * tagging, which describes it once it is decided. A
 * value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum AssetBatchOperation implements ApiEnum {
  DELETE("delete"),
  DELETE_PERMANENTLY("delete-permanently"),
  RESTORE("restore"),
  REMOVE_CONTENT("remove-content"),
  ADD_TAGS("add-tags"),
  REMOVE_TAGS("remove-tags"),
  MOVE("move"),
  UPDATE_METADATA("update-metadata"),
  AUTO_TAG("auto-tag"),
  SET_VISIBILITY("set-visibility"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  AssetBatchOperation(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "delete"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static AssetBatchOperation fromValue(String value) { return ApiEnum.fromValue(AssetBatchOperation.class, value); }
}
