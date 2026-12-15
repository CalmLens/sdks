package com.calmlens.models;

import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.TypeAdapter;
import com.google.gson.annotations.JsonAdapter;
import com.google.gson.stream.JsonReader;
import com.google.gson.stream.JsonToken;
import com.google.gson.stream.JsonWriter;
import java.io.IOException;
import java.util.Objects;

/** Generates a contact-sheet thumbnail sprite PNG of a video preview. */
@JsonAdapter(Sprite.Adapter.class)
public final class Sprite {
  private final Boolean enabled;
  private final Integer columns;
  private final Integer rows;
  private final Integer width;
  private final Double interval;

  private Sprite(Boolean enabled, Integer columns, Integer rows, Integer width, Double interval) {
    this.enabled = enabled;
    this.columns = columns;
    this.rows = rows;
    this.width = width;
    this.interval = interval;
  }

  /**
   * @param enabled whether to generate a default 5x5 sprite grid
   * @return {@code true} or {@code false} on the wire
   */
  public static Sprite enabled(boolean enabled) { return new Sprite(enabled, null, null, null, null); }

  /**
   * @param columns number of columns, or null
   * @param rows number of rows, or null
   * @param width tile width in pixels, or null
   * @param interval seconds between thumbnails, or null
   * @return sprite grid settings
   */
  public static Sprite options(Integer columns, Integer rows, Integer width, Double interval) {
    return new Sprite(null, columns, rows, width, interval);
  }

  /** @return the on/off value, or null when layout options are given */
  public Boolean enabled() { return enabled; }
  /** @return number of columns, or null */
  public Integer columns() { return columns; }
  /** @return number of rows, or null */
  public Integer rows() { return rows; }
  /** @return tile width in pixels, or null */
  public Integer width() { return width; }
  /** @return seconds between thumbnails, or null */
  public Double interval() { return interval; }

  @Override public boolean equals(Object other) {
    return other instanceof Sprite s && Objects.equals(s.enabled, enabled)
        && Objects.equals(s.columns, columns) && Objects.equals(s.rows, rows)
        && Objects.equals(s.width, width) && Objects.equals(s.interval, interval);
  }
  @Override public int hashCode() { return Objects.hash(enabled, columns, rows, width, interval); }
  @Override public String toString() {
    return enabled != null ? enabled.toString() : "{columns=" + columns + ", rows=" + rows + ", width=" + width + ", interval=" + interval + "}";
  }

  static final class Adapter extends TypeAdapter<Sprite> {
    @Override public void write(JsonWriter out, Sprite value) throws IOException {
      if (value == null) { out.nullValue(); return; }
      if (value.enabled != null) { out.value(value.enabled); return; }
      out.beginObject();
      if (value.columns != null) out.name("columns").value(value.columns);
      if (value.rows != null) out.name("rows").value(value.rows);
      if (value.width != null) out.name("width").value(value.width);
      if (value.interval != null) out.name("interval").value(value.interval);
      out.endObject();
    }

    @Override public Sprite read(JsonReader in) throws IOException {
      if (in.peek() == JsonToken.NULL) { in.nextNull(); return null; }
      if (in.peek() == JsonToken.BOOLEAN) return enabled(in.nextBoolean());
      JsonObject object = JsonParser.parseReader(in).getAsJsonObject();
      return options(intOpt(object, "columns"), intOpt(object, "rows"), intOpt(object, "width"), doubleOpt(object, "interval"));
    }
  }

  private static Integer intOpt(JsonObject object, String name) {
    JsonElement value = object.get(name);
    return value == null || value.isJsonNull() ? null : value.getAsInt();
  }

  private static Double doubleOpt(JsonObject object, String name) {
    JsonElement value = object.get(name);
    return value == null || value.isJsonNull() ? null : value.getAsDouble();
  }
}
