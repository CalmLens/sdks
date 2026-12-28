package com.calmlens.models;

import com.calmlens.internal.Required;
import java.util.List;
import java.util.Optional;

/**
 * A metadata field definition.
 */
public final class MetadataField extends CalmLensObject {
  @Required private String id;
  @Required private String title;
  private String description;
  @Required private MetadataFieldType type;
  private List<String> allowedValues;
  @Required private MetadataFieldIcon icon;
  @Required private String color;

  private MetadataField() {}

  /** @return field identifier */
  public String getId() { return required(id, "id"); }

  /** @return display title */
  public String getTitle() { return required(title, "title"); }

  /** @return what the field holds; empty when the API sends none */
  public Optional<String> getDescription() { return Optional.ofNullable(description); }

  /** @return {@code string}, {@code number}, {@code boolean}, {@code date}, {@code url} or {@code select} */
  public MetadataFieldType getType() { return required(type, "type"); }

  /** @return the values a {@code select} field takes, in display order; empty for other types */
  public Optional<List<String>> getAllowedValues() { return Optional.ofNullable(allowedValues); }

  /** @return {@code folder}, {@code hash}, {@code layers}, {@code link}, {@code photo}, {@code tag} or {@code user} */
  public MetadataFieldIcon getIcon() { return required(icon, "icon"); }

  /** @return display color, such as {@code #2563eb} */
  public String getColor() { return required(color, "color"); }

}
