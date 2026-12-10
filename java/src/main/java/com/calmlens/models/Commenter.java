package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.Optional;

/**
 * A person who comments on a site. Their strikes and status are on their author record, whose {@code authorId} is the commenter's ID.
 */
public final class Commenter extends CalmLensObject {
  @Required private String id;
  @Required private String siteId;
  private String externalId;
  @Required private String name;
  private CommenterAvatar avatar;
  private String email;
  @Required private Boolean replyEmails;
  @Required private Integer publishedComments;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;
  @Required @JsonAdapter(EpochMillis.class) private Instant lastSeenAt;

  private Commenter() {}

  /** @return commenter ID */
  public String getId() { return required(id, "id"); }

  /** @return the site they comment on */
  public String getSiteId() { return required(siteId, "siteId"); }

  /** @return your user's ID, for a commenter signed in with a commenter token; empty otherwise */
  public Optional<String> getExternalId() { return Optional.ofNullable(externalId); }

  /** @return the name readers see */
  public String getName() { return required(name, "name"); }

  /** @return their profile picture; empty when they have none */
  public Optional<CommenterAvatar> getAvatar() { return Optional.ofNullable(avatar); }

  /** @return their email address; empty without one */
  public Optional<String> getEmail() { return Optional.ofNullable(email); }

  /** @return whether they are told about replies by email */
  public boolean getReplyEmails() { return required(replyEmails, "replyEmails"); }

  /** @return their comments that readers can see */
  public int getPublishedComments() { return required(publishedComments, "publishedComments"); }

  /** @return when they first commented or signed in */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }

  /** @return when they were last seen */
  public Instant getLastSeenAt() { return required(lastSeenAt, "lastSeenAt"); }
}
