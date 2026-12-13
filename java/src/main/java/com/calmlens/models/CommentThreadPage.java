package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * One page of a project's comment threads.
 */
public final class CommentThreadPage extends CalmLensObject implements CursorPage<CommentThread> {
  @Required private List<CommentThread> items;
  private String nextCursor;
  @Required private Boolean hasMore;

  private CommentThreadPage() {}

  /** @return comment threads on this page */
  public List<CommentThread> getItems() { return required(items, "items"); }

  /** @return pass as {@code cursor} to get the next page; empty on the last page */
  public Optional<String> getNextCursor() { return Optional.ofNullable(nextCursor); }

  /** @return whether another page follows */
  public boolean getHasMore() { return required(hasMore, "hasMore"); }
}
