package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * A picture, video or, in a private thread, audio file attached to a discussion post.
 */
public final class DiscussionPostAttachment extends CalmLensObject {
  @Required private String assetId;
  @Required private DiscussionAttachmentType type;
  @Required private String url;
  @Required private String previewUrl;

  private DiscussionPostAttachment() {}

  /** @return its upload: a sub-asset of the bundle the post was moderated as */
  public String getAssetId() { return required(assetId, "assetId"); }

  /** @return {@link DiscussionAttachmentType#IMAGE}, {@link DiscussionAttachmentType#VIDEO} or {@link DiscussionAttachmentType#AUDIO} */
  public DiscussionAttachmentType getType() { return required(type, "type"); }

  /** @return its CDN URL ({@code rendered}): the picture, or the video or audio in a format browsers play */
  public String getUrl() { return required(url, "url"); }

  /** @return its preview's CDN URL: a smaller picture, the video's poster frame or the audio's waveform */
  public String getPreviewUrl() { return required(previewUrl, "previewUrl"); }
}
