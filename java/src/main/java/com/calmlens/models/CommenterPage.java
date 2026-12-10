package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * One page of a site's commenters.
 */
public final class CommenterPage extends CalmLensObject implements CursorPage<Commenter> {
  @Required private List<Commenter> items;
  private String nextCursor;
  @Required private Boolean hasMore;

  private CommenterPage() {}

  /** @return commenters on this page */
  public List<Commenter> getItems() { return required(items, "items"); }

  /** @return pass as {@code cursor} to get the next page; empty on the last page */
  public Optional<String> getNextCursor() { return Optional.ofNullable(nextCursor); }

  /** @return whether another page follows */
  public boolean getHasMore() { return required(hasMore, "hasMore"); }
}
