package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Earlier posts in the conversation, oldest first, each referenced by its asset. */
public final class ModerationContextParams extends ApiParams {
  @Required private final @Nullable List<ModerationContextItemParams> items;

  private ModerationContextParams(Builder builder) {
    super(builder);
    this.items = builder.items;
  }

  /**
   * @param items earlier posts, oldest first; CalmLens uses the most recent of them
   * @return the context
   */
  public static ModerationContextParams of(List<ModerationContextItemParams> items) { return builder().setItems(items).build(); }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the posts; empty when unset */
  public java.util.Optional<List<ModerationContextItemParams>> getItems() { return java.util.Optional.ofNullable(items); }

  /** Builds {@link ModerationContextParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable List<ModerationContextItemParams> items;

    private Builder() {}

    /**
     * @param value the posts
     * @return this builder
     */
    public Builder setItems(@Nullable List<ModerationContextItemParams> value) { this.items = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public ModerationContextParams build() { return checkRequired(new ModerationContextParams(this)); }
  }
}
