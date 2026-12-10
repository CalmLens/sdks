package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;

/**
 * What {@code uploaders.ensure} stored.
 */
public final class EnsureUploadersResponse extends CalmLensObject {
  @Required private List<Uploader> uploaders;

  private EnsureUploadersResponse() {}

  /** @return the stored uploaders, in the order they were sent */
  public List<Uploader> getUploaders() { return required(uploaders, "uploaders"); }
}
