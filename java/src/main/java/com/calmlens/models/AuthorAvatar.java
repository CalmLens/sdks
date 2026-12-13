package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Optional;

/**
 * A reader's profile picture on hosted Comments.
 */
public final class AuthorAvatar extends CalmLensObject {
  @Required private String assetId;
  @Required private AuthorAvatarSource source;
  @Required private AuthorAvatarStatus status;
  private String url;

  private AuthorAvatar() {}

  /** @return the picture's upload, through the project's avatar uploader */
  public String getAssetId() { return required(assetId, "assetId"); }

  /** @return where the picture came from */
  public AuthorAvatarSource getSource() { return required(source, "source"); }

  /** @return whether readers see the picture */
  public AuthorAvatarStatus getStatus() { return required(status, "status"); }

  /** @return its CDN URL; empty unless its status is {@link AuthorAvatarStatus#ALLOWED} */
  public Optional<String> getUrl() { return Optional.ofNullable(url); }
}
