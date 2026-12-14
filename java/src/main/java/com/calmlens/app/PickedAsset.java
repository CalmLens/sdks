package com.calmlens.app;

import com.google.gson.JsonObject;

/**
 * One of a project's assets, as the media picker lists it and returns it once chosen.
 *
 * @param id the asset's ID
 * @param name its file name
 * @param mimeType its type, such as {@code image/jpeg}
 * @param kind {@code image}, {@code video}, {@code audio}, {@code document} or {@code file}
 * @param size its size in bytes
 * @param width its width in pixels, or null
 * @param height its height in pixels, or null
 * @param folderId the ID of the folder it is in, or null for the project root
 * @param createdAt when it was uploaded, in milliseconds since the Unix epoch
 * @param url its CDN URL, to show it or keep it
 * @param previewUrl a small preview image's URL, or null
 * @param altText its alt text, or null
 */
public record PickedAsset(String id, String name, String mimeType, String kind, long size, Long width, Long height, String folderId,
    long createdAt, String url, String previewUrl, String altText) {
  static PickedAsset from(JsonObject o) {
    return new PickedAsset(JsonValues.requiredString(o, "id"), orEmpty(JsonValues.string(o, "name")), orEmpty(JsonValues.string(o, "mimeType")),
        or(JsonValues.string(o, "kind"), "file"), JsonValues.number(o, "size", 0), JsonValues.optionalNumber(o, "width"),
        JsonValues.optionalNumber(o, "height"), JsonValues.string(o, "folderId"), JsonValues.number(o, "createdAt", 0),
        JsonValues.requiredString(o, "url"), JsonValues.string(o, "previewUrl"), JsonValues.string(o, "altText"));
  }

  private static String orEmpty(String value) { return value == null ? "" : value; }

  private static String or(String value, String fallback) { return value == null ? fallback : value; }
}
