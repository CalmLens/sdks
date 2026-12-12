package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * A website or app the project serves to its visitors, with the origins its pages load from, its CalmLens Comments settings and its theme.
 */
public final class Site extends CalmLensObject {
  @Required private String id;
  @Required private String projectId;
  @Required private String name;
  @Required private List<String> origins;
  private String defaultFolderId;
  @Required private CommentSettings comments;
  @Required private SiteTheme theme;
  @Required private SiteHumanCheck humanCheck;
  @Required private Boolean nativeApps;
  private String avatarUploaderId;
  private String attachmentUploaderId;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;
  @JsonAdapter(EpochMillis.class) private Instant updatedAt;
  @Required private Integer revision;

  private Site() {}

  /** @return site ID */
  public String getId() { return required(id, "id"); }

  /** @return the project that owns the site */
  public String getProjectId() { return required(projectId, "projectId"); }

  /** @return display name */
  public String getName() { return required(name, "name"); }

  /** @return origins the site's pages load from, such as {@code https://example.com}; requests from visitors are accepted only from these */
  public List<String> getOrigins() { return required(origins, "origins"); }

  /** @return the folder new uploads from the site's visitors go into, unless an uploader names its own; empty for the project's root */
  public Optional<String> getDefaultFolderId() { return Optional.ofNullable(defaultFolderId); }

  /** @return how CalmLens Comments works on the site */
  public CommentSettings getComments() { return required(comments, "comments"); }

  /** @return how the site's comments and uploaders look */
  public SiteTheme getTheme() { return required(theme, "theme"); }

  /**
   * @return how the site checks visitors are people before they post a comment or start an upload
   *     through one of its uploaders: {@code off}, {@code invisible} (runs in the background and asks
   *     for a click only when needed) or {@code always}; server uploads with an API key are never
   *     checked
   */
  public SiteHumanCheck getHumanCheck() { return required(humanCheck, "humanCheck"); }

  /** @return whether the site's native and React Native apps, which send no {@code Origin}, may upload and comment */
  public boolean getNativeApps() { return required(nativeApps, "nativeApps"); }

  /** @return the uploader commenters' profile pictures go through; empty until the site has one */
  public Optional<String> getAvatarUploaderId() { return Optional.ofNullable(avatarUploaderId); }

  /** @return the uploader readers' comment attachments go through; empty until {@code comments.attachments} is turned on */
  public Optional<String> getAttachmentUploaderId() { return Optional.ofNullable(attachmentUploaderId); }

  /** @return when the site was created */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }

  /** @return when the site was last updated; empty when the API sends none */
  public Optional<Instant> getUpdatedAt() { return Optional.ofNullable(updatedAt); }

  /** @return changes with every update; send it with an update to refuse it if the site changed since */
  public int getRevision() { return required(revision, "revision"); }
}
