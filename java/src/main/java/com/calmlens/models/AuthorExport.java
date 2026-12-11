package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;

/**
 * Everything CalmLens holds about an author: their record and profile, and a reader's comments and likes.
 */
public final class AuthorExport extends CalmLensObject {
  @Required private Author author;
  @Required private List<ExportedComment> comments;
  @Required private List<ExportedLike> likes;

  private AuthorExport() {}

  /** @return the author, with their profile */
  public Author getAuthor() { return required(author, "author"); }

  /** @return their comments, oldest first */
  public List<ExportedComment> getComments() { return required(comments, "comments"); }

  /** @return the comments they liked */
  public List<ExportedLike> getLikes() { return required(likes, "likes"); }
}
