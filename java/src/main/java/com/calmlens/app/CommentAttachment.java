package com.calmlens.app;

import com.google.gson.JsonObject;

/**
 * A picture or video attached to a comment.
 *
 * @param assetId the attachment's upload ID
 * @param type {@code image} or {@code video}
 * @param url its CDN URL: the picture, or the video as browser-safe MP4
 * @param previewUrl its preview's CDN URL: a smaller picture, or the video's poster frame
 */
public record CommentAttachment(String assetId, String type, String url, String previewUrl) {
  static CommentAttachment from(JsonObject o) {
    return new CommentAttachment(
        JsonValues.requiredString(o, "assetId"),
        JsonValues.requiredString(o, "type"),
        JsonValues.requiredString(o, "url"),
        JsonValues.requiredString(o, "previewUrl"));
  }
}
