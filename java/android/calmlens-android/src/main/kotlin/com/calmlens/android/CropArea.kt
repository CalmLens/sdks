package com.calmlens.android

import com.calmlens.models.ImageRadius
import com.calmlens.models.ImageTransformOptions
import com.calmlens.models.Trim
import com.calmlens.models.TrimEdges
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

public enum class CalmLensCropShape { RECTANGLE, CIRCLE }

/**
 * The part of an image to keep, in the image's own pixels before it's turned, and how to turn it.
 *
 * @property rotate how far to turn it clockwise, after any flip: 0, 90, 180 or 270
 * @property flip `h` mirrors it left to right
 */
public data class CalmLensImageCrop(
  val x: Double,
  val y: Double,
  val width: Double,
  val height: Double,
  val rotate: Int = 0,
  val flip: String? = null,
  val shape: CalmLensCropShape = CalmLensCropShape.RECTANGLE,
)

/** An image's size in pixels. */
public data class CalmLensImageSize(val width: Double, val height: Double) {
  public constructor(width: Int, height: Int) : this(width.toDouble(), height.toDouble())

  internal val turned: CalmLensImageSize get() = CalmLensImageSize(height, width)
}

/**
 * A crop as a CDN transform, to deliver the image cropped without uploading it again. Add a `width`
 * or a `format` as you would to any other. A circle's corners are transparent, in formats that can be.
 */
public fun cropTransform(crop: CalmLensImageCrop): ImageTransformOptions {
  val options = ImageTransformOptions().trim(Trim.edges(TrimEdges().left(crop.x).top(crop.y).width(crop.width).height(crop.height)))
  if (crop.rotate != 0) options.rotate(crop.rotate)
  if (crop.flip != null) options.flip(crop.flip)
  if (crop.shape == CalmLensCropShape.CIRCLE) options.radius(ImageRadius.max())
  return options
}

internal data class CropPoint(val x: Double, val y: Double)

/** How an image is turned: by quarter turns clockwise, then mirrored left to right. */
internal data class CropTurn(val quarters: Int = 0, val mirrored: Boolean = false) {
  /** A quarter turn clockwise of what is seen, which is the other way round in a mirror. */
  val clockwise: CropTurn get() = copy(quarters = (quarters + if (mirrored) 3 else 1) % 4)
}

/** The corners last, so one is on top where it meets an edge. */
internal enum class CropHandle(val across: Int, val down: Int) {
  N(0, -1), E(1, 0), S(0, 1), W(-1, 0), NW(-1, -1), NE(1, -1), SW(-1, 1), SE(1, 1);

  val isCorner: Boolean get() = across != 0 && down != 0
}

/** An area of an image, in its own pixels, and its arithmetic, the same as the JavaScript components'. */
internal data class CropArea(val x: Double, val y: Double, val width: Double, val height: Double) {
  val middle: CropPoint get() = CropPoint(x + width / 2, y + height / 2)

  fun contains(point: CropPoint): Boolean = point.x >= x && point.x <= x + width && point.y >= y && point.y <= y + height

  fun moved(image: CalmLensImageSize, dx: Double, dy: Double): CropArea =
    copy(x = clamp(x + dx, 0.0, image.width - width), y = clamp(y + dy, 0.0, image.height - height))

  /** The same area of the image once it's turned a quarter clockwise. */
  fun turned(image: CalmLensImageSize): CropArea = CropArea(image.height - y - height, x, height, width)

  fun mirrored(image: CalmLensImageSize): CropArea = copy(x = image.width - x - width)

  /**
   * Drags a corner to a point, keeping the opposite corner still and the ratio, if there is one. An
   * edge, which has no ratio to keep, only moves itself.
   */
  fun resized(image: CalmLensImageSize, handle: CropHandle, point: CropPoint, ratio: Double? = null): CropArea {
    val west = handle.across < 0
    val north = handle.down < 0
    val anchorX = if (west) x + width else x
    val anchorY = if (north) y + height else y
    val roomX = if (west) anchorX else image.width - anchorX
    val roomY = if (north) anchorY else image.height - anchorY
    // So it can always be picked up again.
    val minimum = max(1.0, min(image.width, image.height) / 20)
    var newWidth = if (handle.across == 0) width else clamp(if (west) anchorX - point.x else point.x - anchorX, min(minimum, roomX), roomX)
    var newHeight = if (handle.down == 0) height else clamp(if (north) anchorY - point.y else point.y - anchorY, min(minimum, roomY), roomY)
    if (ratio != null) {
      newWidth = minOf(max(newWidth, newHeight * ratio), roomX, roomY * ratio)
      newHeight = newWidth / ratio
    }
    return CropArea(if (west) anchorX - newWidth else anchorX, if (north) anchorY - newHeight else anchorY, newWidth, newHeight)
  }

