package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Optional;

/**
 * A project's settings and their revision.
 */
public final class ProjectSettingsResource extends CalmLensObject {
  @Required private String projectId;
  @Required private Integer revision;
  @Required private ProjectSettings settings;
  private String avatarUploaderId;
  private String attachmentUploaderId;

  private ProjectSettingsResource() {}

  /** @return the project */
  public String getProjectId() { return required(projectId, "projectId"); }

  /** @return changes with every real change; metadata fields share it */
  public int getRevision() { return required(revision, "revision"); }

  /** @return the settings */
  public ProjectSettings getSettings() { return required(settings, "settings"); }

  /** @return uploader ID used for author avatars; empty when none is configured */
  public Optional<String> getAvatarUploaderId() { return Optional.ofNullable(avatarUploaderId); }

  /** @return uploader ID used for discussion attachments; empty when none is configured */
  public Optional<String> getAttachmentUploaderId() { return Optional.ofNullable(attachmentUploaderId); }
}
