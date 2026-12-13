package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * A post a discussion import couldn't import.
 */
public final class DiscussionImportFailure extends CalmLensObject {
  @Required private String id;
  @Required private String code;

  private DiscussionImportFailure() {}

  /** @return the post's ID in the source system */
  public String getId() { return required(id, "id"); }

  /** @return why, as an error code such as {@code post/parent-not-found} */
  public String getCode() { return required(code, "code"); }
}
