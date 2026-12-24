package com.calmlens.models;

/**
 * An event type. A value this SDK version doesn't know decodes as {@link #UNKNOWN}; the model's {@link
 * CalmLensObject#getRawJsonObject()} still has it.
 */
public enum EventType implements ApiEnum {
  ASSET_UPLOADED("asset.uploaded"),
  ASSET_CLASSIFIED("asset.classified"),
  ASSET_REGION_RESTRICTED("asset.region-restricted"),
  ASSET_ALLOWED("asset.allowed"),
  ASSET_LIMITED("asset.limited"),
  ASSET_AGE_RESTRICTED("asset.age-restricted"),
  ASSET_BLOCKED("asset.blocked"),
  ASSET_PURGED("asset.purged"),
  ASSET_REQUIREMENT_NOT_MET("asset.requirement-not-met"),
  ASSET_FAILED("asset.failed"),
  ASSET_PROGRESS_UPDATED("asset.progress-updated"),
  ASSET_MEDIA_READY("asset.media-ready"),
  ASSET_TAGGED("asset.tagged"),
  ASSET_DELETED("asset.deleted"),
  ASSET_CONTENT_REMOVED("asset.content-removed"),
  ASSET_TRASHED("asset.trashed"),
  ASSET_RESTORED("asset.restored"),
  ASSET_REPLACED("asset.replaced"),
  ASSET_RETRIED("asset.retried"),
  ASSET_REVIEW_REQUESTED("asset.review-requested"),
  ASSET_REPORTED("asset.reported"),
  ASSET_REVIEW_COMPLETED("asset.review-completed"),
  ASSET_HASH_MATCHED("asset.hash-matched"),
  USAGE_FREE_UPLOADS_EXHAUSTED("usage.free-uploads-exhausted"),
  USAGE_UPLOADS_PAUSED("usage.uploads-paused"),
  UPLOADER_DAILY_LIMIT_REACHED("uploader.daily-limit-reached"),
  AUTHOR_STATUS_CHANGED("author.status-changed"),
  AUTHOR_SIGNAL_DETECTED("author.signal-detected"),
  AUTHOR_PROFILE_CHANGED("author.profile-changed"),
  AUTHOR_DELETED("author.deleted"),
  POST_CREATED("post.created"),
  POST_PUBLISHED("post.published"),
  POST_DELETED("post.deleted"),
  POST_REMOVED("post.removed"),
  POST_RESTORED("post.restored"),
  POST_FEATURED("post.featured"),
  POST_UNFEATURED("post.unfeatured"),
  THREAD_CLOSED("thread.closed"),
  THREAD_REOPENED("thread.reopened"),
  DISCUSSION_IMPORT_COMPLETED("discussion.import-completed"),
  API_KEY_CREATED("api-key.created"),
  API_KEY_DELETED("api-key.deleted"),
  API_KEY_REVOKED("api-key.revoked"),
  PROJECT_INVITATION_SENT("project.invitation-sent"),
  PROJECT_MEMBER_JOINED("project.member-joined"),
  PROJECT_MEMBER_LEFT("project.member-left"),
  PROJECT_MEMBER_REMOVED("project.member-removed"),
  PROJECT_MEMBER_ROLE_CHANGED("project.member-role-changed"),
  PROJECT_TRANSFERRED("project.transferred"),
  CONNECTOR_DISABLED("connector.disabled"),
  CONNECTION_CONNECTED("connection.connected"),
  CONNECTION_DISCONNECTED("connection.disconnected"),
  CONNECTION_ACTION_TAKEN("connection.action-taken"),
  /** A value this SDK version doesn't know. It can't be sent. */
  UNKNOWN(null);

  private final String value;

  EventType(String value) { this.value = value; }

  /** @return the API value, or null for {@link #UNKNOWN} */
  @Override public String getValue() { return value; }

  /**
   * @param value an API value, such as {@code "asset.uploaded"}
   * @return the matching constant, or {@link #UNKNOWN}
   */
  public static EventType fromValue(String value) { return ApiEnum.fromValue(EventType.class, value); }
}
