package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * An uploader: the rules for uploads from browsers and apps.
 */
public final class Uploader extends CalmLensObject {
  @Required private String id;
  @Required private String projectId;
  private String createdByUserId;
  @Required private String key;
  @Required private Integer revision;
  @Required private String name;
  @Required private UploaderAccess access;
  @Required private Boolean enabled;
  private List<String> allowedContentTypes;
  private Long maxSizeInBytes;
  private Map<String, UploaderTypeSettings> byType;
  private String folderId;
  private String policyId;
  @Required private Visibility visibility;
  private ProcessingOptions processingOptions;
  @Required private Boolean revealDecision;
  @Required private Boolean allowOverwrite;
  private Integer dailyUploadLimit;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;
  @JsonAdapter(EpochMillis.class) private Instant updatedAt;

  private Uploader() {}

  /** @return uploader ID */
  public String getId() { return required(id, "id"); }

  /** @return project it belongs to */
  public String getProjectId() { return required(projectId, "projectId"); }

  /** @return who created it; empty when the API sends none */
  public Optional<String> getCreatedByUserId() { return Optional.ofNullable(createdByUserId); }

  /** @return stable identifier, unique in the project */
  public String getKey() { return required(key, "key"); }

  /** @return changes with every saved change; send it to {@code uploaders.ensure} to refuse a change made since */
  public int getRevision() { return required(revision, "revision"); }

  /** @return display name */
  public String getName() { return required(name, "name"); }

  /** @return {@code token} or {@code anyone} */
  public UploaderAccess getAccess() { return required(access, "access"); }

  /** @return whether it accepts uploads */
  public boolean getEnabled() { return required(enabled, "enabled"); }

  /** @return file types it accepts: asset types, MIME types or extensions, such as {@code image}, {@code video/mp4} or {@code .pdf}; empty for any supported type */
  public Optional<List<String>> getAllowedContentTypes() { return Optional.ofNullable(allowedContentTypes); }

  /** @return largest upload it accepts for the standard limits; empty when the API sends none */
  public Optional<Long> getMaxSizeInBytes() { return Optional.ofNullable(maxSizeInBytes); }

  /** @return settings used instead of the uploader's own for uploads of a type, by file type: an asset type, MIME type or extension, such as {@code video} or {@code .pdf}; the closest type to a file applies; empty when the API sends none */
  public Optional<Map<String, UploaderTypeSettings>> getByType() { return Optional.ofNullable(byType); }

  /** @return folder uploads go into; empty uses the project's default folder, or the project's root without one */
  public Optional<String> getFolderId() { return Optional.ofNullable(folderId); }

  /** @return moderation policy for its uploads for the project's policy; empty when the API sends none */
  public Optional<String> getPolicyId() { return Optional.ofNullable(policyId); }

  /** @return visibility of uploaded assets */
  public Visibility getVisibility() { return required(visibility, "visibility"); }

  /** @return processing options for every upload through it; empty when the API sends none */
  public Optional<ProcessingOptions> getProcessingOptions() { return Optional.ofNullable(processingOptions); }

  /** @return whether browser uploads see the moderation decision for their own upload */
  public boolean getRevealDecision() { return required(revealDecision, "revealDecision"); }

  /** @return whether uploads through the uploader may set {@code overwrite}, uploading a new version of the asset that holds their {@code externalId} */
  public boolean getAllowOverwrite() { return required(allowOverwrite, "allowOverwrite"); }

  /** @return most uploads it accepts from each client per UTC day; empty when the API sends none */
  public Optional<Integer> getDailyUploadLimit() { return Optional.ofNullable(dailyUploadLimit); }

  /** @return creation time */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }

  /** @return last change; empty when the API sends none */
  public Optional<Instant> getUpdatedAt() { return Optional.ofNullable(updatedAt); }
}
