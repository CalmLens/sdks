package com.calmlens.app;

import com.google.gson.JsonObject;

/**
 * An upload made through an uploader, as the app sees it: its upload and processing state, and
 * its moderation decision when the uploader reveals decisions to uploaders.
 *
 * @param id the asset ID
 * @param name the asset's name
 * @param uploaderId the uploader it came through, or null
 * @param createdAt when it was created, in milliseconds since the Unix epoch
 * @param uploadStatus {@code uploading} while parts are arriving, then {@code completed}
 * @param partsReceived parts the API has while an upload in parts is arriving; null once it is
 *     completed, and for an upload sent in one request
 * @param classificationStatus {@code queued}, {@code processing}, then {@code completed} or {@code failed}
 * @param failureReason why processing failed, or null
 * @param decision the moderation decision ({@code allowed}, {@code limited}, {@code age-restricted},
 *     {@code blocked} or {@code purged}) when the uploader reveals it and it is made, else null
 * @param decisionRevealed whether the uploader reveals decisions, so {@code decision} is meaningful
 */
public record UploadedAsset(String id, String name, String uploaderId, long createdAt, String uploadStatus,
    Long partsReceived, String classificationStatus, String failureReason, String decision, boolean decisionRevealed) {

  /** @return whether processing finished, either way */
  public boolean isSettled() { return "completed".equals(classificationStatus) || "failed".equals(classificationStatus); }

  static UploadedAsset from(JsonObject o) {
    JsonObject upload = JsonValues.object(o, "upload");
    JsonObject classification = JsonValues.object(o, "classification");
    if (upload == null || classification == null) throw AppConnection.invalidResponse("The API returned no uploaded asset");
    JsonObject moderation = JsonValues.object(classification, "moderation");
    return new UploadedAsset(JsonValues.requiredString(o, "id"), JsonValues.requiredString(o, "name"),
        JsonValues.string(o, "uploaderId"), JsonValues.number(o, "createdAt", 0),
        JsonValues.requiredString(upload, "status"), JsonValues.optionalNumber(upload, "partsReceived"),
        JsonValues.requiredString(classification, "status"), JsonValues.string(classification, "failureReason"),
        moderation == null ? null : JsonValues.string(moderation, "decision"), moderation != null);
  }
}
