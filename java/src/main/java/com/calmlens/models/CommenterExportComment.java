package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.Optional;

/**
 * One of a commenter's comments, in their export.
 */
public final class CommenterExportComment extends CalmLensObject {
  @Required private String id;
  @Required private String threadKey;
  private String threadUrl;
  private String parentId;
  @Required private String body;
  @Required private CommentStatus status;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;
  @JsonAdapter(EpochMillis.class) private Instant editedAt;

  private CommenterExportComment() {}

  /** @return comment ID */
  public String getId() { return required(id, "id"); }

  /** @return the key of the comment's thread */
  public String getThreadKey() { return required(threadKey, "threadKey"); }

  /** @return the thread's page URL; empty when none is known */
  public Optional<String> getThreadUrl() { return Optional.ofNullable(threadUrl); }

  /** @return the comment it replies to; empty for a top-level comment */
  public Optional<String> getParentId() { return Optional.ofNullable(parentId); }

  /** @return the text */
  public String getBody() { return required(body, "body"); }

  /** @return the comment's status */
  public CommentStatus getStatus() { return required(status, "status"); }

  /** @return when it was posted */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }

  /** @return when it was last edited; empty when never */
  public Optional<Instant> getEditedAt() { return Optional.ofNullable(editedAt); }
}
