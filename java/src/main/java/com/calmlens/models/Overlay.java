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
  private String align;
  private Integer size;
  private String color;
  private String strokeColor;
  private Double strokeWidth;
  private Double maxWidth;
  private String background;
  private ImageRadius radius;
  private Integer rotate;
  private String gravity;
  private Integer x;
  private Integer y;
  private Double scale;
  private Double opacity;
  private String blend;
  private Boolean tile;
  private Integer gap;
  private Integer width;
  private Double start;
  private Double end;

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
  /** @param value Blend mode for compositing the layer: {@code normal} if unset. @return this layer */
  public Overlay blend(String value) { blend = value; return this; }
  /** @return Blend mode for compositing the layer: {@code normal} if unset. */
  public String blend() { return blend; }
  /** @param value Repeats the layer across the whole image, from its position. @return this layer */
  public Overlay tile(Boolean value) { tile = value; return this; }
  /** @return Repeats the layer across the whole image, from its position. */
  public Boolean tile() { return tile; }
  /** @param value Alignment for multi-line text overlays: {@code left}, {@code center} or {@code right}; {@code left} if unset. @return this layer */
  public Overlay align(String value) { align = value; return this; }
  /** @return Alignment for multi-line text overlays. */
  public String align() { return align; }
  /** @param value Outline colour around overlay text. @return this layer */
  public Overlay strokeColor(String value) { strokeColor = value; return this; }
  /** @return Outline colour around overlay text. */
  public String strokeColor() { return strokeColor; }
  /** @param value Outline width in pixels around overlay text, before {@code dpr}. @return this layer */
  public Overlay strokeWidth(Double value) { strokeWidth = value; return this; }
  /** @return Outline width in pixels around overlay text, before {@code dpr}. */
  public Double strokeWidth() { return strokeWidth; }
  /** @param value The most of the image's width the text takes, 0.05 to 1: longer lines wrap between words. @return this layer */
  public Overlay maxWidth(Double value) { maxWidth = value; return this; }
  /** @return The most of the image's width the text takes, 0.05 to 1. */
  public Double maxWidth() { return maxWidth; }
  /** @param value Corner radius in pixels for an image layer or text background box, before {@code dpr}, or {@code max}. @return this layer */
  public Overlay radius(ImageRadius value) { radius = value; return this; }
  /** @param pixels corner radius in pixels @return this layer */
  public Overlay radius(int pixels) { return radius(ImageRadius.of(pixels)); }
  /** @return Corner radius for an image layer or text background box. */
  public ImageRadius radius() { return radius; }
  /** @param value Clockwise rotation angle in degrees around the layer's centre. @return this layer */
  public Overlay rotate(Integer value) { rotate = value; return this; }
  /** @return Clockwise rotation angle in degrees around the layer's centre. */
  public Integer rotate() { return rotate; }
  /** @param value Pixels of space between repeated tiles, before {@code dpr}: 0 if unset. @return this layer */
  public Overlay gap(Integer value) { gap = value; return this; }
  /** @return Pixels of space between repeated tiles, before {@code dpr}. */
  public Integer gap() { return gap; }
  /** @param value An image layer's width in pixels, before {@code dpr}, up to the image's own width. Replaces {@code scale}. @return this layer */
  public Overlay width(Integer value) { width = value; return this; }
  /** @return An image layer's width in pixels, before {@code dpr}, up to the image's own width. Replaces {@code scale}. */
  public Integer width() { return width; }
  /** @param value Seconds into a delivered video or animated GIF at which the layer appears, after {@code time} and {@code speed} apply: 0 if unset. Videos only. @return this layer */
  public Overlay start(Double value) { start = value; return this; }
  /** @return Seconds into a delivered video or animated GIF at which the layer appears, after {@code time} and {@code speed} apply: 0 if unset. */
  public Double start() { return start; }
  /** @param value Seconds into a delivered video or animated GIF at which the layer disappears, more than {@code start}: when the video ends if unset. Videos only. @return this layer */
  public Overlay end(Double value) { end = value; return this; }
  /** @return Seconds into a delivered video or animated GIF at which the layer disappears, more than {@code start}: when the video ends if unset. */
  public Double end() { return end; }

  @Override public boolean equals(Object other) {
    return other instanceof Overlay o && Json.GSON.toJsonTree(o).equals(Json.GSON.toJsonTree(this));
  }
  @Override public int hashCode() { return Json.GSON.toJsonTree(this).hashCode(); }
  @Override public String toString() { return Json.GSON.toJsonTree(this).toString(); }
}
