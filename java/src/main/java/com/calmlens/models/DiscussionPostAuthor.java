package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Optional;

/**
 * Who wrote a post, as readers see them.
 */
public final class DiscussionPostAuthor extends CalmLensObject {
  @Required private String authorId;
  @Required private String name;
  private String avatarUrl;

  private DiscussionPostAuthor() {}

  /** @return the author's ID */
  public String getAuthorId() { return required(authorId, "authorId"); }

  /** @return the author's name; empty once the author was erased */
  public String getName() { return required(name, "name"); }

  /** @return the author's avatar image URL; empty without one */
  public Optional<String> getAvatarUrl() { return Optional.ofNullable(avatarUrl); }
}
