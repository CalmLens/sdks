package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.Optional;

/**
 * A project's comment thread: one per page that shows comments, found by its {@code key}.
 */
public final class CommentThread extends CalmLensObject {
  @Required private String id;
  @Required private String projectId;
  @Required private String namespace;
  @Required private String key;
  private String url;
  private String title;
  @Required private CommentThreadStatus status;
  private CommentPremoderation premoderation;
  @Required private Integer commentCount;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;
  @JsonAdapter(EpochMillis.class) private Instant lastCommentAt;
  @Required private Integer revision;

  private CommentThread() {}

  /** @return thread ID */
  public String getId() { return required(id, "id"); }

  /** @return the project that owns the thread */
  public String getProjectId() { return required(projectId, "projectId"); }

  /** @return the thread namespace */
  public String getNamespace() { return required(namespace, "namespace"); }

  /** @return the page's key, unique within a namespace */
  public String getKey() { return required(key, "key"); }

  /** @return the page's URL; empty when none is known */
  public Optional<String> getUrl() { return Optional.ofNullable(url); }

  /** @return the page's title; empty when none is known */
  public Optional<String> getTitle() { return Optional.ofNullable(title); }

  /** @return whether the thread takes new comments */
  public CommentThreadStatus getStatus() { return required(status, "status"); }

  /** @return the thread's own pre-moderation; empty when it follows the project's */
  public Optional<CommentPremoderation> getPremoderation() { return Optional.ofNullable(premoderation); }

  /** @return the comments readers can see */
  public int getCommentCount() { return required(commentCount, "commentCount"); }

  /** @return when the thread was created */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }

  /** @return when the latest comment readers can see was posted; empty without one */
  public Optional<Instant> getLastCommentAt() { return Optional.ofNullable(lastCommentAt); }

  /** @return changes with every update */
  public int getRevision() { return required(revision, "revision"); }
}
