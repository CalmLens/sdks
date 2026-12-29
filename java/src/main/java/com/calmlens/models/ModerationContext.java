package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * Your description of the content, and the earlier posts in its conversation, oldest first.
 * CalmLens moderates only the content and uses these to read who made it, who it addresses, what it refers to and whether it quotes, reports, counters or
 * mocks something.
 */
public final class ModerationContext extends CalmLensObject {
  private String description;
  @Required private List<ModerationContextItem> items;
  private List<ModerationContextItem> missingItems;

  private ModerationContext() {}

  /** @return your description of what the content is and where it appears; empty when none was sent */
  public Optional<String> getDescription() { return Optional.ofNullable(description); }

  /** @return the earlier posts, oldest first */
  public List<ModerationContextItem> getItems() { return required(items, "items"); }

  /** @return the references to assets the project doesn't have, deleted or never its own, which counted for nothing; empty when every reference was found */
  public Optional<List<ModerationContextItem>> getMissingItems() { return Optional.ofNullable(missingItems); }
}
