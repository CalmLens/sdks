package com.calmlens.models;

import com.calmlens.internal.Json.EpochMillis;
import com.calmlens.internal.Required;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import java.util.List;
import java.util.Optional;

/**
 * A discussion post on a project's thread, in any status.
 */
public final class DiscussionPost extends CalmLensObject {
  @Required private String id;
  @Required private String projectId;
  @Required private String threadId;
  private String parentId;
  @Required private Integer depth;
  @Required private DiscussionPostAuthor author;
  @Required private String body;
  private String maskedBody;
  private String title;
  private String maskedTitle;
  private Integer rating;
  @Required private Boolean verified;
  @Required private DiscussionPostStatus status;
  private DiscussionPostRemovedBy removedBy;
  private DiscussionPostRemoval removal;
  private String assetId;
  @Required private List<DiscussionPostAttachment> attachments;
  @Required private Boolean featured;
  @Required private Integer likes;
  @Required private Integer replyCount;
  @Required private DiscussionPostSource source;
  @Required @JsonAdapter(EpochMillis.class) private Instant createdAt;
  @JsonAdapter(EpochMillis.class) private Instant editedAt;
  @Required private Integer revision;

  private DiscussionPost() {}

  /** @return post ID */
  public String getId() { return required(id, "id"); }

  /** @return the project the post is on */
  public String getProjectId() { return required(projectId, "projectId"); }

  /** @return the thread the post is in */
  public String getThreadId() { return required(threadId, "threadId"); }

  /** @return the post it replies to; empty for a top-level post */
  public Optional<String> getParentId() { return Optional.ofNullable(parentId); }

  /** @return how deep the reply is: 0 for a top-level post */
  public int getDepth() { return required(depth, "depth"); }

  /** @return who wrote it */
  public DiscussionPostAuthor getAuthor() { return required(author, "author"); }

  /** @return the text; empty once deleted */
  public String getBody() { return required(body, "body"); }

  /** @return the text other people read, with strong swear words replaced with {@code ****}, when the policy masks them: show it instead of {@code body} to everyone but the author; empty when nothing in the post is masked */
  public Optional<String> getMaskedBody() { return Optional.ofNullable(maskedBody); }

  /** @return optional review headline; empty when unset or deleted */
  public Optional<String> getTitle() { return Optional.ofNullable(title); }

  /** @return the title other people read, like {@link #getMaskedBody()}; empty when nothing in the post is masked or it has no title */
  public Optional<String> getMaskedTitle() { return Optional.ofNullable(maskedTitle); }

  /** @return optional star rating (1 to 5); empty when unset */
  public Optional<Integer> getRating() { return Optional.ofNullable(rating); }

  /** @return whether the author was verified for this review */
  public boolean getVerified() { return required(verified, "verified"); }

  /** @return the post's status */
  public DiscussionPostStatus getStatus() { return required(status, "status"); }

  /** @return who took a removed post down; empty unless removed */
  public Optional<DiscussionPostRemovedBy> getRemovedBy() { return Optional.ofNullable(removedBy); }

  /** @return why, for a post a person or API key removed; empty otherwise */
  public Optional<DiscussionPostRemoval> getRemoval() { return Optional.ofNullable(removal); }

  /** @return the post's upload, which moderation decided; empty without one */
  public Optional<String> getAssetId() { return Optional.ofNullable(assetId); }

  /** @return its pictures and videos, moderated with its text as one bundle */
  public List<DiscussionPostAttachment> getAttachments() { return required(attachments, "attachments"); }

  /** @return whether a moderator featured it */
  public boolean getFeatured() { return required(featured, "featured"); }

  /** @return how many readers liked it */
  public int getLikes() { return required(likes, "likes"); }

  /** @return its direct replies that readers can see */
  public int getReplyCount() { return required(replyCount, "replyCount"); }

  /** @return whether it was posted or imported */
  public DiscussionPostSource getSource() { return required(source, "source"); }

  /** @return when it was posted */
  public Instant getCreatedAt() { return required(createdAt, "createdAt"); }

  /** @return when it was last edited; empty when never */
  public Optional<Instant> getEditedAt() { return Optional.ofNullable(editedAt); }

  /** @return changes with every update */
  public int getRevision() { return required(revision, "revision"); }
}
