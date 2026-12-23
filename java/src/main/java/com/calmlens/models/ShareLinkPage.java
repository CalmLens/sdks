package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * One page of the project's share links.
 */
public final class ShareLinkPage extends CalmLensObject implements CursorPage<ShareLink> {
  @Required private List<ShareLink> items;
  private String nextCursor;
  @Required private Boolean hasMore;

  private ShareLinkPage() {}

  /** @return share links on this page */
  public List<ShareLink> getItems() { return required(items, "items"); }

  /** @return pass as {@code cursor} to get the next page; empty on the last page */
  public Optional<String> getNextCursor() { return Optional.ofNullable(nextCursor); }

  /** @return whether another page follows */
  public boolean getHasMore() { return required(hasMore, "hasMore"); }
}
