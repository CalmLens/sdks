package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;

/**
 * What a discussion import did.
 */
public final class DiscussionImportResult extends CalmLensObject {
  @Required private Integer imported;
  @Required private Integer updated;
  @Required private Integer skipped;
  @Required private List<DiscussionImportFailure> failed;

  private DiscussionImportResult() {}

  /** @return posts imported */
  public int getImported() { return required(imported, "imported"); }

  /** @return posts imported before, corrected with update */
  public int getUpdated() { return required(updated, "updated"); }

  /** @return posts imported before, skipped */
  public int getSkipped() { return required(skipped, "skipped"); }

  /** @return posts that couldn't be imported, with why */
  public List<DiscussionImportFailure> getFailed() { return required(failed, "failed"); }
}
