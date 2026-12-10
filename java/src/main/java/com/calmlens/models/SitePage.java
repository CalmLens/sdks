package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * One page of the project's sites.
 */
public final class SitePage extends CalmLensObject implements CursorPage<Site> {
  @Required private List<Site> items;
  private String nextCursor;
  @Required private Boolean hasMore;

  private SitePage() {}

  /** @return sites on this page */
  public List<Site> getItems() { return required(items, "items"); }

  /** @return pass as {@code cursor} to get the next page; empty on the last page */
  public Optional<String> getNextCursor() { return Optional.ofNullable(nextCursor); }

  /** @return whether another page follows */
  public boolean getHasMore() { return required(hasMore, "hasMore"); }
}
