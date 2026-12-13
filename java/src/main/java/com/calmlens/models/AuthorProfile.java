package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.Optional;

/**
 * The profile hosted Comments keeps for a reader: their display name, picture and reply-email setting.
 */
public final class AuthorProfile extends CalmLensObject {
  @Required private String projectId;
  private String externalId;
  @Required private String name;
  private AuthorAvatar avatar;
  private String email;
  @Required private Boolean replyEmails;
  @Required private Integer publishedComments;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;

  private AuthorProfile() {}

  /** @return the project they comment on */
  public String getProjectId() { return required(projectId, "projectId"); }

  /** @return your user's ID, for a reader signed in with a commenter token; empty otherwise */
  public Optional<String> getExternalId() { return Optional.ofNullable(externalId); }

  /** @return the name readers see */
  public String getName() { return required(name, "name"); }

  /** @return their profile picture; empty when they have none */
  public Optional<AuthorAvatar> getAvatar() { return Optional.ofNullable(avatar); }

  /** @return their email address; empty without one */
  public Optional<String> getEmail() { return Optional.ofNullable(email); }

  /** @return whether they are told about replies by email */
  public boolean getReplyEmails() { return required(replyEmails, "replyEmails"); }

  /** @return their comments that readers can see */
  public int getPublishedComments() { return required(publishedComments, "publishedComments"); }

  /** @return when they first commented or signed in */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }
}