  /** This area of the turned image as a crop of the image itself, in whole pixels. */
  fun toCrop(image: CalmLensImageSize, turn: CropTurn, shape: CalmLensCropShape): CalmLensImageCrop {
    val turned = if (turn.quarters % 2 == 1) image.turned else image
    val upright = turnTimes(if (turn.mirrored) mirrored(turned) else this, turned, opposite(turn.quarters)).first
    val left = round(upright.x)
    val top = round(upright.y)
    val across = max(1.0, round(upright.x + upright.width) - left)
    return CalmLensImageCrop(
      left,
      top,
      across,
      if (shape == CalmLensCropShape.CIRCLE) across else max(1.0, round(upright.y + upright.height) - top),
      (if (turn.mirrored) opposite(turn.quarters) else turn.quarters) * 90,
      if (turn.mirrored) "h" else null,
      shape,
    )
  }

  companion object {
    fun clamp(value: Double, low: Double, high: Double): Double = min(max(value, low), high)

    private fun round(value: Double): Double = floor(value + 0.5)

    /** The largest area of a ratio in the middle of the image: all of it, without a ratio. */
    fun largest(image: CalmLensImageSize, ratio: Double? = null): CropArea {
      if (ratio == null) return CropArea(0.0, 0.0, image.width, image.height)
      val width = min(image.width, image.height * ratio)
      val height = width / ratio
      return CropArea((image.width - width) / 2, (image.height - height) / 2, width, height)
    }

    /** The CDN turns an image after flipping it, and the cropper mirrors what is already turned. */
    private fun opposite(quarters: Int): Int = (4 - quarters) % 4

    private fun turnTimes(area: CropArea, size: CalmLensImageSize, times: Int): Pair<CropArea, CalmLensImageSize> =
      (0 until times).fold(area to size) { (turned, from), _ -> turned.turned(from) to from.turned }

    /** The other way: what to select, and how the image is turned, for a crop. */
    fun of(crop: CalmLensImageCrop, image: CalmLensImageSize): Triple<CropArea, CalmLensImageSize, CropTurn> {
      val quarters = Math.floorMod(crop.rotate / 90, 4)
      val mirrored = crop.flip == "h"
      val turn = CropTurn(if (mirrored) opposite(quarters) else quarters, mirrored)
      val width = clamp(crop.width, 1.0, image.width)
      val height = clamp(crop.height, 1.0, image.height)
      val upright = CropArea(clamp(crop.x, 0.0, image.width - width), clamp(crop.y, 0.0, image.height - height), width, height)
      val (area, size) = turnTimes(upright, image, turn.quarters)
      return Triple(if (mirrored) area.mirrored(size) else area, size, turn)
    }
  }
}

/** What can be selected: a shape, of any proportions unless it has a ratio. */
internal data class CropChoice(val shape: CalmLensCropShape, val label: String, val ratio: Double? = null) {
  companion object {
    fun all(shapes: List<CalmLensCropShape>, aspectRatio: Double?, messages: CalmLensMessages, image: CalmLensImageSize?): List<CropChoice> =
      shapes.ifEmpty { listOf(CalmLensCropShape.RECTANGLE) }.flatMap { shape ->
        when {
          shape == CalmLensCropShape.CIRCLE -> listOf(CropChoice(shape, messages["cropCircle"], 1.0))
          aspectRatio != null && aspectRatio > 0 -> listOf(CropChoice(shape, messages["cropRectangle"], aspectRatio))
          else -> {
            val tall = image != null && image.height > image.width
            listOf(CropChoice(shape, messages["cropFree"]), CropChoice(shape, messages["cropSquare"], 1.0)) +
              listOf(4 to 3, 16 to 9).map { (long, short) ->
                if (tall) CropChoice(shape, "$short:$long", short.toDouble() / long) else CropChoice(shape, "$long:$short", long.toDouble() / short)
              }
          }
        }
      }
  }
}

