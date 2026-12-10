package com.calmlens.models;

import com.calmlens.internal.Json;

/**
 * A layer drawn over the image, one of {@link ImageTransformOptions#overlays(java.util.List)}: an
 * image asset ({@link #asset(String)}), such as a watermark, or text ({@link #text(String)}).
 */
public final class Overlay {
  private String asset;
  private String text;
  private String font;
  private Boolean bold;
  private Integer size;
  private String color;
  private String background;
  private String gravity;
  private Integer x;
  private Integer y;
  private Double scale;
  private Double opacity;
  private Boolean tile;

  /** A layer with nothing set; give an asset or text, then the rest. */
  public Overlay() {}

  /** @param value The ID of an image asset of the same project to draw, such as a logo. It must be public and allowed by moderation. Give {@code asset} or {@code text}. @return this layer */
  public Overlay asset(String value) { asset = value; return this; }
  /** @return The ID of an image asset of the same project to draw, such as a logo. It must be public and allowed by moderation. Give {@code asset} or {@code text}. */
  public String asset() { return asset; }
  /** @param value Text to draw, on one line, up to 100 characters: Latin letters, digits, spaces and common punctuation and symbols. @return this layer */
  public Overlay text(String value) { text = value; return this; }
  /** @return Text to draw, on one line, up to 100 characters: Latin letters, digits, spaces and common punctuation and symbols. */
  public String text() { return text; }
  /** @param value The text's font: {@code sans}, {@code serif} or {@code mono}; {@code sans} if unset. @return this layer */
  public Overlay font(String value) { font = value; return this; }
  /** @return The text's font: {@code sans}, {@code serif} or {@code mono}; {@code sans} if unset. */
  public String font() { return font; }
  /** @param value Draws the text in bold. @return this layer */
  public Overlay bold(Boolean value) { bold = value; return this; }
  /** @return Draws the text in bold. */
  public Boolean bold() { return bold; }
  /** @param value The text's size in pixels, 4 to 400, before {@code dpr}: 32 if unset. @return this layer */
  public Overlay size(Integer value) { size = value; return this; }
  /** @return The text's size in pixels, 4 to 400, before {@code dpr}: 32 if unset. */
  public Integer size() { return size; }
  /** @param value The text colour, such as {@code #ffffff}: white if unset. @return this layer */
  public Overlay color(String value) { color = value; return this; }
  /** @return The text colour, such as {@code #ffffff}: white if unset. */
  public String color() { return color; }
  /** @param value Draws a box of this colour, such as {@code #00000080}, behind the text. @return this layer */
  public Overlay background(String value) { background = value; return this; }
  /** @return Draws a box of this colour, such as {@code #00000080}, behind the text. */
  public String background() { return background; }
  /** @param value Where the layer is placed: {@code center}, {@code top}, {@code bottom}, {@code left}, {@code right}, {@code top-left}, {@code top-right}, {@code bottom-left} or {@code bottom-right}; {@code center} if unset. @return this layer */
  public Overlay gravity(String value) { gravity = value; return this; }
  /** @return Where the layer is placed: {@code center}, {@code top}, {@code bottom}, {@code left}, {@code right}, {@code top-left}, {@code top-right}, {@code bottom-left} or {@code bottom-right}; {@code center} if unset. */
  public String gravity() { return gravity; }
  /** @param value Pixels to move the layer from its edge towards the middle, before {@code dpr}; from the centre, to the right. @return this layer */
  public Overlay x(Integer value) { x = value; return this; }
  /** @return Pixels to move the layer from its edge towards the middle, before {@code dpr}; from the centre, to the right. */
  public Integer x() { return x; }
  /** @param value Pixels to move the layer from its edge towards the middle, before {@code dpr}; from the centre, down. @return this layer */
  public Overlay y(Integer value) { y = value; return this; }
  /** @return Pixels to move the layer from its edge towards the middle, before {@code dpr}; from the centre, down. */
  public Integer y() { return y; }
  /** @param value An image layer's width as a fraction of the image's width, 0.01 to 1: 0.25 if unset. @return this layer */
  public Overlay scale(Double value) { scale = value; return this; }
  /** @return An image layer's width as a fraction of the image's width, 0.01 to 1: 0.25 if unset. */
  public Double scale() { return scale; }
  /** @param value The layer's opacity, 0 to 1: 1 if unset. @return this layer */
  public Overlay opacity(Double value) { opacity = value; return this; }
  /** @return The layer's opacity, 0 to 1: 1 if unset. */
  public Double opacity() { return opacity; }
  /** @param value Repeats the layer across the whole image, from its position. @return this layer */
  public Overlay tile(Boolean value) { tile = value; return this; }
  /** @return Repeats the layer across the whole image, from its position. */
  public Boolean tile() { return tile; }

  @Override public boolean equals(Object other) {
    return other instanceof Overlay o && Json.GSON.toJsonTree(o).equals(Json.GSON.toJsonTree(this));
  }
  @Override public int hashCode() { return Json.GSON.toJsonTree(this).hashCode(); }
  @Override public String toString() { return Json.GSON.toJsonTree(this).toString(); }
}
