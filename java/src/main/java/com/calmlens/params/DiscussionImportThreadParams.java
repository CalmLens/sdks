package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.DiscussionThreadStatus;
import org.jspecify.annotations.Nullable;

/** The thread of a post to import, found by its key or created. */
public final class DiscussionImportThreadParams extends ApiParams {
  @Required private final @Nullable String key;
  private final @Nullable String namespace;
  private final @Nullable Patch<String> url;
  private final @Nullable Patch<String> title;
  private final @Nullable DiscussionThreadStatus status;

  private DiscussionImportThreadParams(Builder builder) {
    super(builder);
    this.key = builder.key;
    this.namespace = builder.namespace;
    this.url = builder.url;
    this.title = builder.title;
    this.status = builder.status;
  }

  /** @return the thread namespace, empty when unset */
  public java.util.Optional<String> getNamespace() { return java.util.Optional.ofNullable(namespace); }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the page's key, unique within a namespace; empty when unset */
  public java.util.Optional<String> getKey() { return java.util.Optional.ofNullable(key); }

  /** @return the page's URL, kept when the thread has none: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getUrl() { return java.util.Optional.ofNullable(url == null ? null : url.get()); }

  /** @return the page's title, kept when the thread has none: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getTitle() { return java.util.Optional.ofNullable(title == null ? null : title.get()); }

  /** @return the thread status ({@code open} or {@code closed}); empty when unset */
  public java.util.Optional<DiscussionThreadStatus> getStatus() { return java.util.Optional.ofNullable(status); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("url") && url != null && url.isClear())
        || (name.equals("title") && title != null && title.isClear());
  }

  /** Builds {@link DiscussionImportThreadParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String key;
    private @Nullable String namespace;
    private @Nullable Patch<String> url;
    private @Nullable Patch<String> title;
    private @Nullable DiscussionThreadStatus status;

    private Builder() {}

    /** @param value the thread namespace @return this builder */
    public Builder setNamespace(@Nullable String value) { this.namespace = value; return this; }

    /**
     * @param value the page's key, unique within a namespace
     * @return this builder
     */
    public Builder setKey(@Nullable String value) { this.key = value; return this; }

    /**
     * @param value the page's URL, kept when the thread has none; null unsets it
     * @return this builder
     */
    public Builder setUrl(@Nullable String value) { this.url = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for url: no URL.
     *
     * @return this builder
     */
    public Builder clearUrl() { this.url = Patch.clear(); return this; }

    /**
     * @param value the page's title, kept when the thread has none; null unsets it
     * @return this builder
     */
    public Builder setTitle(@Nullable String value) { this.title = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for title: no title.
     *
     * @return this builder
     */
    public Builder clearTitle() { this.title = Patch.clear(); return this; }

    /**
     * @param value the thread status ({@code open} or {@code closed}); null unsets it
     * @return this builder
     */
    public Builder setStatus(@Nullable DiscussionThreadStatus value) { this.status = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public DiscussionImportThreadParams build() { return checkRequired(new DiscussionImportThreadParams(this)); }
  }
}