/** What a finger that went down does. */
internal sealed interface CropDrag {
  data class Resize(val handle: CropHandle) : CropDrag
  data object Move : CropDrag
  data object Pan : CropDrag
}

/**
 * Everything the cropper's controls change. Areas and points are in the turned image's own pixels,
 * and the frame and the places in it are in dp.
 */
internal data class CropState(
  val image: CalmLensImageSize,
  val choices: List<CropChoice>,
  val choice: CropChoice = choices[0],
  val turn: CropTurn = CropTurn(),
  /** The turned image's. */
  val size: CalmLensImageSize = image,
  val area: CropArea = CropArea.largest(image, choices[0].ratio),
  val zoom: Double = 1.0,
  /** The point in the middle of the frame. */
  val center: CropPoint = CropPoint(image.width / 2, image.height / 2),
  val frame: CalmLensImageSize = CalmLensImageSize(0, 0),
) {
  val crop: CalmLensImageCrop get() = area.toCrop(image, turn, choice.shape)

  /** Dp to one of the image's pixels. */
  val scale: Double
    get() {
      val width = frame.width - 2 * PADDING
      val height = frame.height - 2 * PADDING
      return if (width <= 0 || height <= 0) zoom else minOf(width / size.width, height / size.height, MAX_FIT) * zoom
    }

  /** Where the image's top left is in the frame. */
  val origin: CropPoint get() = CropPoint(frame.width / 2 - center.x * scale, frame.height / 2 - center.y * scale)

  /** The selection in the frame. */
  val selection: CropArea
    get() = CropArea(origin.x + area.x * scale, origin.y + area.y * scale, area.width * scale, area.height * scale)

  val isUnchanged: Boolean
    get() {
      val start = CropArea.largest(image, choices[0].ratio)
      return choice == choices[0] && turn == CropTurn() && zoom == 1.0 && abs(area.x - start.x) < 0.5 && abs(area.y - start.y) < 0.5 &&
        abs(area.width - start.width) < 0.5 && abs(area.height - start.height) < 0.5
    }

  /** Selects a crop, or all there is without one. */
  fun set(crop: CalmLensImageCrop?): CropState {
    if (crop == null) return reset()
    val (area, size, turn) = CropArea.of(crop, image)
    val ratio = area.width / area.height
    val fits = { next: CropChoice -> next.shape == crop.shape && (next.ratio == null || abs(next.ratio / ratio - 1) < 0.01) }
    // The one that's chosen stays, when it can.
    val chosen = choice.takeIf(fits) ?: choices.firstOrNull(fits) ?: choices[0]
    return copy(area = area, size = size, turn = turn, choice = chosen, zoom = 1.0).settled()
  }

  fun reset(): CropState = copy(turn = CropTurn(), size = image).start(choices[0])

  fun start(next: CropChoice): CropState = copy(choice = next, area = CropArea.largest(size, next.ratio), zoom = 1.0).settled()

  fun rotated(): CropState {
    val turned = size.turned
    // A ratio is of what is seen, so a turned one no longer has it
    val area = if (choice.ratio != null && choice.ratio != 1.0) CropArea.largest(turned, choice.ratio) else area.turned(size)
    return copy(area = area, size = turned, turn = turn.clockwise, zoom = 1.0).settled()
  }

  fun mirrored(): CropState = copy(
    area = area.mirrored(size),
    center = center.copy(x = size.width - center.x),
    turn = turn.copy(mirrored = !turn.mirrored),
  ).settled()

  fun fit(width: Double, height: Double): CropState = copy(frame = CalmLensImageSize(width, height)).settled()

  /** Zooms with one point of the image staying where it is in the frame: the selection's middle, unless given. */
  fun zoomed(next: Double, about: CropPoint? = null): CropState {
    val point = about ?: area.middle
    val from = if (about == null) point else center
    val changed = copy(zoom = CropArea.clamp(next, 1.0, MAX_ZOOM))
    val ratio = scale / changed.scale
    return changed.copy(center = CropPoint(point.x + (from.x - point.x) * ratio, point.y + (from.y - point.y) * ratio)).settled()
  }

  /** Moves the selection by steps, as the arrow keys do on the web. */
  fun step(across: Int, down: Int): CropState = selecting(area.moved(size, across * stepSize, down * stepSize))

  /** Makes the selection larger or smaller by steps. With a ratio, either changes both sides. */
  fun grow(across: Int, down: Int): CropState {
    val ratio = choice.ratio
    val width = area.width + (if (ratio == null || across != 0) across else down) * stepSize
    val height = if (ratio != null) width / ratio else area.height + down * stepSize
    return selecting(area.resized(size, CropHandle.SE, CropPoint(area.x + width, area.y + height), ratio))
  }

  private fun selecting(area: CropArea): CropState = copy(area = area, center = if (zoom > 1) area.middle else center).settled()

  private val stepSize: Double get() = max(1.0, max(size.width, size.height) * KEY_STEP / zoom)

  /** Keeps an image larger than the frame over it, and any other in its middle. */
  private fun settled(): CropState {
    val keep = { value: Double, side: Double, room: Double ->
      val half = (room / 2 - PADDING) / scale
      if (half * 2 >= side) side / 2 else CropArea.clamp(value, half, side - half)
    }
    return copy(center = CropPoint(keep(center.x, size.width, frame.width), keep(center.y, size.height, frame.height)))
  }

  fun pointAt(place: CropPoint): CropPoint = CropPoint((place.x - origin.x) / scale, (place.y - origin.y) / scale)

  /** What a drag from here does, if anything. */
  fun dragFrom(place: CropPoint): CropDrag? {
    val selection = selection
    val handle = CropHandle.entries.lastOrNull { (choice.ratio == null || it.isCorner) && reach(it, selection).contains(place) }
    return when {
      handle != null -> CropDrag.Resize(handle)
      selection.contains(place) && (area.width < size.width - 0.5 || area.height < size.height - 0.5) -> CropDrag.Move
      zoom > 1 -> CropDrag.Pan
      else -> null
    }
  }

  /** Where a handle is taken: mostly outside the selection, so a small one can still be moved. */
  private fun reach(handle: CropHandle, area: CropArea): CropArea {
    val along = { side: Int, start: Double, length: Double ->
      when {
        side < 0 -> start - OUTSIDE to OUTSIDE + INSIDE
        side > 0 -> start + length - INSIDE to OUTSIDE + INSIDE
        else -> start to length
      }
    }
    val (x, width) = along(handle.across, area.x, area.width)
    val (y, height) = along(handle.down, area.y, area.height)
    return CropArea(x, y, width, height)
  }

  /** This, dragged by so many dp. */
  fun dragged(drag: CropDrag, x: Double, y: Double): CropState {
    val dx = x / scale
    val dy = y / scale
    return when (drag) {
      is CropDrag.Resize -> {
        // By how far the finger went, so a corner doesn't jump to it.
        val point = CropPoint(
          area.x + (if (drag.handle.across > 0) area.width else 0.0) + dx,
          area.y + (if (drag.handle.down > 0) area.height else 0.0) + dy,
        )
        copy(area = area.resized(size, drag.handle, point, choice.ratio))
      }
      CropDrag.Move -> copy(area = area.moved(size, dx, dy))
      CropDrag.Pan -> copy(center = CropPoint(center.x - dx, center.y - dy))
    }.settled()
  }

  /** This, pinched from one place to another, which the fingers can move to together. */
  fun pinched(change: Double, from: CropPoint, to: CropPoint): CropState {
    val about = pointAt(from)
    val next = zoomed(zoom * change, about)
    val now = next.pointAt(to)
    return next.copy(center = CropPoint(next.center.x + about.x - now.x, next.center.y + about.y - now.y)).settled()
  }

  companion object {
    const val MAX_ZOOM: Double = 5.0
    const val ZOOM_STEP: Double = 1.25

    /** Room around the image for the handles on its edges. */
    private const val PADDING = 20.0

    /** How far a small image is enlarged to fill the frame. */
    private const val MAX_FIT = 3.0

    /** How far a step goes, as a part of the image's longer side. */
    private const val KEY_STEP = 0.02
    private const val OUTSIDE = 28.0
    private const val INSIDE = 20.0
  }
}
