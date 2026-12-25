package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.DiscussionPremoderation;
import com.calmlens.models.DiscussionThreadVisibility;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Options for {@code threads().create}: a thread to create before anyone posts in it, such as a private one with its members. */
public final class DiscussionThreadCreateParams extends ApiParams {
  private final @Nullable String namespace;
  @Required private final @Nullable String key;
  private final @Nullable DiscussionThreadVisibility visibility;
  private final @Nullable List<String> members;
  private final @Nullable Patch<String> title;
  private final @Nullable Patch<String> url;
  private final @Nullable Patch<DiscussionPremoderation> premoderation;

  private DiscussionThreadCreateParams(Builder builder) {
    super(builder);
    this.namespace = builder.namespace;
    this.key = builder.key;
    this.visibility = builder.visibility;
    this.members = builder.members;
    this.title = builder.title;
    this.url = builder.url;
    this.premoderation = builder.premoderation;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the thread namespace, 1 to 64 characters (default {@code default}); empty when unset */
  public java.util.Optional<String> getNamespace() { return java.util.Optional.ofNullable(namespace); }

  /** @return the page's or conversation's key, 1 to 256 characters, unique within a namespace; empty when unset */
  public java.util.Optional<String> getKey() { return java.util.Optional.ofNullable(key); }

  /** @return who can read the thread and post in it (default {@code public}); empty when unset */
  public java.util.Optional<DiscussionThreadVisibility> getVisibility() { return java.util.Optional.ofNullable(visibility); }

  /** @return the author IDs that can read and post in a private thread, 1 to 100, each listed once; required for a private thread and refused for a public one; empty when unset */
  public java.util.Optional<List<String>> getMembers() { return java.util.Optional.ofNullable(members); }

  /** @return the page's title, up to 300 characters once trimmed: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getTitle() { return java.util.Optional.ofNullable(title == null ? null : title.get()); }

  /** @return the page's http or https URL, up to 2,048 characters: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getUrl() { return java.util.Optional.ofNullable(url == null ? null : url.get()); }

  /** @return the thread's own pre-moderation: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<DiscussionPremoderation> getPremoderation() { return java.util.Optional.ofNullable(premoderation == null ? null : premoderation.get()); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("title") && title != null && title.isClear())
        || (name.equals("url") && url != null && url.isClear())
        || (name.equals("premoderation") && premoderation != null && premoderation.isClear());
  }

  /** Builds {@link DiscussionThreadCreateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable String namespace;
    private @Nullable String key;
    private @Nullable DiscussionThreadVisibility visibility;
    private @Nullable List<String> members;
    private @Nullable Patch<String> title;
    private @Nullable Patch<String> url;
    private @Nullable Patch<DiscussionPremoderation> premoderation;

    private Builder() {}

    /**
     * @param value the thread namespace, 1 to 64 characters (default {@code default}); null unsets it
     * @return this builder
     */
    public Builder setNamespace(@Nullable String value) { this.namespace = value; return this; }

    /**
     * @param value the page's or conversation's key, 1 to 256 characters, unique within a namespace
     * @return this builder
     */
    public Builder setKey(@Nullable String value) { this.key = value; return this; }

    /**
     * @param value who can read the thread and post in it (default {@code public}); null unsets it
     * @return this builder
     */
    public Builder setVisibility(@Nullable DiscussionThreadVisibility value) { this.visibility = value; return this; }

    /**
     * @param value the author IDs that can read and post in a private thread, 1 to 100, each listed once; required for a private thread and refused for a public one; null unsets it
     * @return this builder
     */
    public Builder setMembers(@Nullable List<String> value) { this.members = value == null ? null : Collections.unmodifiableList(new ArrayList<>(value)); return this; }

    /**
     * @param value the page's title, up to 300 characters once trimmed; null unsets it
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
     * @param value the page's http or https URL, up to 2,048 characters; null unsets it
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
     * @param value the thread's own pre-moderation; null unsets it
     * @return this builder
     */
    public Builder setPremoderation(@Nullable DiscussionPremoderation value) { this.premoderation = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for premoderation: the thread follows the project's.
     *
     * @return this builder
     */
    public Builder clearPremoderation() { this.premoderation = Patch.clear(); return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public DiscussionThreadCreateParams build() { return checkRequired(new DiscussionThreadCreateParams(this)); }
  }
}
