package com.calmlens.params;

import com.calmlens.internal.Required;
import com.calmlens.models.MetadataFieldIcon;
import com.calmlens.models.MetadataFieldType;
import java.util.List;
import org.jspecify.annotations.Nullable;

/** Options for {@code metadataFields().create}. */
public final class MetadataFieldCreateParams extends ApiParams {
  private final @Nullable Integer revision;
  @Required private final @Nullable String id;
  @Required private final @Nullable String title;
  private final @Nullable String description;
  @Required private final @Nullable MetadataFieldType type;
  private final @Nullable List<String> allowedValues;
  private final @Nullable MetadataFieldIcon icon;
  private final @Nullable String color;

  private MetadataFieldCreateParams(Builder builder) {
    super(builder);
    this.revision = builder.revision;
    this.id = builder.id;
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

  /** @return the field ID; empty when unset */
  public java.util.Optional<String> getId() { return java.util.Optional.ofNullable(id); }

  /** @return the title; empty when unset */
  public java.util.Optional<String> getTitle() { return java.util.Optional.ofNullable(title); }

  /** @return the description; empty when unset */
  public java.util.Optional<String> getDescription() { return java.util.Optional.ofNullable(description); }

  /** @return the value type; empty when unset */
  public java.util.Optional<MetadataFieldType> getType() { return java.util.Optional.ofNullable(type); }

  /** @return the values a {@code select} field takes, in display order; only {@code select} fields take it; empty when unset */
  public java.util.Optional<List<String>> getAllowedValues() { return java.util.Optional.ofNullable(allowedValues); }

  /** @return the icon (defaults to {@code tag}); empty when unset */
  public java.util.Optional<MetadataFieldIcon> getIcon() { return java.util.Optional.ofNullable(icon); }

  /** @return the colour, such as {@code #1d4ed8} (defaults to {@code #64748b}); empty when unset */
  public java.util.Optional<String> getColor() { return java.util.Optional.ofNullable(color); }

  /** Builds {@link MetadataFieldCreateParams}. */
  public static final class Builder extends ApiParams.Builder<Builder> {
    private @Nullable Integer revision;
    private @Nullable String id;
    private @Nullable String title;
    private @Nullable String description;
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
     * @param value the field ID
     * @return this builder
     */
    public Builder setId(@Nullable String value) { this.id = value; return this; }

    /**
     * @param value the title
     * @return this builder
     */
    public Builder setTitle(@Nullable String value) { this.title = value; return this; }

    /**
     * @param value the description; null unsets it
     * @return this builder
     */
    public Builder setDescription(@Nullable String value) { this.description = value; return this; }

    /**
     * @param value the value type
     * @return this builder
     */
    public Builder setType(@Nullable MetadataFieldType value) { this.type = value; return this; }

    /**
     * @param value the values a {@code select} field takes, in display order; only {@code select} fields take it; null unsets it
     * @return this builder
     */
    public Builder setAllowedValues(@Nullable List<String> value) { this.allowedValues = value == null ? null : java.util.Collections.unmodifiableList(new java.util.ArrayList<>(value)); return this; }

    /**
     * @param value the icon (defaults to {@code tag}); null unsets it
     * @return this builder
     */
    public Builder setIcon(@Nullable MetadataFieldIcon value) { this.icon = value; return this; }

    /**
     * @param value the colour, such as {@code #1d4ed8} (defaults to {@code #64748b}); null unsets it
     * @return this builder
     */
    public Builder setColor(@Nullable String value) { this.color = value; return this; }

    /**
     * @return the params
     * @throws com.calmlens.exception.InvalidArgumentException when a required option is unset
     */
    public MetadataFieldCreateParams build() { return checkRequired(new MetadataFieldCreateParams(this)); }
  }
}
