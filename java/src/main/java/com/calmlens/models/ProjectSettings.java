package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Optional;

/**
 * A project's settings, with defaults filled in.
 */
public final class ProjectSettings extends CalmLensObject {
  @Required private Boolean retainContent;
  @Required private Boolean blockUnmoderatedAssets;
  @Required private Integer trashRetentionDays;
  @Required private Boolean storeSensitiveMetadata;
  @Required private Boolean streamingEnabled;
  @Required private Boolean autoTaggingEnabled;
  @Required private Boolean aiMediaSearchEnabled;
  private RemoteUrlRule remoteUrlRule;
  @Required private UnsignedTransforms unsignedTransforms;
  @Required private HumanReviewSettings humanReview;
  @Required private AuthorRules authorRules;
  @Required private AuthorSignalRules authorSignals;

  private ProjectSettings() {}

  /** @return whether new uploads keep their content after processing */
  public boolean getRetainContent() { return required(retainContent, "retainContent"); }

  /** @return whether the CDN refuses to serve assets whose moderation is pending */
  public boolean getBlockUnmoderatedAssets() { return required(blockUnmoderatedAssets, "blockUnmoderatedAssets"); }

  /** @return how many days a deleted asset stays in the trash, where it can be restored, before it is deleted for good: 0 to 365 (default 30); 0 deletes at once */
  public int getTrashRetentionDays() { return required(trashRetentionDays, "trashRetentionDays"); }

  /** @return whether uploaded images keep their embedded metadata */
  public boolean getStoreSensitiveMetadata() { return required(storeSensitiveMetadata, "storeSensitiveMetadata"); }

  /** @return whether audio and video uploads that keep their content get an adaptive stream */
  public boolean getStreamingEnabled() { return required(streamingEnabled, "streamingEnabled"); }

  /** @return (preview) whether uploads that keep their content get automatic tags and alt text */
  public boolean getAutoTaggingEnabled() { return required(autoTaggingEnabled, "autoTaggingEnabled"); }

  /** @return whether audio and video are indexed for AI search */
  public boolean getAiMediaSearchEnabled() { return required(aiMediaSearchEnabled, "aiMediaSearchEnabled"); }

  /** @return the domains accepted when content is submitted by URL for every public domain; empty when the API sends none */
  public Optional<RemoteUrlRule> getRemoteUrlRule() { return Optional.ofNullable(remoteUrlRule); }

  /**
   * @return the widths and heights a delivery URL may ask for without a signature (by default the
   *     widths 320, 640, 960, 1280, 1920 and 2560 and no heights); other transform options need a
   *     signed URL
   */
  public UnsignedTransforms getUnsignedTransforms() { return required(unsignedTransforms, "unsignedTransforms"); }

  /** @return which automated decisions are sampled into the human review queue */
  public HumanReviewSettings getHumanReview() { return required(humanReview, "humanReview"); }

  /**
   * @return (preview) the author rule, which gives authors a status automatically when they collect
   *     enough strikes (by default off, with 3 strikes in 30 days watching an author for 7 days)
   */
  public AuthorRules getAuthorRules() { return required(authorRules, "authorRules"); }

  /**
   * @return (preview) the bot and spam signals (by default repetition on, with 5 copies in 24 hours
   *     watching the author for 7 days, and velocity off)
   */
  public AuthorSignalRules getAuthorSignals() { return required(authorSignals, "authorSignals"); }
}
