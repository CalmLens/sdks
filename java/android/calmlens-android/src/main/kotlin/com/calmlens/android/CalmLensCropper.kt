package com.calmlens.android

import android.content.Context
import android.net.Uri
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.clipPath
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import java.io.IOException
import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

private class LoadedCrop(val image: ImageBitmap, val size: CalmLensImageSize)

/**
 * Chooses what part of an image to keep: drag the corners and edges, pinch to zoom, and turn or
 * mirror it. It doesn't change the image. [cropTransform] makes a CDN transform of the crop:
 *
 * ```kotlin
 * CalmLensCropper(src = url, value = crop, onChange = { crop = it })
 * ```
 *
 * @param src the image, on the web or the device
 * @param imageSize the image's full size, when [src] is a smaller copy of it, so crops are in its own
 *   pixels. Give it with an image loader of your own that signs its requests too
 * @param value the crop to show. Without one, it starts with as much of the image as it can keep
 * @param aspectRatio the only width over height to offer for a rectangle
 * @param shapes the shapes to offer, the first already chosen
 * @param label names the cropper for TalkBack
 * @param onChange the crop changed, while it's dragged too
 */
@Composable
public fun CalmLensCropper(
  src: String,
  modifier: Modifier = Modifier,
  imageSize: CalmLensImageSize? = null,
  value: CalmLensImageCrop? = null,
  aspectRatio: Double? = null,
  shapes: List<CalmLensCropShape> = listOf(CalmLensCropShape.RECTANGLE),
  label: String? = null,
  disabled: Boolean = false,
  messages: CalmLensMessages = CalmLensMessages.uploader,
  onChange: (CalmLensImageCrop) -> Unit = {},
): Unit {
  val style = LocalCalmLensStyle.current
  val context = LocalContext.current.applicationContext
  val loader = LocalCalmLensImageLoader.current
  var loaded by remember(src) { mutableStateOf<LoadedCrop?>(null) }
  var failed by remember(src) { mutableStateOf(false) }
  var state by remember(src) { mutableStateOf<CropState?>(null) }
  // Crops the app was told of and hasn't passed back yet: it can be a few behind a drag.
  val sent = remember(src) { mutableSetOf<CalmLensImageCrop>() }
  LaunchedEffect(src) {
    loaded = safeMediaUrl(src)?.let { loadCropImage(context, it, loader, imageSize) }
    failed = loaded == null
  }
  val size = (imageSize ?: loaded?.size)?.takeIf { it.width > 0 && it.height > 0 }
  val choices = CropChoice.all(shapes, aspectRatio, messages, size)
  LaunchedEffect(loaded, size, choices) {
    if (loaded != null && size != null) state = CropState(size, choices).set(state?.crop ?: value)
  }
  LaunchedEffect(value) {
    val current = state ?: return@LaunchedEffect
    if (value == current.crop) sent.clear() else if (value == null || value !in sent) state = current.set(value)
  }

  if (failed || safeMediaUrl(src) == null) {
    val shape = RoundedCornerShape(style.cornerRadius())
    Text(
      messages["cropFailed"],
      modifier.fillMaxWidth().background(style.surfaceColor(), shape).border(1.dp, style.borderColor(), shape)
        .padding(horizontal = 24.dp, vertical = 40.dp).testTag("calmlens.cropper.failed").semantics { liveRegion = LiveRegionMode.Polite },
      color = style.mutedColor(),
      textAlign = TextAlign.Center,
    )
    return
  }

  fun change(next: CropState) {
    val before = state?.crop
    if (disabled || before == null) return
    state = next
    val crop = next.crop
    if (crop == before) return
    sent += crop
    onChange(crop)
  }

  BoxWithConstraints(modifier.fillMaxWidth().testTag("calmlens.cropper").semantics { contentDescription = label ?: messages["cropTitle"] }) {
    val wide = maxWidth >= 640.dp
    val fills = constraints.hasFixedHeight
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
      // It fills a height it's given.
      Box(if (fills) Modifier.weight(1f) else Modifier.height(360.dp)) {
        CropFrame(loaded?.image, state, disabled, messages, ::change)
      }
      CropTools(state, choices, wide, disabled || state == null, messages, ::change)
    }
  }
}

