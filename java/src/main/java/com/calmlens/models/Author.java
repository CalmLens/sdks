package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.Optional;

/**
 * The project's record of an {@code authorId} its uploads name: when CalmLens first and last saw
 * them, their strikes and their status. A reader of hosted Comments is an author too, with a
 * {@link #getProfile() profile}.
 */
public final class Author extends CalmLensObject {
  @Required private String authorId;
  @Required private AuthorStatus status;
  @JsonAdapter(EpochMillis.class) private Instant statusUntil;
  private String statusReason;
  private EventActor statusActor;
  @JsonAdapter(EpochMillis.class) private Instant statusChangedAt;
  @Required private Integer strikes;
  @JsonAdapter(EpochMillis.class) private Instant lastStrikeAt;
  @Required @JsonAdapter(EpochMillis.class) private Instant firstSeenAt;
  @Required @JsonAdapter(EpochMillis.class) private Instant lastSeenAt;
  @Required private Integer revision;
  private AuthorSiteActivity site;
  private AuthorProfile profile;

  private Author() {}

  /** @return the {@code authorId} the uploads name */
  public String getAuthorId() { return required(authorId, "authorId"); }

  /** @return the status; a status whose {@code statusUntil} has passed reads as {@code active} */
  public AuthorStatus getStatus() { return required(status, "status"); }

  /** @return when the status ends; empty when it doesn't */
  public Optional<Instant> getStatusUntil() { return Optional.ofNullable(statusUntil); }

  /** @return why the status was set; empty when no reason was given */
  public Optional<String> getStatusReason() { return Optional.ofNullable(statusReason); }

  /** @return who set the status; empty while the author has never had one set */
  public Optional<EventActor> getStatusActor() { return Optional.ofNullable(statusActor); }

  /** @return when the status last changed; empty while it never has */
  public Optional<Instant> getStatusChangedAt() { return Optional.ofNullable(statusChangedAt); }

  /** @return the author's uploads whose current decision blocks or purges them */
  public int getStrikes() { return required(strikes, "strikes"); }

  /** @return when the latest strike was made; empty without strikes */
  public Optional<Instant> getLastStrikeAt() { return Optional.ofNullable(lastStrikeAt); }

  /** @return when an upload first named the author */
  public Instant getFirstSeenAt() { return required(firstSeenAt, "firstSeenAt"); }

  /** @return when an upload last named the author */
  public Instant getLastSeenAt() { return required(lastSeenAt, "lastSeenAt"); }

  /** @return the record's revision: send it with an update to refuse it if the author changed since */
  public int getRevision() { return required(revision, "revision"); }

  /**
   * @return the author's uploads on one site, present when the list is filtered by site; the status
   *     and strikes above stay project-wide; empty otherwise
   */
  public Optional<AuthorSiteActivity> getSite() { return Optional.ofNullable(site); }

  /**
   * @return the reader's profile on hosted Comments: their display name, picture and reply-email
   *     setting; empty for an author only uploads name
   */
  public Optional<AuthorProfile> getProfile() { return Optional.ofNullable(profile); }
}
