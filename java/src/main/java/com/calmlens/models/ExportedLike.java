package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;

/**
 * A post a reader liked, in their author export.
 */
public final class ExportedLike extends CalmLensObject {
  @Required private String postId;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;

  private ExportedLike() {}

  /** @return the post they liked */
  public String getPostId() { return required(postId, "postId"); }

  /** @return when they liked it */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }
}
