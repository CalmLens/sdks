package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * A picture or video attached to a comment.
 */
public final class CommentAttachment extends CalmLensObject {
  @Required private String assetId;
  @Required private CommentAttachmentType type;
  @Required private String url;
  @Required private String previewUrl;

  private CommentAttachment() {}

  /** @return its upload: a sub-asset of the bundle the comment was moderated as */
  public String getAssetId() { return required(assetId, "assetId"); }

  /** @return {@link CommentAttachmentType#IMAGE} or {@link CommentAttachmentType#VIDEO} */
  public CommentAttachmentType getType() { return required(type, "type"); }

  /** @return its CDN URL ({@code rendered}): the picture, or the video as browser-safe MP4 */
  public String getUrl() { return required(url, "url"); }

  /** @return its preview's CDN URL: a smaller picture, or the video's poster frame */
  public String getPreviewUrl() { return required(previewUrl, "previewUrl"); }
}
