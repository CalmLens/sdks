package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * One page of the project's shared pages.
 */
public final class SharedPagePage extends CalmLensObject implements CursorPage<SharedPage> {
  @Required private List<SharedPage> items;
  private String nextCursor;
  @Required private Boolean hasMore;

  private SharedPagePage() {}

  /** @return shared pages on this page */
  public List<SharedPage> getItems() { return required(items, "items"); }

  /** @return pass as {@code cursor} to get the next page; empty on the last page */
  public Optional<String> getNextCursor() { return Optional.ofNullable(nextCursor); }

  /** @return whether another page follows */
  public boolean getHasMore() { return required(hasMore, "hasMore"); }
}
