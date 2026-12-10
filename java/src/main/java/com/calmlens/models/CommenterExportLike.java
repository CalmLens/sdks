package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;

/**
 * A comment a commenter liked, in their export.
 */
public final class CommenterExportLike extends CalmLensObject {
  @Required private String commentId;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;

  private CommenterExportLike() {}

  /** @return the comment they liked */
  public String getCommentId() { return required(commentId, "commentId"); }

  /** @return when they liked it */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }
}
