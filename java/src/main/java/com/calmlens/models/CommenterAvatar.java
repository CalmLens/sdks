package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Optional;

/**
 * A commenter's profile picture.
 */
public final class CommenterAvatar extends CalmLensObject {
  @Required private String assetId;
  @Required private CommenterAvatarSource source;
  @Required private CommenterAvatarStatus status;
  private String url;

  private CommenterAvatar() {}

  /** @return the picture's upload, through the site's avatar uploader */
  public String getAssetId() { return required(assetId, "assetId"); }

  /** @return where the picture came from */
  public CommenterAvatarSource getSource() { return required(source, "source"); }

  /** @return whether readers see the picture */
  public CommenterAvatarStatus getStatus() { return required(status, "status"); }

  /** @return its CDN URL; empty unless its status is {@link CommenterAvatarStatus#ALLOWED} */
  public Optional<String> getUrl() { return Optional.ofNullable(url); }
}
