package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * A project's discussion thread: one per page that shows posts, found by its {@code key}.
 */
public final class DiscussionThread extends CalmLensObject {
  @Required private String id;
  @Required private String projectId;
  @Required private String namespace;
  @Required private String key;
  private String url;
  private String title;
  @Required private DiscussionThreadStatus status;
  @Required private DiscussionThreadVisibility visibility;
  @Required private List<String> members;
  private DiscussionPremoderation premoderation;
  @Required private Integer postCount;
  @Required private RatingSummary ratingSummary;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;
  @JsonAdapter(EpochMillis.class) private Instant lastPostAt;
  @Required private Integer revision;

  private DiscussionThread() {}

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

  /** @return whether the thread takes new posts */
  public DiscussionThreadStatus getStatus() { return required(status, "status"); }

  /** @return who can read the thread and post in it */
  public DiscussionThreadVisibility getVisibility() { return required(visibility, "visibility"); }

  /** @return the author IDs of a private thread's members; empty for a public thread */
  public List<String> getMembers() { return required(members, "members"); }

  /** @return the thread's own pre-moderation; empty when it follows the project's */
  public Optional<DiscussionPremoderation> getPremoderation() { return Optional.ofNullable(premoderation); }

  /** @return the posts readers can see */
  public int getPostCount() { return required(postCount, "postCount"); }

  /** @return aggregate rating summary for visible top-level rated posts */
  public RatingSummary getRatingSummary() { return required(ratingSummary, "ratingSummary"); }

  /** @return when the thread was created */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }

  /** @return when the latest post readers can see was created; empty without one */
  public Optional<Instant> getLastPostAt() { return Optional.ofNullable(lastPostAt); }

  /** @return changes with every update */
  public int getRevision() { return required(revision, "revision"); }
}
