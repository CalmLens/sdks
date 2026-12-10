package com.calmlens.params;

import com.calmlens.internal.Json.PatchEpochMillis;
import com.calmlens.internal.Patch;
import com.calmlens.internal.Required;
import com.calmlens.models.AuthorStatus;
import com.google.gson.annotations.JsonAdapter;
import java.time.Instant;
import org.jspecify.annotations.Nullable;

/**
 * Options for {@code authors().update}: the author's new status. {@code statusUntil} is required
 * for {@code suspended}, optional for {@code watched} and refused for {@code active} and {@code
 * banned}.
 */
public final class AuthorUpdateParams extends ApiParams {
  @Required private final @Nullable AuthorStatus status;
  @JsonAdapter(value = PatchEpochMillis.class, nullSafe = false) private final @Nullable Patch<Instant> statusUntil;
  private final @Nullable Patch<String> reason;
  private final @Nullable Integer revision;

  private AuthorUpdateParams(Builder builder) {
    super(builder);
    this.status = builder.status;
    this.statusUntil = builder.statusUntil;
    this.reason = builder.reason;
    this.revision = builder.revision;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the new status; empty when unset */
  public java.util.Optional<AuthorStatus> getStatus() { return java.util.Optional.ofNullable(status); }

  /** @return when the status ends: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<Instant> getStatusUntil() { return java.util.Optional.ofNullable(statusUntil == null ? null : statusUntil.get()); }

  /** @return why the status is set: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getReason() { return java.util.Optional.ofNullable(reason == null ? null : reason.get()); }

  /** @return the author's {@code revision} you last read; empty when unset */
  public java.util.Optional<Integer> getRevision() { return java.util.Optional.ofNullable(revision); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) {
    return (name.equals("statusUntil") && statusUntil != null && statusUntil.isClear())
        || (name.equals("reason") && reason != null && reason.isClear());
  }

  /** Builds {@link AuthorUpdateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable AuthorStatus status;
    private @Nullable Patch<Instant> statusUntil;
    private @Nullable Patch<String> reason;
    private @Nullable Integer revision;

    private Builder() {}

    /**
     * @param value the new status
     * @return this builder
     */
    public Builder setStatus(@Nullable AuthorStatus value) { this.status = value; return this; }

    /**
     * @param value when the status ends: a future time, required for {@code suspended} and optional for {@code watched}; null unsets it
     * @return this builder
     */
    public Builder setStatusUntil(@Nullable Instant value) { this.statusUntil = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for statusUntil: the status doesn't end.
     *
     * @return this builder
     */
    public Builder clearStatusUntil() { this.statusUntil = Patch.clear(); return this; }

    /**
     * @param value why the status is set, up to 500 characters once trimmed; null unsets it
     * @return this builder
     */
    public Builder setReason(@Nullable String value) { this.reason = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for reason: no reason.
     *
     * @return this builder
     */
    public Builder clearReason() { this.reason = Patch.clear(); return this; }

    /**
     * @param value the author's {@code revision} you last read, so the update is refused with {@code author/changed} if the author changed since; null unsets it
     * @return this builder
     */
    public Builder setRevision(@Nullable Integer value) { this.revision = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public AuthorUpdateParams build() { return checkRequired(new AuthorUpdateParams(this)); }
  }
}
