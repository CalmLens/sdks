package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.models.DiscussionPremoderation;
import com.calmlens.models.DiscussionThreadStatus;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Options for {@code threads().update}; unset options keep their value. */
public final class DiscussionThreadUpdateParams extends ApiParams {
  private final @Nullable DiscussionThreadStatus status;
  private final @Nullable Patch<DiscussionPremoderation> premoderation;
  private final @Nullable Patch<String> title;
  private final @Nullable Patch<String> url;
  private final @Nullable List<String> members;
  private final @Nullable Integer revision;

  private DiscussionThreadUpdateParams(Builder builder) {
    super(builder);
    this.status = builder.status;
    this.premoderation = builder.premoderation;
    this.title = builder.title;
    this.url = builder.url;
    this.members = builder.members;
    this.revision = builder.revision;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return {@code closed} closes the thread to new posts; {@code open} reopens it; empty when unset */
  public java.util.Optional<DiscussionThreadStatus> getStatus() { return java.util.Optional.ofNullable(status); }

  /** @return the thread's own pre-moderation: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<DiscussionPremoderation> getPremoderation() { return java.util.Optional.ofNullable(premoderation == null ? null : premoderation.get()); }

  /** @return the page's title, up to 300 characters once trimmed: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getTitle() { return java.util.Optional.ofNullable(title == null ? null : title.get()); }

  /** @return the page's http or https URL, up to 2,048 characters: empty when unset or cleared; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getUrl() { return java.util.Optional.ofNullable(url == null ? null : url.get()); }

  /** @return the author IDs that replace a private thread's members; empty when unset */
  public java.util.Optional<List<String>> getMembers() { return java.util.Optional.ofNullable(members); }

  /** @return the thread's {@code revision} you last read; empty when unset */
  public java.util.Optional<Integer> getRevision() { return java.util.Optional.ofNullable(revision); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("premoderation") && premoderation != null && premoderation.isClear())
        || (name.equals("title") && title != null && title.isClear())
        || (name.equals("url") && url != null && url.isClear());
  }

  /** Builds {@link DiscussionThreadUpdateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable DiscussionThreadStatus status;
    private @Nullable Patch<DiscussionPremoderation> premoderation;
    private @Nullable Patch<String> title;
    private @Nullable Patch<String> url;
    private @Nullable List<String> members;
    private @Nullable Integer revision;

    private Builder() {}

    /**
     * @param value {@code closed} closes the thread to new posts; {@code open} reopens it; null unsets it
     * @return this builder
     */
    public Builder setStatus(@Nullable DiscussionThreadStatus value) { this.status = value; return this; }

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
     * @param value the author IDs that replace a private thread's members, up to 100, each listed once; an empty list leaves nobody who can read it or post in it but your server; a public thread refuses them with {@code thread/not-private}; null unsets it
     * @return this builder
     */
    public Builder setMembers(@Nullable List<String> value) { this.members = value == null ? null : Collections.unmodifiableList(new ArrayList<>(value)); return this; }

    /**
     * @param value the thread's {@code revision} you last read, so the update is refused with {@code thread/changed} if the thread changed since; null unsets it
     * @return this builder
     */
    public Builder setRevision(@Nullable Integer value) { this.revision = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public DiscussionThreadUpdateParams build() { return checkRequired(new DiscussionThreadUpdateParams(this)); }
  }
}