/** How fingers move over the frame. */
private class CropTouches(val state: () -> CropState?, val changed: (CropState) -> Unit, val dragging: (Boolean) -> Unit)

@Composable
private fun CropFrame(image: ImageBitmap?, state: CropState?, disabled: Boolean, messages: CalmLensMessages, change: (CropState) -> Unit) {
  var dragging by remember { mutableStateOf(false) }
  var focused by remember { mutableStateOf(false) }
  // The image isn't the other way round in a language that is.
  CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
    BoxWithConstraints(
      // Dark in every theme, as photos are judged against it.
      Modifier.fillMaxSize().clip(RoundedCornerShape(LocalCalmLensStyle.current.cornerRadius())).background(Color(0xFF18181B)),
    ) {
      val shown = state?.fit(maxWidth.value.toDouble(), maxHeight.value.toDouble())
      if (shown == null || image == null) return@BoxWithConstraints
      val touches by rememberUpdatedState(CropTouches({ shown }, change) { dragging = it })
      Canvas(Modifier.fillMaxSize().then(if (disabled) Modifier else Modifier.cropTouches { touches }).testTag("calmlens.cropper.frame")) {
        drawPicture(image, shown)
        drawSelection(shown, handles = !disabled, grid = dragging || focused)
      }
      if (dragging) {
        Text(
          "${shown.area.width.roundToInt()} × ${shown.area.height.roundToInt()}",
          Modifier.align(Alignment.BottomCenter).padding(bottom = 8.dp).background(Color.Black.copy(alpha = 0.75f), RoundedCornerShape(6.dp))
            .padding(horizontal = 8.dp, vertical = 3.dp).clearAndSetSemantics {},
          color = Color.White,
          style = MaterialTheme.typography.bodySmall,
        )
      }
      val area = shown.selection
      val left = area.x.coerceIn(0.0, shown.frame.width)
      val top = area.y.coerceIn(0.0, shown.frame.height)
      val right = (area.x + area.width).coerceIn(left, shown.frame.width)
      val bottom = (area.y + area.height).coerceIn(top, shown.frame.height)
      val position = messages.format(
        "cropPosition", "width" to shown.area.width.roundToInt(), "height" to shown.area.height.roundToInt(), "x" to shown.area.x.roundToInt(),
        "y" to shown.area.y.roundToInt(),
      )
      // What TalkBack and a keyboard move and resize.
      Spacer(
        Modifier.offset(left.dp, top.dp).size((right - left).dp, (bottom - top).dp)
          .onFocusChanged { focused = it.isFocused }
          .onKeyEvent { event ->
            val (across, down) = when (event.key) {
              Key.DirectionLeft -> -1 to 0
              Key.DirectionRight -> 1 to 0
              Key.DirectionUp -> 0 to -1
              Key.DirectionDown -> 0 to 1
              else -> return@onKeyEvent false
            }
            if (disabled) return@onKeyEvent false
            if (event.type == KeyEventType.KeyDown) change(if (event.isShiftPressed) shown.grow(across, down) else shown.step(across, down))
            true
          }
          .focusable(!disabled)
          .semantics {
            contentDescription = messages["cropArea"]
            stateDescription = position
            if (disabled) disabled()
            else customActions = CropStep.entries.filter { it.fits(shown) }.map { step ->
              CustomAccessibilityAction(messages[step.message]) {
                change(step.apply(shown))
                true
              }
            }
          }
          .testTag("calmlens.cropper.area"),
      )
    }
  }
}

/** A way to change the selection without dragging. */
internal enum class CropStep(val message: String, private val withRatio: Boolean?, val apply: (CropState) -> CropState) {
  LEFT("cropMoveLeft", null, { it.step(-1, 0) }),
  RIGHT("cropMoveRight", null, { it.step(1, 0) }),
  UP("cropMoveUp", null, { it.step(0, -1) }),
  DOWN("cropMoveDown", null, { it.step(0, 1) }),
  LARGER("cropLarger", true, { it.grow(1, 0) }),
  SMALLER("cropSmaller", true, { it.grow(-1, 0) }),
  WIDER("cropWider", false, { it.grow(1, 0) }),
  NARROWER("cropNarrower", false, { it.grow(-1, 0) }),
  TALLER("cropTaller", false, { it.grow(0, 1) }),
  SHORTER("cropShorter", false, { it.grow(0, -1) });

