package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.jspecify.annotations.Nullable;

/**
 * An asset. {@code id}, {@code processing} and {@code moderation} are always set.
 */
public final class Asset extends CalmLensObject {
  /** @return the moderation decision in force, empty while undecided */
  public Optional<AssetModerationDecision> getDecision() { return getClassification().getModeration().getDecision(); }

  /** @return whether classification is queued or running */
  public boolean isProcessing() {
    AssetClassificationStatus status = getClassification().getStatus();
    return status == AssetClassificationStatus.QUEUED || status == AssetClassificationStatus.PROCESSING;
  }

  @Required private String id;
  @Required private String name;
  @Required private String projectId;
  @Required private AssetType type;
  private String folderId;
  @Required private Map<String, @Nullable Object> metadata;
  private String parentId;
  @Required private List<Integer> parentPages;
  private String uploaderId;
  private String policyId;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;
  @JsonAdapter(EpochMillis.class) private Instant updatedAt;
  private String externalId;
  private String versionExternalId;
  private String previousAssetId;
  private String replacedByAssetId;
  @JsonAdapter(EpochMillis.class) private Instant trashedAt;
  private String externalUrl;
  private String authorId;
  private ModerationContext context;
  @Required private List<String> tags;
  @Required private List<String> autoTags;
  private String altText;
  private AutoTaggingStatus autoTaggingStatus;
  @Required private Visibility visibility;
  private AssetBundle bundle;
  @Required private AssetUpload upload;
  @Required private AssetClassification classification;
  @Required private AssetContent content;
  private UploadAuthor author;
  @Required private Long sequence;

  private Asset() {}

  /** @return asset ID */
  public String getId() { return required(id, "id"); }

  /** @return asset name */
  public String getName() { return required(name, "name"); }

  /** @return owning project */
  public String getProjectId() { return required(projectId, "projectId"); }

  /** @return asset type, such as {@code image} or {@code plaintext-document} */
  public AssetType getType() { return required(type, "type"); }

  /** @return containing folder; empty when the API sends none */
  public Optional<String> getFolderId() { return Optional.ofNullable(folderId); }

  /** @return metadata map keyed by metadata field ID */
  public Map<String, @Nullable Object> getMetadata() { return required(metadata, "metadata"); }

  /** @return parent asset for derived assets such as images extracted from documents; empty when the API sends none */
  public Optional<String> getParentId() { return Optional.ofNullable(parentId); }

  /** @return the pages of the parent document a child shows, numbered from 1; empty when its page isn't known or it has no parent document */
  public List<Integer> getParentPages() { return required(parentPages, "parentPages"); }

  /** @return uploader the asset was uploaded through, if any; empty when the API sends none */
  public Optional<String> getUploaderId() { return Optional.ofNullable(uploaderId); }

  /** @return moderation policy chosen for this upload or in its token; empty when the uploader's or the project's applies */
  public Optional<String> getPolicyId() { return Optional.ofNullable(policyId); }

  /** @return creation time */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }

  /** @return last update time; empty when the API sends none */
  public Optional<Instant> getUpdatedAt() { return Optional.ofNullable(updatedAt); }

  /** @return your identifier for the asset; empty when the API sends none */
  public Optional<String> getExternalId() { return Optional.ofNullable(externalId); }

  /**
   * @return the external ID this asset was uploaded to replace with {@code overwrite}, kept by
   *     every version of it: while the upload waits for approval, and on an earlier version once a
   *     newer one replaced it; empty when it was never part of a version chain
   */
  public Optional<String> getVersionExternalId() { return Optional.ofNullable(versionExternalId); }

  /** @return the earlier version this asset replaced, which no longer holds the external ID; empty when it replaced none */
  public Optional<String> getPreviousAssetId() { return Optional.ofNullable(previousAssetId); }

  /** @return the newer version that replaced this asset and took its external ID; empty while this is the current version */
  public Optional<String> getReplacedByAssetId() { return Optional.ofNullable(replacedByAssetId); }

  /**
   * @return when the asset was moved to the project's trash, where it is no longer delivered or
   *     listed but can be restored with {@code assets().restore}; empty when it isn't in the trash
   */
  public Optional<Instant> getTrashedAt() { return Optional.ofNullable(trashedAt); }

  /** @return your URL for the asset; empty when the API sends none */
  public Optional<String> getExternalUrl() { return Optional.ofNullable(externalUrl); }

  /** @return your identifier for who wrote the content; empty when the API sends none */
  public Optional<String> getAuthorId() { return Optional.ofNullable(authorId); }

  /** @return the earlier posts CalmLens used, oldest first; null when none were sent or once the content is removed; empty when the API sends none */
  public Optional<ModerationContext> getContext() { return Optional.ofNullable(context); }

  /** @return tags */
  public List<String> getTags() { return required(tags, "tags"); }

  /** @return tags automatic tagging gave the asset, kept apart from your own {@link #getTags()}; empty until it runs */
  public List<String> getAutoTags() { return required(autoTags, "autoTags"); }

  /** @return a short description of the asset for people who can't see or hear it, written by automatic tagging or set by you; empty when there is none */
  public Optional<String> getAltText() { return Optional.ofNullable(altText); }

  /**
   * @return where automatic tagging stands: {@code pending} until the asset is decided, then
   *     {@code done}, {@code skipped} or {@code failed}; empty when automatic tagging is off for the asset
   */
  public Optional<AutoTaggingStatus> getAutoTaggingStatus() { return Optional.ofNullable(autoTaggingStatus); }

  /** @return CDN visibility */
  public Visibility getVisibility() { return required(visibility, "visibility"); }

  /**
   * @return a bundle's state: whether it still takes sub-assets, and until when; empty for every asset
   *     that isn't a bundle
   */
  public Optional<AssetBundle> getBundle() { return Optional.ofNullable(bundle); }

  /** @return receipt of source content */
  public AssetUpload getUpload() { return required(upload, "upload"); }

  /** @return progress and capability results */
  public AssetClassification getClassification() { return required(classification, "classification"); }

  /** @return whether CalmLens holds the content, and its details */
  public AssetContent getContent() { return required(content, "content"); }

  /**
   * @return the author's status when the upload arrived, only on the asset an upload returns when
   *     it named an {@code authorId}; empty otherwise. Refuse new content from {@code suspended} or
   *     {@code banned} authors in your app.
   */
  public Optional<UploadAuthor> getAuthor() { return Optional.ofNullable(author); }

  /**
   * @return the {@code resource.sequence} of the asset's latest event when it was read, or 0
   *     before its first. An event with a higher {@code resource.sequence} happened after this
   *     state; one with an equal or lower one is reflected in it.
   */
  public long getSequence() { return required(sequence, "sequence"); }
}
