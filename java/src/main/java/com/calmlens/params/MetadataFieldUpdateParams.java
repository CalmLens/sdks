package com.calmlens.params;

import com.calmlens.internal.Patch;
import com.calmlens.models.MetadataFieldIcon;
import com.calmlens.models.MetadataFieldType;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Options for {@code metadataFields().update}. */
public final class MetadataFieldUpdateParams extends ApiParams {
  private final @Nullable Integer revision;
  private final @Nullable String title;
  private final @Nullable Patch<String> description;
  private final @Nullable MetadataFieldType type;
  private final @Nullable List<String> allowedValues;
  private final @Nullable MetadataFieldIcon icon;
  private final @Nullable String color;

  private MetadataFieldUpdateParams(Builder builder) {
    super(builder);
    this.revision = builder.revision;
    this.title = builder.title;
    this.description = builder.description;
    this.type = builder.type;
    this.allowedValues = builder.allowedValues;
    this.icon = builder.icon;
    this.color = builder.color;
  }

  /** @return a builder with nothing set */
  public static Builder builder() { return new Builder(); }

  /** @return the revision you read, so a concurrent edit is refused; empty when unset */
  public java.util.Optional<Integer> getRevision() { return java.util.Optional.ofNullable(revision); }

  /** @return the title; empty when unset */
  public java.util.Optional<String> getTitle() { return java.util.Optional.ofNullable(title); }

  /** @return the description: empty when unset; a cleared option is sent as null (see {@link #isCleared(String)}) */
  public java.util.Optional<String> getDescription() { return java.util.Optional.ofNullable(description == null ? null : description.get()); }

  /** @return the value type; empty when unset */
  public java.util.Optional<MetadataFieldType> getType() { return java.util.Optional.ofNullable(type); }

  /** @return the values a {@code select} field takes, replacing the current ones; empty when unset */
  public java.util.Optional<List<String>> getAllowedValues() { return java.util.Optional.ofNullable(allowedValues); }

  /** @return the icon; empty when unset */
  public java.util.Optional<MetadataFieldIcon> getIcon() { return java.util.Optional.ofNullable(icon); }

  /** @return the colour, such as {@code #1d4ed8}; empty when unset */
  public java.util.Optional<String> getColor() { return java.util.Optional.ofNullable(color); }

  /**
   * @param name an option's API name
   * @return whether the option is cleared: sent as null
   */
  public boolean isCleared(String name) { return name.equals("description") && description != null && description.isClear(); }

  /** Builds {@link MetadataFieldUpdateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Integer revision;
    private @Nullable String title;
    private @Nullable Patch<String> description;
    private @Nullable MetadataFieldType type;
    private @Nullable List<String> allowedValues;
    private @Nullable MetadataFieldIcon icon;
    private @Nullable String color;

    private Builder() {}

    /**
     * @param value the revision you read, so a concurrent edit is refused; null unsets it
     * @return this builder
     */
    public Builder setRevision(@Nullable Integer value) { this.revision = value; return this; }

    /**
     * @param value the title; null unsets it
     * @return this builder
     */
    public Builder setTitle(@Nullable String value) { this.title = value; return this; }

    /**
     * @param value the description; null unsets it
     * @return this builder
     */
    public Builder setDescription(@Nullable String value) { this.description = value == null ? null : Patch.value(value); return this; }

    /**
     * Sends null for description, clearing it.
     *
     * @return this builder
     */
    public Builder clearDescription() { this.description = Patch.clear(); return this; }

    /**
     * @param value the value type; null unsets it
     * @return this builder
     */
    public Builder setType(@Nullable MetadataFieldType value) { this.type = value; return this; }

    /**
     * @param value the values a {@code select} field takes, replacing the current ones; null unsets it
     * @return this builder
     */
    public Builder setAllowedValues(@Nullable List<String> value) { this.allowedValues = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value the icon; null unsets it
     * @return this builder
     */
    public Builder setIcon(@Nullable MetadataFieldIcon value) { this.icon = value; return this; }

    /**
     * @param value the colour, such as {@code #1d4ed8}; null unsets it
     * @return this builder
     */
    public Builder setColor(@Nullable String value) { this.color = value; return this; }

    /** @return the params */
    public MetadataFieldUpdateParams build() { return new MetadataFieldUpdateParams(this); }
  }
}
