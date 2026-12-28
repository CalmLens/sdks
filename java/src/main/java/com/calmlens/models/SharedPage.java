package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * A page that shows files to people without an account, collects files from them, or both. It shows only content that passed
 * moderation. Send its {@link #getUrl() URL} to people.
 */
public final class SharedPage extends CalmLensObject {
  @Required private String id;
  @Required private String projectId;
  @Required private String url;
  private String slug;
  @Required private SharedPageStatus status;
  private String title;
  private String message;
  private String coverAssetId;
  @Required private List<SharedPageSection> sections;
  private SharedPageCollection collect;
  @Required private Boolean allowDownload;
  private Integer maxDownloads;
  @Required private Boolean notifyCreator;
  @Required private Boolean excludeAiSafetyFlagged;
  private List<String> allowedEmails;
  @Required private Boolean allowAccessRequests;
  @Required private Integer viewCount;
  @Required private Integer downloadCount;
  @JsonAdapter(EpochMillis.class) private Instant lastViewedAt;
  @Required private Boolean passwordProtected;
  @JsonAdapter(EpochMillis.class) private Instant expiresAt;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;
  @JsonAdapter(EpochMillis.class) private Instant updatedAt;

  private SharedPage() {}

  /** @return shared page ID */
  public String getId() { return required(id, "id"); }

  /** @return the project the page belongs to */
  public String getProjectId() { return required(projectId, "projectId"); }

  /** @return the page to send to people, on your own domain when one serves the project's shared pages */
  public String getUrl() { return required(url, "url"); }

  /** @return the readable end of the page's address, such as {@code press-kit}; empty for a random one */
  public Optional<String> getSlug() { return Optional.ofNullable(slug); }

  /** @return whether the page still opens */
  public SharedPageStatus getStatus() { return required(status, "status"); }

  /** @return the page's heading; empty when it has none */
  public Optional<String> getTitle() { return Optional.ofNullable(title); }

  /** @return the message shown under the heading; empty when it has none */
  public Optional<String> getMessage() { return Optional.ofNullable(message); }

  /** @return the image across the top of the page; empty for none */
  public Optional<String> getCoverAssetId() { return Optional.ofNullable(coverAssetId); }

  /** @return what the page shows, in order; empty for a page that only collects files */
  public List<SharedPageSection> getSections() { return required(sections, "sections"); }

  /** @return where the files visitors send go; empty when the page collects none. They stay private, unless they go into a folder the page shows */
  public Optional<SharedPageCollection> getCollect() { return Optional.ofNullable(collect); }

  /** @return whether visitors can download the uploaded files */
  public boolean getAllowDownload() { return required(allowDownload, "allowDownload"); }

  /** @return how many downloads the page allows, after which it still opens; empty for no limit */
  public Optional<Integer> getMaxDownloads() { return Optional.ofNullable(maxDownloads); }

  /**
   * @return whether the page's creator is emailed when it is first opened, first downloaded from and first sent a file; always
   *     false for a page created with an API key
   */
  public boolean getNotifyCreator() { return required(notifyCreator, "notifyCreator"); }

  /** @return whether the page leaves out files flagged for the {@code ai-safety} category */
  public boolean getExcludeAiSafetyFlagged() { return required(excludeAiSafetyFlagged, "excludeAiSafetyFlagged"); }

  /**
   * @return who can open the page: email addresses, and domains such as {@code @example.com}. Each visitor confirms their address
   *     with a link sent to it. Empty for anyone with the link
   */
  public Optional<List<String>> getAllowedEmails() { return Optional.ofNullable(allowedEmails); }

  /** @return whether someone not in {@link #getAllowedEmails()} can ask for access in the page */
  public boolean getAllowAccessRequests() { return required(allowAccessRequests, "allowAccessRequests"); }

  /** @return how many times the page has been opened */
  public int getViewCount() { return required(viewCount, "viewCount"); }

  /** @return how many downloads visitors have started */
  public int getDownloadCount() { return required(downloadCount, "downloadCount"); }

  /** @return when the page was last opened; empty if it hasn't been */
  public Optional<Instant> getLastViewedAt() { return Optional.ofNullable(lastViewedAt); }

  /** @return whether the page asks for a password */
  public boolean getPasswordProtected() { return required(passwordProtected, "passwordProtected"); }

  /** @return when the page stops opening; empty for never */
  public Optional<Instant> getExpiresAt() { return Optional.ofNullable(expiresAt); }

  /** @return when the page was created */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }

  /** @return when the page was last updated; empty when the API sends none */
  public Optional<Instant> getUpdatedAt() { return Optional.ofNullable(updatedAt); }
}
