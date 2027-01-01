package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * Historical category settings used to explain the saved decision.
 */
public final class CategoryPolicySettingsSnapshot extends CalmLensObject {
  @Required private PolicyAction action;
  @Required private List<PolicyRuleSnapshot> allowances;
  @Required private List<PolicyRuleSnapshot> restrictions;
  private Boolean review;

  private CategoryPolicySettingsSnapshot() {}

  /** @return the category's default action when its policy score reaches 0.5 */
  public PolicyAction getAction() { return required(action, "action"); }

  /** @return the category's allowances then */
  public List<PolicyRuleSnapshot> getAllowances() { return required(allowances, "allowances"); }

  /** @return the category's restrictions then */
  public List<PolicyRuleSnapshot> getRestrictions() { return required(restrictions, "restrictions"); }

  /** @return whether content also joined the human review queue when the category's own action applied; empty when unset */
  public Optional<Boolean> getReview() { return Optional.ofNullable(review); }
}
