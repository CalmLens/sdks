package com.calmlens.models;

import com.calmlens.internal.Required;

/**
 * A comment an import couldn't import.
 */
public final class CommentImportFailure extends CalmLensObject {
  @Required private String id;
  @Required private String code;

  private CommentImportFailure() {}

  /** @return the comment's ID in the source system */
  public String getId() { return required(id, "id"); }

  /** @return why, as an error code such as {@code comment/parent-not-found} */
  public String getCode() { return required(code, "code"); }
}
