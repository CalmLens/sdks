package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.Optional;

/**
 * Who wrote a comment, as readers see them.
 */
public final class CommentAuthor extends CalmLensObject {
  @Required private String id;
  @Required private String name;
  private String avatarUrl;

  private CommentAuthor() {}

  /** @return the commenter's ID */
  public String getId() { return required(id, "id"); }

  /** @return the commenter's name; empty once the commenter was erased */
  public String getName() { return required(name, "name"); }

  /** @return the commenter's avatar image URL; empty without one */
  public Optional<String> getAvatarUrl() { return Optional.ofNullable(avatarUrl); }
}