  fun fits(state: CropState): Boolean = withRatio == null || withRatio == (state.choice.ratio != null)
}

/** One finger drags and two zoom. A finger with nothing to drag scrolls what the cropper is in. */
private fun Modifier.cropTouches(touches: () -> CropTouches): Modifier = pointerInput(Unit) {
  fun place(offset: Offset) = CropPoint(offset.x / density.toDouble(), offset.y / density.toDouble())
  fun middle(places: List<CropPoint>) = CropPoint((places[0].x + places[1].x) / 2, (places[0].y + places[1].y) / 2)
  fun distance(places: List<CropPoint>) = max(1.0, hypot(places[1].x - places[0].x, places[1].y - places[0].y))
  awaitEachGesture {
    val first = awaitFirstDown()
    var fingers = listOf(first.id)
    var began = touches().state() ?: return@awaitEachGesture
    var places = listOf(place(first.position))
    var drag = began.dragFrom(places[0])
    if (drag != null) first.consume()
    touches().dragging(drag != null)
    try {
      do {
        val event = awaitPointerEvent()
        val pressed = event.changes.filter { it.pressed }
        val now = (pressed.filter { it.id in fingers } + pressed.filter { it.id !in fingers }).take(2)
        val at = now.map { place(it.position) }
        if (now.map { it.id } != fingers) {
          // A finger that is left after a pinch does nothing.
          val pinches = now.size == 2 && now.none { it.isConsumed }
          fingers = now.map { it.id }
          began = touches().state() ?: break
          places = if (pinches) at else emptyList()
          drag = null
          touches().dragging(false)
        } else if (places.size == 2 && at.size == 2) {
          touches().changed(began.pinched(distance(at) / distance(places), middle(places), middle(at)))
        } else {
          drag?.let { touches().changed(began.dragged(it, at[0].x - places[0].x, at[0].y - places[0].y)) }
        }
        if (drag != null || places.size == 2) event.changes.forEach { it.consume() }
      } while (event.changes.any { it.pressed })
    } finally {
      touches().dragging(false)
    }
  }
}

private fun DrawScope.drawPicture(image: ImageBitmap, state: CropState) {
  val width = (state.size.width * state.scale).toFloat() * density
  val height = (state.size.height * state.scale).toFloat() * density
  val left = state.origin.x.toFloat() * density
  val top = state.origin.y.toFloat() * density
  // What shows through a transparent image.
  clipRect(max(0f, left), max(0f, top), minOf(size.width, left + width), minOf(size.height, top + height)) {
    drawRect(Color.White)
    val side = 8.dp.toPx()
    for (row in floor(max(0f, -top) / side).toInt()..ceil((size.height - top) / side).toInt()) {
      for (column in floor(max(0f, -left) / side).toInt()..ceil((size.width - left) / side).toInt()) {
        if ((row + column) % 2 == 0) drawRect(Color(0xFFD4D4D4), Offset(left + column * side, top + row * side), Size(side, side))
      }
    }
  }
  val sideways = state.turn.quarters % 2 == 1
  val across = if (sideways) height else width
  val down = if (sideways) width else height
  withTransform({
    translate(left + width / 2, top + height / 2)
    scale(if (state.turn.mirrored) -1f else 1f, 1f, Offset.Zero)
    rotate(state.turn.quarters * 90f, Offset.Zero)
  }) {
    drawImage(
      image,
      dstOffset = IntOffset((-across / 2).roundToInt(), (-down / 2).roundToInt()),
      dstSize = IntSize(across.roundToInt(), down.roundToInt()),
      filterQuality = FilterQuality.Medium,
    )
  }
}

