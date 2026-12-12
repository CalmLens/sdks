package com.calmlens.models;

import com.google.gson.TypeAdapter;
import com.google.gson.annotations.JsonAdapter;
import com.google.gson.stream.JsonReader;
import com.google.gson.stream.JsonToken;
import com.google.gson.stream.JsonWriter;
import java.io.IOException;

/**
 * A pixel width or a browser-selected width.
 * @param pixels requested width in pixels, or null for a named mode
 * @param mode named mode, or null for a pixel width
 */
@JsonAdapter(ImageWidth.Adapter.class)
public record ImageWidth(Integer pixels, String mode) {
  /** Exactly one width representation is required. */
  public ImageWidth {
    if ((pixels == null) == (mode == null)) throw new IllegalArgumentException("width");
  }

  /** @param pixels requested width in pixels @return a fixed width */
  public static ImageWidth of(int pixels) { return new ImageWidth(pixels, null); }

  /** @return a responsive width based on browser hints */
  public static ImageWidth auto() { return new ImageWidth(null, "auto"); }

  static final class Adapter extends TypeAdapter<ImageWidth> {
    @Override public void write(JsonWriter out, ImageWidth width) throws IOException {
      if (width.mode != null) out.value(width.mode);
      else out.value(width.pixels);
    }

    @Override public ImageWidth read(JsonReader in) throws IOException {
      return in.peek() == JsonToken.STRING ? new ImageWidth(null, in.nextString()) : of(in.nextInt());
    }
  }
}
