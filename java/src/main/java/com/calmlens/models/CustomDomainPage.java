package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * One page of the project's custom domains.
 */
public final class CustomDomainPage extends CalmLensObject implements CursorPage<CustomDomain> {
  @Required private List<CustomDomain> items;
  private String nextCursor;
  @Required private Boolean hasMore;

  private CustomDomainPage() {}

  /** @return custom domains on this page */
  public List<CustomDomain> getItems() { return required(items, "items"); }

  /** @return pass as {@code cursor} to get the next page; empty on the last page */
  public Optional<String> getNextCursor() { return Optional.ofNullable(nextCursor); }

  /** @return whether another page follows */
  public boolean getHasMore() { return required(hasMore, "hasMore"); }
}