/** The selection's outline, handles and thirds, with what's left out dimmed. */
private fun DrawScope.drawSelection(state: CropState, handles: Boolean, grid: Boolean) {
  val area = state.selection.let {
    Rect(Offset(it.x.toFloat(), it.y.toFloat()) * density, Size(it.width.toFloat(), it.height.toFloat()) * density)
  }
  val round = state.choice.shape == CalmLensCropShape.CIRCLE
  val outline = Path().apply { if (round) addOval(area) else addRect(area) }
  drawPath(
    Path().apply {
      fillType = PathFillType.EvenOdd
      addRect(Rect(Offset.Zero, size))
      addPath(outline)
    },
    Color.Black.copy(alpha = 0.6f),
  )
  val hair = 1.dp.toPx()
  if (grid) {
    clipPath(outline) {
      for (part in 1..2) {
        val color = Color.White.copy(alpha = 0.6f)
        drawRect(color, Offset(area.left + area.width * part / 3, area.top), Size(hair, area.height))
        drawRect(color, Offset(area.left, area.top + area.height * part / 3), Size(area.width, hair))
      }
    }
  }
  drawPath(outline, Color.White, style = Stroke(hair))
  if (!handles) return
  val box = area.inflate(3.dp.toPx())
  val thick = 4.dp.toPx()
  val long = 20.dp.toPx()
  val bar = 24.dp.toPx()
  val marks = buildList {
    // A corner is an L and an edge is a bar.
    for (x in listOf(box.left, box.right - long)) for (y in listOf(box.top, box.bottom - thick)) add(Rect(Offset(x, y), Size(long, thick)))
    for (x in listOf(box.left, box.right - thick)) for (y in listOf(box.top, box.bottom - long)) add(Rect(Offset(x, y), Size(thick, long)))
    if (state.choice.ratio == null) {
      for (y in listOf(box.top, box.bottom - thick)) add(Rect(Offset(box.center.x - bar / 2, y), Size(bar, thick)))
      for (x in listOf(box.left, box.right - thick)) add(Rect(Offset(x, box.center.y - bar / 2), Size(thick, bar)))
    }
  }
  // Darker around them, to show on a light photo.
  for (mark in marks) mark.inflate(hair).let { drawRect(Color.Black.copy(alpha = 0.3f), it.topLeft, it.size) }
  for (mark in marks) drawRect(Color.White, mark.topLeft, mark.size)
}

@Composable
private fun CropTools(
  state: CropState?,
  offered: List<CropChoice>,
  wide: Boolean,
  disabled: Boolean,
  messages: CalmLensMessages,
  change: (CropState) -> Unit,
) {
  val choices = state?.choices ?: offered
  val shapes: @Composable () -> Unit = {
    if (choices.size > 1) {
      FlowRow(
        Modifier.semantics { contentDescription = messages["cropShape"] },
        horizontalArrangement = Arrangement.spacedBy(4.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
      ) {
        choices.forEachIndexed { index, choice ->
          val chosen = choice == (state?.choice ?: choices[0])
          ChoiceButton(choice.label, chosen, disabled, Modifier.testTag("calmlens.cropper.shape.$index")) {
            if (!chosen) state?.let { change(it.start(choice)) }
          }
        }
      }
    }
  }
  if (wide) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
      Box(Modifier.weight(1f)) { shapes() }
      Adjust(state, disabled, messages, change)
      ResetButton(state, disabled, messages, change)
    }
  } else {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
      shapes()
      Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Row(Modifier.weight(1f), verticalAlignment = Alignment.CenterVertically) { Adjust(state, disabled, messages, change) }
        ResetButton(state, disabled, messages, change)
      }
    }
  }
}

@Composable
private fun ChoiceButton(label: String, chosen: Boolean, disabled: Boolean, modifier: Modifier, onClick: () -> Unit) {
  val style = LocalCalmLensStyle.current
  val shape = RoundedCornerShape(style.cornerRadius() * 2 / 3)
  val accent = style.accentColor()
  Box(
    modifier.heightIn(min = 48.dp).widthIn(min = 48.dp).clip(shape)
      .background(if (chosen) accent.copy(alpha = 0.1f) else Color.Transparent)
      .border(1.dp, if (chosen) accent else Color.Transparent, shape)
      .clickable(enabled = !disabled, role = Role.Button, onClick = onClick)
      .semantics { selected = chosen }
      .alpha(if (disabled) 0.4f else 1f).padding(horizontal = 10.dp),
    contentAlignment = Alignment.Center,
  ) { Text(label, color = style.textColor(), style = MaterialTheme.typography.bodyMedium) }
}

