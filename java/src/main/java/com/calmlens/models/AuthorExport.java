package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;

/**
 * Everything CalmLens holds about an author: their record and profile, and a reader's posts and likes.
 */
public final class AuthorExport extends CalmLensObject {
  @Required private Author author;
  @Required private List<ExportedDiscussionPost> posts;
  @Required private List<ExportedLike> likes;

  private AuthorExport() {}

  /** @return the author, with their profile */
  public Author getAuthor() { return required(author, "author"); }

  /** @return their posts, oldest first */
  public List<ExportedDiscussionPost> getPosts() { return required(posts, "posts"); }

  /** @return the posts they liked */
  public List<ExportedLike> getLikes() { return required(likes, "likes"); }
}
