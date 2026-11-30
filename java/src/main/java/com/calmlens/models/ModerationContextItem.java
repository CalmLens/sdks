package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * An earlier post in the conversation: an asset of the project, read for its text and author.
 */
public final class ModerationContextItem extends CalmLensObject {
  @Required private String assetId;

  private ModerationContextItem() {}

  /** @return the ID of the earlier post's asset */
  public String getAssetId() { return required(assetId, "assetId"); }

}
