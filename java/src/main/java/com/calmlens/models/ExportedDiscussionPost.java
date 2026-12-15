package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * One of a reader's posts, in their author export.
 */
public final class ExportedDiscussionPost extends CalmLensObject {
  @Required private String id;
  @Required private String threadKey;
  @Required private String threadNamespace;
  private String threadUrl;
  private String parentId;
  @Required private String body;
  @Required private List<DiscussionPostAttachment> attachments;
  @Required private DiscussionPostStatus status;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;
  @JsonAdapter(EpochMillis.class) private Instant editedAt;
  @Required private Integer revision;

  private ExportedDiscussionPost() {}

  /** @return post ID */
  public String getId() { return required(id, "id"); }

  /** @return the key of the post's thread */
  public String getThreadKey() { return required(threadKey, "threadKey"); }

  /** @return the thread namespace */
  public String getThreadNamespace() { return required(threadNamespace, "threadNamespace"); }

  /** @return the thread's page URL; empty when none is known */
  public Optional<String> getThreadUrl() { return Optional.ofNullable(threadUrl); }

  /** @return the post it replies to; empty for a top-level post */
  public Optional<String> getParentId() { return Optional.ofNullable(parentId); }

  /** @return the text */
  public String getBody() { return required(body, "body"); }

  /** @return its pictures and videos */
  public List<DiscussionPostAttachment> getAttachments() { return required(attachments, "attachments"); }

  /** @return the post's status */
  public DiscussionPostStatus getStatus() { return required(status, "status"); }

  /** @return when it was posted */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }

  /** @return when it was last edited; empty when never */
  public Optional<Instant> getEditedAt() { return Optional.ofNullable(editedAt); }

  /** @return changes with every update */
  public int getRevision() { return required(revision, "revision"); }
}
