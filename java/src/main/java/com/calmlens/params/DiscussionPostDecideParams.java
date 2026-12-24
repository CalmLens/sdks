package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.DecisionReason;
import com.calmlens.models.DiscussionPostDecision;
import com.calmlens.models.ModerationCategory;
import org.jspecify.annotations.Nullable;

/** Options for {@code posts().decide}: a reviewer's decision on a post and the note recorded with it. */
public final class DiscussionPostDecideParams extends ApiParams {
  @Required private final @Nullable DiscussionPostDecision decision;
  @Required private final @Nullable String note;
  private final java.util.@Nullable List<ModerationCategory> categories;
  private final @Nullable DecisionReason reason;

  private DiscussionPostDecideParams(Builder builder) {
    super(builder);
    this.decision = builder.decision;
    this.note = builder.note;
    this.categories = builder.categories == null ? null : java.util.List.copyOf(builder.categories);
    this.reason = builder.reason;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the decision to record, which the post's status follows; empty when unset */
  public java.util.Optional<DiscussionPostDecision> getDecision() { return java.util.Optional.ofNullable(decision); }

  /** @return why the reviewer decided this, 1 to 1499 characters after trimming; empty when unset */
  public java.util.Optional<String> getNote() { return java.util.Optional.ofNullable(note); }

  /** @return the categories the reviewer says the post breaks, each once; empty when unset */
  public java.util.Optional<java.util.List<ModerationCategory>> getCategories() { return java.util.Optional.ofNullable(categories); }

  /** @return why, when no category says it; empty when unset */
  public java.util.Optional<DecisionReason> getReason() { return java.util.Optional.ofNullable(reason); }

  /** Builds {@link DiscussionPostDecideParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable DiscussionPostDecision decision;
    private @Nullable String note;
    private java.util.@Nullable List<ModerationCategory> categories;
    private @Nullable DecisionReason reason;

    private Builder() {}

    /**
     * @param value the decision to record, which the post's status follows
     * @return this builder
     */
    public Builder setDecision(@Nullable DiscussionPostDecision value) { this.decision = value; return this; }

    /**
     * @param value why the reviewer decided this, 1 to 1499 characters after trimming
     * @return this builder
     */
    public Builder setNote(@Nullable String value) { this.note = value; return this; }

    /**
     * @param value the categories the reviewer says the post breaks, each once; null unsets it
     * @return this builder
     */
    public Builder setCategories(java.util.@Nullable List<ModerationCategory> value) { this.categories = value; return this; }

    /**
     * @param value why, when no category says it; null unsets it
     * @return this builder
     */
    public Builder setReason(@Nullable DecisionReason value) { this.reason = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public DiscussionPostDecideParams build() { return checkRequired(new DiscussionPostDecideParams(this)); }
  }
}
