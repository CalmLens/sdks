package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * Search results.
 */
public final class AssetSearchResponse extends CalmLensObject {
  @Required private String query;
  @Required private List<AssetSearchMatch> items;
  @Required private SemanticSearchStatus semanticStatus;
  private String nextCursor;
  @Required private Boolean hasMore;

  private AssetSearchResponse() {}

  /** @return the query */
  public String getQuery() { return required(query, "query"); }

  /** @return matches, best first */
  public List<AssetSearchMatch> getItems() { return required(items, "items"); }

  /** @return availability of semantic search */
  public SemanticSearchStatus getSemanticStatus() { return required(semanticStatus, "semanticStatus"); }

  /** @return opaque cursor for the next page of search results; empty when no more results follow */
  public Optional<String> getNextCursor() { return Optional.ofNullable(nextCursor); }

  /** @return whether another page of search results is available */
  public boolean getHasMore() { return required(hasMore, "hasMore"); }
}
