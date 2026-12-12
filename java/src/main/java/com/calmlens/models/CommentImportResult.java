package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;

/**
 * What a comment import did.
 */
public final class CommentImportResult extends CalmLensObject {
  @Required private Integer imported;
  @Required private Integer updated;
  @Required private Integer skipped;
  @Required private List<CommentImportFailure> failed;

  private CommentImportResult() {}

  /** @return comments imported */
  public int getImported() { return required(imported, "imported"); }

  /** @return comments imported before, corrected with update */
  public int getUpdated() { return required(updated, "updated"); }

  /** @return comments imported before, skipped */
  public int getSkipped() { return required(skipped, "skipped"); }

  /** @return comments that couldn't be imported, with why */
  public List<CommentImportFailure> getFailed() { return required(failed, "failed"); }
}
