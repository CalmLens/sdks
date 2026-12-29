package com.calmlens.params;

import com.calmlens.ErrorCodes;
import com.calmlens.exception.CalmLensException;
import com.calmlens.internal.Patch;
import java.util.List;
import org.jspecify.annotations.Nullable;

/**
 * What surrounds the content: a description of it, the earlier posts in its conversation (oldest
 * first, each referenced by its asset), or both.
 */
public final class ModerationContextParams extends ApiParams {
  private final @Nullable String description;
  private final @Nullable List<ModerationContextItemParams> items;

  private ModerationContextParams(Builder builder) {
    super(builder);
    this.description = builder.description;
    this.items = builder.items;
  }

  /**
   * @param items earlier posts, oldest first; CalmLens uses the most recent of them
   * @return the context
   */
  public static ModerationContextParams of(List<ModerationContextItemParams> items) { return builder().setItems(items).build(); }

  /**
   * @param description what the content is, who made it and where it appears, up to 1,000 characters
   * @return the context
   */
  public static ModerationContextParams ofDescription(String description) { return builder().setDescription(description).build(); }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the description; empty when unset */
  public java.util.Optional<String> getDescription() { return java.util.Optional.ofNullable(description); }

  /** @return the posts; empty when unset */
  public java.util.Optional<List<ModerationContextItemParams>> getItems() { return java.util.Optional.ofNullable(items); }

  /** Builds {@link ModerationContextParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String description;
    private @Nullable List<ModerationContextItemParams> items;

    private Builder() {}

    /**
     * What the content is, who made it and where it appears, in your own words, up to 1,000
     * characters. It isn't moderated and sets no rules. Write it on your server, without text your
     * users wrote.
     *
     * @param value the description
     * @return this builder
     */
    public Builder setDescription(@Nullable String value) { this.description = value; return this; }

    /**
     * @param value the posts
     * @return this builder
     */
    public Builder setItems(@Nullable List<ModerationContextItemParams> value) { this.items = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when neither a description nor posts are set
     */
    public ModerationContextParams build() {
      ModerationContextParams params = new ModerationContextParams(this);
      if (params.description == null && params.items == null && params.getExtraParams().isEmpty())
        throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "description or items is required", java.util.Map.of("missing", List.of("description", "items")), 0, null, null, null, null);
      return params;
    }
  }
}
