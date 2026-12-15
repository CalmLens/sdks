package com.calmlens.models;

import com.google.gson.TypeAdapter;
import com.google.gson.annotations.JsonAdapter;
import com.google.gson.stream.JsonReader;
import com.google.gson.stream.JsonToken;
import com.google.gson.stream.JsonWriter;
import java.io.IOException;
import java.util.Objects;

/** A corner radius: pixels, or {@link #max()} for a circular or pill mask. */
@JsonAdapter(ImageRadius.Adapter.class)
public final class ImageRadius {
  private final Integer pixels;
  private final String mode;

  private ImageRadius(Integer pixels, String mode) { this.pixels = pixels; this.mode = mode; }

  /**
   * @param pixels corner radius in pixels
   * @return a fixed pixel radius
   */
  public static ImageRadius of(int pixels) { return new ImageRadius(pixels, null); }

  /** @return {@code max}: circular or pill mask using half the shorter side */
  public static ImageRadius max() { return new ImageRadius(null, "max"); }

  /** @return the pixel radius, or null for a named mode */
  public Integer pixels() { return pixels; }
  /** @return the mode ({@code max}), or null for pixels */
  public String mode() { return mode; }

  @Override public boolean equals(Object other) {
    return other instanceof ImageRadius r && Objects.equals(r.pixels, pixels) && Objects.equals(r.mode, mode);
  }
  @Override public int hashCode() { return Objects.hash(pixels, mode); }
  @Override public String toString() { return mode != null ? mode : String.valueOf(pixels); }

  static final class Adapter extends TypeAdapter<ImageRadius> {
    @Override public void write(JsonWriter out, ImageRadius value) throws IOException {
      if (value == null) out.nullValue();
      else if (value.mode != null) out.value(value.mode);
      else out.value(value.pixels);
    }

    @Override public ImageRadius read(JsonReader in) throws IOException {
      if (in.peek() == JsonToken.NULL) { in.nextNull(); return null; }
      if (in.peek() == JsonToken.STRING) return new ImageRadius(null, in.nextString());
      return of(in.nextInt());
    }
  }
}
