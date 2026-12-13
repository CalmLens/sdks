package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * A comment on a project's thread, in any status.
 */
public final class Comment extends CalmLensObject {
  @Required private String id;
  @Required private String projectId;
  @Required private String threadId;
  private String parentId;
  @Required private Integer depth;
  @Required private CommentAuthor author;
  @Required private String body;
  @Required private CommentStatus status;
  private CommentRemovedBy removedBy;
  private String assetId;
  @Required private List<CommentAttachment> attachments;
  @Required private Boolean featured;
  @Required private Integer likes;
  @Required private Integer replyCount;
  @Required private CommentSource source;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;
  @JsonAdapter(EpochMillis.class) private Instant editedAt;

  private Comment() {}

  /** @return comment ID */
  public String getId() { return required(id, "id"); }

  /** @return the project the comment is on */
  public String getProjectId() { return required(projectId, "projectId"); }

  /** @return the thread the comment is in */
  public String getThreadId() { return required(threadId, "threadId"); }

  /** @return the comment it replies to; empty for a top-level comment */
  public Optional<String> getParentId() { return Optional.ofNullable(parentId); }

  /** @return how deep the reply is: 0 for a top-level comment */
  public int getDepth() { return required(depth, "depth"); }

  /** @return who wrote it */
  public CommentAuthor getAuthor() { return required(author, "author"); }

  /** @return the text; empty once deleted */
  public String getBody() { return required(body, "body"); }

  /** @return the comment's status */
  public CommentStatus getStatus() { return required(status, "status"); }

  /** @return who took a removed comment down; empty unless removed */
  public Optional<CommentRemovedBy> getRemovedBy() { return Optional.ofNullable(removedBy); }

  /** @return the comment's upload, which moderation decided; empty without one */
  public Optional<String> getAssetId() { return Optional.ofNullable(assetId); }

  /** @return its pictures and videos, moderated with its text as one bundle */
  public List<CommentAttachment> getAttachments() { return required(attachments, "attachments"); }

  /** @return whether a moderator featured it */
  public boolean getFeatured() { return required(featured, "featured"); }

  /** @return how many readers liked it */
  public int getLikes() { return required(likes, "likes"); }

  /** @return its direct replies that readers can see */
  public int getReplyCount() { return required(replyCount, "replyCount"); }

  /** @return whether it was posted or imported */
  public CommentSource getSource() { return required(source, "source"); }

  /** @return when it was posted */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }

  /** @return when its author last edited it; empty when never */
  public Optional<Instant> getEditedAt() { return Optional.ofNullable(editedAt); }
}