@Composable
private fun RowScope.Adjust(state: CropState?, disabled: Boolean, messages: CalmLensMessages, change: (CropState) -> Unit) {
  val style = LocalCalmLensStyle.current
  val icons = LocalCalmLensIcons.current
  val zoom = state?.zoom ?: 1.0
  @Composable
  fun Tool(icon: CalmLensIcon, message: String, id: String, enabled: Boolean, action: (CropState) -> CropState) {
    Box(
      Modifier.size(48.dp).clip(RoundedCornerShape(style.cornerRadius() * 2 / 3))
        .clickable(enabled = enabled && !disabled, role = Role.Button) { state?.let { change(action(it)) } }
        .semantics { contentDescription = messages[message] }.testTag("calmlens.cropper.$id").alpha(if (enabled && !disabled) 1f else 0.4f),
      contentAlignment = Alignment.Center,
    ) { IconView(icon, Modifier.size(20.dp), tint = style.textColor()) }
  }
  Tool(icons.rotate, "cropRotate", "rotate", true) { it.rotated() }
  Tool(icons.mirror, "cropFlip", "mirror", true) { it.mirrored() }
  Tool(icons.zoomOut, "zoomOut", "zoomOut", zoom > 1) { it.zoomed(it.zoom / CropState.ZOOM_STEP) }
  Slider(
    value = zoom.toFloat(),
    onValueChange = { next -> state?.let { change(it.zoomed(next.toDouble())) } },
    modifier = Modifier.weight(1f, fill = false).widthIn(max = 120.dp).testTag("calmlens.cropper.zoom").semantics {
      contentDescription = messages["cropZoom"]
      stateDescription = "${(zoom * 100).roundToInt()}%"
    },
    enabled = !disabled,
    valueRange = 1f..CropState.MAX_ZOOM.toFloat(),
    colors = SliderDefaults.colors(thumbColor = style.accentColor(), activeTrackColor = style.accentColor()),
  )
  Tool(icons.zoomIn, "zoomIn", "zoomIn", zoom < CropState.MAX_ZOOM) { it.zoomed(it.zoom * CropState.ZOOM_STEP) }
}

/** Kept in its place while there's nothing to reset, so nothing around it moves. */
@Composable
private fun ResetButton(state: CropState?, disabled: Boolean, messages: CalmLensMessages, change: (CropState) -> Unit) {
  val style = LocalCalmLensStyle.current
  val hidden = state?.isUnchanged ?: true
  Box(
    Modifier.heightIn(min = 48.dp).clip(RoundedCornerShape(style.cornerRadius() * 2 / 3))
      .clickable(enabled = !hidden && !disabled, role = Role.Button) { state?.let { change(it.reset()) } }
      .then(if (hidden) Modifier.clearAndSetSemantics {} else Modifier.testTag("calmlens.cropper.reset"))
      .alpha(if (hidden) 0f else if (disabled) 0.4f else 1f).padding(horizontal = 10.dp),
    contentAlignment = Alignment.Center,
  ) { Text(messages["cropReset"], color = style.textColor(), maxLines = 1, style = MaterialTheme.typography.bodyMedium) }
}

/** The image to crop, and its full size, which the copy that's shown may not have. */
private suspend fun loadCropImage(context: Context, url: String, loader: CalmLensImageLoader, size: CalmLensImageSize?): LoadedCrop? {
  val uri = Uri.parse(url)
  val onDevice = uri.scheme?.lowercase() in setOf("content", "file")
  if (!onDevice && size != null) return loader.load(url)?.let { LoadedCrop(it, size) }
  val (measured, own) = withContext(Dispatchers.IO) {
    val bytes = if (onDevice) {
      try {
        context.contentResolver.openInputStream(uri)?.use { it.readBytes() }
      } catch (_: IOException) {
        null
      } catch (_: SecurityException) {
        null
      }
    } else {
      HttpImageLoader.read(url)
    }
    val measured = bytes?.let(HttpImageLoader::sizeOf)
    measured to if (measured != null && (onDevice || loader === HttpImageLoader)) HttpImageLoader.decodeSampledOriented(bytes, 2048)?.asImageBitmap() else null
  }
  if (measured == null) return null
  val image = own ?: (if (onDevice) null else loader.load(url)) ?: return null
  return LoadedCrop(image, size ?: CalmLensImageSize(measured.width, measured.height))
}
