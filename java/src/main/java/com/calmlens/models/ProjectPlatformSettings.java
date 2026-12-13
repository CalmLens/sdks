package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * Project origins, native app access, comment settings and theme.
 */
public final class ProjectPlatformSettings extends CalmLensObject {
  @Required private String projectId;
  @Required private List<String> origins;
  private String defaultFolderId;
  @Required private DiscussionSettings discussions;
  @Required private SiteTheme theme;
  @Required private ProjectHumanCheck humanCheck;
  @Required private Boolean nativeApps;
  private String avatarUploaderId;
  private String attachmentUploaderId;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;
  @JsonAdapter(EpochMillis.class) private Instant updatedAt;
  @Required private Integer revision;

  private ProjectPlatformSettings() {}

  /** @return the project ID */
  public String getProjectId() { return required(projectId, "projectId"); }

  /** @return origins the project's pages load from, such as {@code https://example.com}; requests from visitors are accepted only from these */
  public List<String> getOrigins() { return required(origins, "origins"); }

  /** @return the folder new uploads from the project's visitors go into, unless an uploader names its own; empty for the project's root */
  public Optional<String> getDefaultFolderId() { return Optional.ofNullable(defaultFolderId); }

  /** @return how Discussions works on the project */
  public DiscussionSettings getDiscussions() { return required(discussions, "discussions"); }

  /** @return how the project's comments and uploaders look */
  public SiteTheme getTheme() { return required(theme, "theme"); }

  /**
   * @return how the project checks visitors are people before they post a comment or start an upload
   *     through one of its uploaders: {@code off}, {@code invisible} (runs in the background and asks
   *     for a click only when needed) or {@code always}; server uploads with an API key are never
   *     checked
   */
  public ProjectHumanCheck getHumanCheck() { return required(humanCheck, "humanCheck"); }

  /** @return whether the project's native and React Native apps, which send no {@code Origin}, may upload and comment */
  public boolean getNativeApps() { return required(nativeApps, "nativeApps"); }

  /** @return the uploader authors' profile pictures go through; empty until the project has one */
  public Optional<String> getAvatarUploaderId() { return Optional.ofNullable(avatarUploaderId); }

  /** @return the uploader readers' post attachments go through; empty until {@code discussions.attachments} is turned on */
  public Optional<String> getAttachmentUploaderId() { return Optional.ofNullable(attachmentUploaderId); }

  /** @return when the project was created */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }

  /** @return when the project was last updated; empty when the API sends none */
  public Optional<Instant> getUpdatedAt() { return Optional.ofNullable(updatedAt); }

  /** @return changes with every update; send it with an update to refuse it if the project changed since */
  public int getRevision() { return required(revision, "revision"); }
}
