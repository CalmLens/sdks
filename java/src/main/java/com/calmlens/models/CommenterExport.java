package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;

/**
 * Everything CalmLens Comments holds about a commenter: their profile, comments and likes.
 */
public final class CommenterExport extends CalmLensObject {
  @Required private Commenter commenter;
  @Required private List<CommenterExportComment> comments;
  @Required private List<CommenterExportLike> likes;

  private CommenterExport() {}

  /** @return the commenter */
  public Commenter getCommenter() { return required(commenter, "commenter"); }

  /** @return their comments, oldest first */
  public List<CommenterExportComment> getComments() { return required(comments, "comments"); }

  /** @return the comments they liked */
  public List<CommenterExportLike> getLikes() { return required(likes, "likes"); }
}
