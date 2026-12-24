package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * Why a person removed a post, as their decision recorded it.
 */
public final class DiscussionPostRemoval extends CalmLensObject {
  private DecisionReason reason;
  @Required private List<ModerationCategory> categories;
  private String note;

  private DiscussionPostRemoval() {}

  /** @return why; empty when the decision gave no reason */
  public Optional<DecisionReason> getReason() { return Optional.ofNullable(reason); }

  /** @return the categories the decision said the post breaks; empty when it named none */
  public List<ModerationCategory> getCategories() { return required(categories, "categories"); }

  /** @return the decision's note; empty when there was none */
  public Optional<String> getNote() { return Optional.ofNullable(note); }
}
