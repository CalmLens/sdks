package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * One page of a project's discussion posts.
 */
public final class DiscussionPostPage extends CalmLensObject implements CursorPage<DiscussionPost> {
  @Required private List<DiscussionPost> items;
  private String nextCursor;
  @Required private Boolean hasMore;

  private DiscussionPostPage() {}

  /** @return posts on this page */
  public List<DiscussionPost> getItems() { return required(items, "items"); }

  /** @return pass as {@code cursor} to get the next page; empty on the last page */
  public Optional<String> getNextCursor() { return Optional.ofNullable(nextCursor); }

  /** @return whether another page follows */
  public boolean getHasMore() { return required(hasMore, "hasMore"); }
}
