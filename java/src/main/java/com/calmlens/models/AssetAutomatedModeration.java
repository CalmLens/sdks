package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Map;
import java.util.Optional;

/**
 * What automated moderation decided for an asset ({@code moderation.automated}). A reviewer's
 * decision that applies later takes precedence in {@link AssetModeration#getDecision()}; this keeps
 * the automated one.
 */
public final class AssetAutomatedModeration extends CalmLensObject {
  @Required private AssetModerationDecision decision;
  private ModerationSource source;
  private DecisionPolicy policy;
  private String rule;
  private Boolean explanationComplete;
  private Map<String, CategoryPolicyScore> categories;
  @Required private List<ModerationCategory> flaggedCategories;

  private AssetAutomatedModeration() {}

  /** @return the policy's own outcome: {@code allowed}, {@code limited}, {@code age-restricted}, {@code blocked} or {@code purged} */
  public AssetModerationDecision getDecision() { return required(decision, "decision"); }

  /** @return what made the decision; empty when the API sends none */
  public Optional<ModerationSource> getSource() { return Optional.ofNullable(source); }

  /** @return the policy that made the decision, as it was then; empty when the API sends none */
  public Optional<DecisionPolicy> getPolicy() { return Optional.ofNullable(policy); }

  /** @return the mandatory rule that decided the asset, when {@link #getSource()} is {@code mandatory-rule}; empty otherwise */
  public Optional<String> getRule() { return Optional.ofNullable(rule); }

  /** @return whether {@link #getCategories()} explains the whole decision; empty when the API sends none */
  public Optional<Boolean> getExplanationComplete() { return Optional.ofNullable(explanationComplete); }

  /** @return each category's score, action and the policy setting that chose it, keyed by category; empty when the API sends none */
  public Optional<Map<String, CategoryPolicyScore>> getCategories() { return Optional.ofNullable(categories); }

  /** @return the categories the automated decision applies for */
  public List<ModerationCategory> getFlaggedCategories() { return required(flaggedCategories, "flaggedCategories"); }
}
