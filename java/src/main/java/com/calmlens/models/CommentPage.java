package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * One page of a project's comments.
 */
public final class CommentPage extends CalmLensObject implements CursorPage<Comment> {
  @Required private List<Comment> items;
  private String nextCursor;
  @Required private Boolean hasMore;

  private CommentPage() {}

  /** @return comments on this page */
  public List<Comment> getItems() { return required(items, "items"); }

  /** @return pass as {@code cursor} to get the next page; empty on the last page */
  public Optional<String> getNextCursor() { return Optional.ofNullable(nextCursor); }

  /** @return whether another page follows */
  public boolean getHasMore() { return required(hasMore, "hasMore"); }
}
