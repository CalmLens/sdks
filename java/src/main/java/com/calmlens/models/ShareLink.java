package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * A page that shows a folder, or chosen assets, to anyone who has its {@link #getUrl() URL}. It shows only content that passed
 * moderation.
 */
public final class ShareLink extends CalmLensObject {
  @Required private String id;
  @Required private String projectId;
  @Required private String url;
  @Required private ShareLinkStatus status;
  private String title;
  private String message;
  private String folderId;
  @Required private Boolean includeSubfolders;
  private List<String> assetIds;
  @Required private Boolean allowDownload;
  private Integer maxDownloads;
  @Required private Boolean notifyCreator;
  @Required private Boolean excludeAiSafetyFlagged;
  @Required private Integer viewCount;
  @Required private Integer downloadCount;
  @JsonAdapter(EpochMillis.class) private Instant lastViewedAt;
  @Required private Boolean passwordProtected;
  @JsonAdapter(EpochMillis.class) private Instant expiresAt;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;
  @JsonAdapter(EpochMillis.class) private Instant updatedAt;

  private ShareLink() {}

  /** @return share link ID */
  public String getId() { return required(id, "id"); }

  /** @return the project whose content the link shares */
  public String getProjectId() { return required(projectId, "projectId"); }

  /** @return the page to send to people */
  public String getUrl() { return required(url, "url"); }

  /** @return whether the link still opens */
  public ShareLinkStatus getStatus() { return required(status, "status"); }

  /** @return the page's heading; empty when it has none */
  public Optional<String> getTitle() { return Optional.ofNullable(title); }

  /** @return the message shown under the heading; empty when it has none */
  public Optional<String> getMessage() { return Optional.ofNullable(message); }

  /** @return the shared folder, whose current contents the page shows; empty for chosen assets */
  public Optional<String> getFolderId() { return Optional.ofNullable(folderId); }

  /** @return whether a shared folder's subfolders open too */
  public boolean getIncludeSubfolders() { return required(includeSubfolders, "includeSubfolders"); }

  /** @return the shared assets; empty for a folder */
  public Optional<List<String>> getAssetIds() { return Optional.ofNullable(assetIds); }

  /** @return whether visitors can download the uploaded files */
  public boolean getAllowDownload() { return required(allowDownload, "allowDownload"); }

  /** @return how many downloads the link allows, after which the page still opens; empty for no limit */
  public Optional<Integer> getMaxDownloads() { return Optional.ofNullable(maxDownloads); }

  /**
   * @return whether the link's creator is emailed when it is first opened and first downloaded from; always false for a link
   *     created with an API key
   */
  public boolean getNotifyCreator() { return required(notifyCreator, "notifyCreator"); }

  /** @return whether the page leaves out files flagged for the {@code ai-safety} category */
  public boolean getExcludeAiSafetyFlagged() { return required(excludeAiSafetyFlagged, "excludeAiSafetyFlagged"); }

  /** @return how many times the page has been opened */
  public int getViewCount() { return required(viewCount, "viewCount"); }

  /** @return how many downloads visitors have started */
  public int getDownloadCount() { return required(downloadCount, "downloadCount"); }

  /** @return when the page was last opened; empty if it hasn't been */
  public Optional<Instant> getLastViewedAt() { return Optional.ofNullable(lastViewedAt); }

  /** @return whether the page asks for a password */
  public boolean getPasswordProtected() { return required(passwordProtected, "passwordProtected"); }

  /** @return when the link stops opening; empty for never */
  public Optional<Instant> getExpiresAt() { return Optional.ofNullable(expiresAt); }

  /** @return when the link was created */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }

  /** @return when the link was last updated; empty when the API sends none */
  public Optional<Instant> getUpdatedAt() { return Optional.ofNullable(updatedAt); }
}
