package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * One page of the project's uploaders, oldest first unless {@code sort} says otherwise.
 */
public final class UploaderPage extends CalmLensObject implements CursorPage<Uploader> {
  @Required private List<Uploader> items;
  private String nextCursor;
  @Required private Boolean hasMore;

  private UploaderPage() {}

  /** @return uploaders on this page */
  public List<Uploader> getItems() { return required(items, "items"); }

  /** @return pass as {@code cursor} to get the next page; null on the last page; empty when the API sends none */
  public Optional<String> getNextCursor() { return Optional.ofNullable(nextCursor); }

  /** @return whether another page follows */
  public boolean getHasMore() { return required(hasMore, "hasMore"); }
}
