package com.calmlens.android

import android.content.Context
import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.focusable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.awaitHorizontalTouchSlopOrCancellation
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.horizontalDrag
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilledIconButton
import androidx.compose.material3.IconButtonDefaults
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.drawWithCache
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.ClipOp
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.clipRect
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.disabled
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import java.io.IOException
import java.util.Locale
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.roundToLong
import kotlin.math.sign
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.withContext

/** Which end of a range moved. */
public enum class CalmLensRangeEdge { START, END }

/** What waveforms and filmstrips both take. */
internal class TimelineOptions(
  val currentTime: Double,
  val duration: Double,
  val playing: Boolean,
  val range: ClosedRange<Double>? = null,
  val minRange: Double = 0.1,
  val trackOnly: Boolean = false,
  val label: String? = null,
  val disabled: Boolean = false,
  val messages: CalmLensMessages = CalmLensMessages.viewer,
  val onSeek: (Double) -> Unit = {},
  val onPlayingChange: (Boolean) -> Unit = {},
  val onRangeChange: ((ClosedRange<Double>, CalmLensRangeEdge) -> Unit)? = null,
  /** The player is waiting for more to play. */
  val waiting: Boolean = false,
  val failed: Boolean = false,
) {
  val trims: Boolean get() = range != null && onRangeChange != null
}

/** The control's arithmetic, the same as the JavaScript components' `Timeline`. */
internal object Timeline {
  const val HANDLE_WIDTH = 12
  private const val REACH = 24

  /** Seconds as `m:ss` or `h:mm:ss`, with tenths where a clip is cut that finely. */
  fun clock(seconds: Double, tenths: Boolean = false): String {
    val time = if (seconds.isFinite()) max(0.0, seconds) else 0.0
    val total = if (tenths) (time * 10).roundToLong() else floor(time).toLong()
    val whole = if (tenths) total / 10 else total
    val minutes = whole % 3600 / 60
    val text = if (whole >= 3600) {
      String.format(Locale.ROOT, "%d:%02d:%02d", whole / 3600, minutes, whole % 60)
    } else {
      String.format(Locale.ROOT, "%d:%02d", minutes, whole % 60)
    }
    return if (tenths) "$text.${total % 10}" else text
  }

  /** How far an assistive technology's step moves: five seconds, or less of a short sound. */
  fun step(duration: Double): Double = if (duration >= 60) 5.0 else if (duration >= 10) 1.0 else 0.1

  fun clamp(value: Double, low: Double, high: Double): Double = min(max(low, high), max(low, value))

  /** Where a seek goes: inside the range, when there is one. */
  fun seek(seconds: Double, range: ClosedRange<Double>?, duration: Double): Double =
    clamp(seconds, range?.start ?: 0.0, min(range?.endInclusive ?: duration, duration))

  /** The range with an end moved, in tenths of a second, which is as fine as the times it shows. */
  fun trim(range: ClosedRange<Double>, edge: CalmLensRangeEdge, seconds: Double, minRange: Double, duration: Double): ClosedRange<Double> {
    val tenth = (seconds * 10).roundToLong() / 10.0
    val end = min(range.endInclusive, duration)
    return when (edge) {
      CalmLensRangeEdge.START -> clamp(tenth, 0.0, max(0.0, end - minRange))..end
      CalmLensRangeEdge.END -> range.start..clamp(tenth, min(duration, range.start + minRange), duration)
    }
  }

  /** The handle a finger takes at [x], if one is near. Each stands just outside its end. All in dp. */
  fun edge(x: Double, range: ClosedRange<Double>, width: Double, duration: Double): CalmLensRangeEdge? {
    if (duration <= 0) return null
    val start = abs(x - range.start / duration * width + HANDLE_WIDTH / 2)
    val end = abs(x - min(range.endInclusive, duration) / duration * width - HANDLE_WIDTH / 2)
    return if (min(start, end) > REACH) null else if (start <= end) CalmLensRangeEdge.START else CalmLensRangeEdge.END
  }
}

/** How a finger moves along the track; its places are pixels from the track's start. */
private class TrackTouches(val began: (Float) -> Unit, val moved: (Float) -> Unit, val ended: (Float) -> Unit, val cancelled: () -> Unit)

private class Drag(val edge: CalmLensRangeEdge?, val offset: Double)

/**
 * The control waveforms and filmstrips share: it plays, seeks, shows the time and trims, along
 * whatever [art] draws. [art] is told how much has played, from 0 to 1.
 */
@Composable
internal fun TimelineControl(
  options: TimelineOptions,
  /** The start of its parts' test tags. */
  tag: String,
  modifier: Modifier = Modifier,
  height: Dp = 64.dp,
  root: String = tag,
  art: @Composable (played: Float, modifier: Modifier) -> Unit,
) {
  val style = LocalCalmLensStyle.current
  val icons = LocalCalmLensIcons.current
  val messages = options.messages
  val duration = if (options.duration.isFinite()) max(0.0, options.duration) else 0.0
  val off = options.disabled || duration <= 0
  // Where the position is dragged to, until it's let go.
  var preview by remember { mutableStateOf<Double?>(null) }
  // Where it was moved to, until the app's own time catches up.
  var moved by remember(options.currentTime) { mutableStateOf<Double?>(null) }
  // The range as it was last trimmed, until the app gives one.
  var trimmed by remember { mutableStateOf<ClosedRange<Double>?>(null) }
  var drag by remember { mutableStateOf<Drag?>(null) }
  LaunchedEffect(options.range) { if (drag == null) trimmed = null }
  val range = options.range?.let { trimmed ?: it }
  val time = max(0.0, preview ?: moved ?: options.currentTime)
  val tenths = range != null

  fun seek(seconds: Double) {
    if (off) return
    val to = Timeline.seek(seconds, range, duration)
    moved = to
    options.onSeek(to)
  }

  fun trim(edge: CalmLensRangeEdge, seconds: Double) {
    val from = range ?: return
    if (off) return
    val next = Timeline.trim(from, edge, seconds, options.minRange, duration)
    if (next == from) return
    trimmed = next
    options.onRangeChange?.invoke(next, edge)
  }

  // Time runs left to right in every language.
  CompositionLocalProvider(LocalLayoutDirection provides LayoutDirection.Ltr) {
    Column(
      modifier.fillMaxWidth().testTag(root).semantics { options.label?.let { contentDescription = it } },
      verticalArrangement = Arrangement.spacedBy(4.dp),
    ) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
        if (!options.trackOnly) {
          FilledIconButton(
            onClick = { options.onPlayingChange(!options.playing) },
            modifier = Modifier.size(44.dp).testTag("$tag.play").semantics { contentDescription = messages[if (options.playing) "pause" else "play"] },
            enabled = !options.disabled,
            shape = CircleShape,
            colors = IconButtonDefaults.filledIconButtonColors(containerColor = style.accentColor(), contentColor = style.accentTextColor()),
          ) {
            if (options.playing && options.waiting) {
              CircularProgressIndicator(Modifier.size(18.dp), color = style.accentTextColor(), strokeWidth = 2.dp)
            } else {
              IconView(if (options.playing) icons.pause else icons.play, Modifier.size(22.dp))
            }
          }
        }
        BoxWithConstraints(Modifier.weight(1f).height(height)) {
          val pad = if (options.trims) Timeline.HANDLE_WIDTH.dp else 0.dp
          val width = maxWidth - pad * 2
          val seconds = { x: Float, density: Float -> x / density / width.value.toDouble() * duration }
          val place = { at: Double -> if (duration > 0) width * Timeline.clamp(at / duration, 0.0, 1.0).toFloat() else 0.dp }
          val clip = range?.let { place(it.start) to if (duration > 0) place(it.endInclusive) else width }
          val density = LocalDensity.current.density
          val touches by rememberUpdatedState(
            TrackTouches(
              began = { x ->
                val edge = range?.takeIf { options.trims }?.let { Timeline.edge(x / density.toDouble(), it, width.value.toDouble(), duration) }
                val from = if (edge == CalmLensRangeEdge.START) range?.start else range?.endInclusive?.coerceAtMost(duration)
                drag = Drag(edge, if (edge == null || from == null) 0.0 else from - seconds(x, density))
              },
              moved = { x ->
                drag?.let {
                  val at = seconds(x, density) + it.offset
                  if (it.edge != null) trim(it.edge, at) else preview = Timeline.clamp(at, 0.0, duration)
                }
              },
              ended = { x ->
                val edge = drag?.edge
                drag = null
                preview = null
                if (edge == null) seek(seconds(x, density))
              },
              cancelled = {
                drag = null
                preview = null
              },
            ),
          )
          Box(Modifier.fillMaxSize().then(if (off) Modifier else Modifier.trackTouches(pad) { touches }).padding(horizontal = pad)) {
            val played = if (duration > 0) Timeline.clamp(time / duration, 0.0, 1.0).toFloat() else 0f
            if (clip == null) {
              art(played, Modifier.fillMaxSize())
            } else {
              // Outside the clip, what's drawn is faint.
              art(played, Modifier.fillMaxSize().alpha(0.35f).clipTo(clip.first, clip.second, ClipOp.Difference))
              art(played, Modifier.fillMaxSize().clipTo(clip.first, clip.second, ClipOp.Intersect))
              val accent = style.accentColor()
              Spacer(
                Modifier.offset(x = clip.first).width(clip.second - clip.first).fillMaxHeight().drawBehind {
                  val line = Size(size.width, 2.dp.toPx())
                  drawRect(accent, size = line)
                  drawRect(accent, Offset(0f, size.height - line.height), line)
                },
              )
            }
            if (time > 0 && duration > 0) {
              Spacer(Modifier.offset(x = place(time) - 1.dp).width(2.dp).fillMaxHeight().background(style.textColor(), CircleShape))
            }
            Spacer(
              Modifier.fillMaxSize().adjustable(
                label = messages["audioPosition"],
                value = messages.format("audioTime", "time" to Timeline.clock(time, tenths), "duration" to Timeline.clock(duration, tenths)),
                at = time,
                duration = duration,
                step = Timeline.step(duration),
                enabled = !off,
                focusColor = style.accentColor(),
              ) { seek(it) }.testTag("$tag.position"),
            )
            if (options.trims && range != null && clip != null) {
              for (edge in CalmLensRangeEdge.entries) {
                val start = edge == CalmLensRangeEdge.START
                val at = if (start) range.start else min(range.endInclusive, duration)
                Handle(
                  start,
                  Modifier.offset(x = if (start) clip.first - pad else clip.second).adjustable(
                    label = messages[if (start) "clipStart" else "clipEnd"],
                    value = Timeline.clock(at, tenths = true),
                    at = at,
                    duration = duration,
                    step = 0.1,
                    enabled = !off,
                    focusColor = style.textColor(),
                  ) { trim(edge, it) }.testTag(if (start) "$tag.start" else "$tag.end"),
                )
              }
            }
          }
        }
      }
      if (!options.trackOnly) Times(options, tag, time, duration, range)
    }
  }
}

@Composable
private fun Times(options: TimelineOptions, tag: String, time: Double, duration: Double, range: ClosedRange<Double>?) {
  val style = LocalCalmLensStyle.current
  // Figures of one width, so the times don't shift as they count.
  val text = MaterialTheme.typography.bodySmall.copy(fontFeatureSettings = "tnum")
  Row(Modifier.fillMaxWidth().padding(start = 56.dp), horizontalArrangement = Arrangement.SpaceBetween) {
    if (options.failed) {
      Text(
        options.messages["audioFailed"],
        Modifier.testTag("$tag.error").semantics { liveRegion = LiveRegionMode.Polite },
        color = style.dangerColor(),
        style = text,
      )
      return@Row
    }
    // The position already says them.
    val shown = @Composable { name: String, value: String ->
      Text(value, Modifier.testTag("$tag.$name").clearAndSetSemantics { stateDescription = value }, color = style.mutedColor(), style = text)
    }
    shown("current", Timeline.clock(time, range != null))
    if (range != null) {
      val end = if (duration > 0) min(range.endInclusive, duration) else range.endInclusive
      shown("clip", "${Timeline.clock(range.start, true)} – ${Timeline.clock(end, true)}")
    }
    shown("duration", if (duration > 0) Timeline.clock(duration, range != null) else "–:––")
  }
}

@Composable
private fun Handle(start: Boolean, modifier: Modifier) {
  val style = LocalCalmLensStyle.current
  val shape = if (start) RoundedCornerShape(topStart = 4.dp, bottomStart = 4.dp) else RoundedCornerShape(topEnd = 4.dp, bottomEnd = 4.dp)
  Box(
    modifier.width(Timeline.HANDLE_WIDTH.dp).fillMaxHeight().background(style.accentColor(), shape),
    contentAlignment = Alignment.Center,
  ) { Spacer(Modifier.width(2.dp).fillMaxHeight(0.3f).background(style.accentTextColor(), CircleShape)) }
}

private fun Modifier.clipTo(start: Dp, end: Dp, operation: ClipOp): Modifier = drawWithContent {
  clipRect(left = start.toPx(), right = end.toPx(), clipOp = operation) { this@drawWithContent.drawContent() }
}

/** A tap or a sideways drag; an upright one scrolls the page. [pad] is the handles' room at each end. */
private fun Modifier.trackTouches(pad: Dp, touches: () -> TrackTouches): Modifier = this
  .pointerInput(pad) {
    detectTapGestures {
      val x = it.x - pad.toPx()
      touches().began(x)
      touches().ended(x)
    }
  }
  .pointerInput(pad) {
    val room = pad.toPx()
    awaitEachGesture {
      val down = awaitFirstDown(requireUnconsumed = false)
      val first = awaitHorizontalTouchSlopOrCancellation(down.id) { change, _ -> change.consume() } ?: return@awaitEachGesture
      var x = first.position.x - room
      touches().began(down.position.x - room)
      touches().moved(x)
      val finished = horizontalDrag(first.id) {
        x = it.position.x - room
        touches().moved(x)
        it.consume()
      }
      if (finished) touches().ended(x) else touches().cancelled()
    }
  }

/** Makes it a slider to TalkBack and the keyboard, which moves by [step] seconds. */
@Composable
private fun Modifier.adjustable(
  label: String,
  value: String,
  at: Double,
  duration: Double,
  step: Double,
  enabled: Boolean,
  focusColor: Color,
  move: (Double) -> Unit,
): Modifier {
  var focused by remember { mutableStateOf(false) }
  // TalkBack moves by one of these.
  val steps = max(1, (duration / step).roundToInt())
  return this
    .semantics {
      contentDescription = label
      stateDescription = value
      progressBarRangeInfo = ProgressBarRangeInfo(at.toFloat(), 0f..max(duration, 0.1).toFloat(), steps - 1)
      if (enabled) {
        setProgress { target ->
          val by = target - at
          move(if (abs(abs(by) - duration / steps) < step / 20) at + sign(by) * step else target.toDouble())
          true
        }
      } else {
        disabled()
      }
    }
    .onFocusChanged { focused = it.isFocused }
    .onKeyEvent {
      val by = when (it.key) {
        Key.DirectionRight -> step
        Key.DirectionLeft -> -step
        else -> return@onKeyEvent false
      }
      if (it.type == KeyEventType.KeyDown) move(at + by)
      true
    }
    .focusable(enabled)
    .then(if (focused) Modifier.border(2.dp, focusColor, RoundedCornerShape(4.dp)) else Modifier)
}

/** The waveform's shape: rounded segments of one width, as tall as the audio is loud. */
internal object WaveformShape {
  const val SEGMENT_WIDTH = 5f

  /** From one segment to the next, about. */
  private const val PITCH = 9f

  /** Above 1, so the difference between loud and quiet is easier to see. */
  private const val CONTRAST = 1.4

  /** How many segments fit a width in dp. */
  fun count(width: Float): Int = max(1, (width / PITCH).roundToInt())

  /** How loud the audio is at [count] points, from peaks of any number. */
  private fun loudness(peaks: List<Double>, count: Int): List<Double> {
    val at = { index: Int -> (peaks.getOrNull(index) ?: 0.0).takeIf { it.isFinite() }?.coerceIn(0.0, 1.0) ?: 0.0 }
    return List(count) { point ->
      if (peaks.size < count) {
        val position = point * max(0, peaks.size - 1).toDouble() / max(1, count - 1)
        val before = position.toInt()
        return@List at(before) + (at(min(before + 1, peaks.size - 1)) - at(before)) * (position - before)
      }
      val values = (point * peaks.size / count until (point + 1) * peaks.size / count).map(at)
      // The average evens out a click, and the loudest keeps a beat.
      0.6 * values.average() + 0.4 * values.max()
    }
  }

  /** Each segment's height, from 0 to 1. The loudest is 1, however quiet the recording. */
  fun heights(peaks: List<Double>, count: Int): List<Double> {
    val loudness = loudness(peaks, count)
    val loudest = loudness.max()
    // Next to nothing is a silence, not a quiet recording.
    return loudness.map { if (loudest <= 0.01) 0.0 else (it / loudest).pow(CONTRAST) }
  }
}

/** The segments, with the part that has played in the accent colour. [inset] keeps them clear of a clip's outline. */
@Composable
internal fun WaveformArt(peaks: List<Double>, played: Float, modifier: Modifier, inset: Dp = 1.dp) {
  val style = LocalCalmLensStyle.current
  val accent = style.accentColor()
  // At least 3:1 on the page, in light and dark.
  val rest = style.textColor().copy(alpha = 0.5f)
  val position by rememberUpdatedState(played)
  Spacer(
    modifier.drawWithCache {
      val count = WaveformShape.count(size.width / density)
      val heights = WaveformShape.heights(peaks, count)
      val pitch = size.width / count
      val width = WaveformShape.SEGMENT_WIDTH.dp.toPx()
      val room = max(0f, size.height - 2 * inset.toPx() - width)
      fun DrawScope.segments(color: Color) = heights.forEachIndexed { index, value ->
        // A silent one is a dot.
        val tall = value.toFloat() * room + width
        drawRoundRect(color, Offset((index + 0.5f) * pitch - width / 2, (size.height - tall) / 2), Size(width, tall), CornerRadius(width / 2))
      }
      onDrawBehind {
        val x = size.width * position
        clipRect(right = x) { segments(accent) }
        clipRect(left = x) { segments(rest) }
      }
    },
  )
}

/**
 * Audio's waveform, which is also its controls: press play, and tap or drag along it to seek. Give
 * it your player's time, and move the player in [onSeek] and [onPlayingChange]. [CalmLensAudio]
 * plays an asset through one by itself.
 *
 * @param peaks how loud the audio is, from 0 to 1 and evenly spaced: `content.rendered.peaks` of an
 *   asset's info
 * @param currentTime the position, in seconds
 * @param duration the length, in seconds
 * @param range marks the part that plays; with [onRangeChange], it has a handle at each end
 * @param minRange the shortest [range] the handles leave, in seconds
 * @param trackOnly leaves out the play button and the times
 * @param label what it plays, for TalkBack
 * @param onSeek the reader moved to this many seconds
 * @param onPlayingChange the reader pressed play (`true`) or pause
 * @param onRangeChange the reader is moving a handle; pass the range you keep back as [range]
 */
@Composable
public fun CalmLensWaveform(
  peaks: List<Double>,
  modifier: Modifier = Modifier,
  currentTime: Double = 0.0,
  duration: Double = 0.0,
  playing: Boolean = false,
  range: ClosedRange<Double>? = null,
  minRange: Double = 0.1,
  trackOnly: Boolean = false,
  label: String? = null,
  disabled: Boolean = false,
  messages: CalmLensMessages = CalmLensMessages.viewer,
  onSeek: (Double) -> Unit = {},
  onPlayingChange: (Boolean) -> Unit = {},
  onRangeChange: ((ClosedRange<Double>, CalmLensRangeEdge) -> Unit)? = null,
): Unit {
  val options = TimelineOptions(currentTime, duration, playing, range, minRange, trackOnly, label, disabled, messages, onSeek, onPlayingChange, onRangeChange)
  TimelineControl(options, "calmlens.waveform", modifier) { played, art -> WaveformArt(peaks, played, art, if (options.trims) 7.dp else 1.dp) }
}

/**
 * A video's frames along its length, which are also its controls: press play, and tap or drag along
 * them to seek. Give it your player's time, and move the player in [onSeek] and [onPlayingChange].
 * With [range] and [onRangeChange], it trims.
 *
 * @param src the video file to take the frames from, on the web or the device; not a stream
 * @param currentTime the position, in seconds
 * @param duration the length, in seconds; the file's own until you give one
 * @param range marks the part that plays; with [onRangeChange], it has a handle at each end
 * @param minRange the shortest [range] the handles leave, in seconds
 * @param trackOnly leaves out the play button and the times
 * @param label what it plays, for TalkBack
 * @param onSeek the reader moved to this many seconds
 * @param onPlayingChange the reader pressed play (`true`) or pause
 * @param onRangeChange the reader is moving a handle; pass the range you keep back as [range]
 */
@Composable
public fun CalmLensFilmstrip(
  src: String,
  modifier: Modifier = Modifier,
  currentTime: Double = 0.0,
  duration: Double = 0.0,
  playing: Boolean = false,
  range: ClosedRange<Double>? = null,
  minRange: Double = 0.1,
  trackOnly: Boolean = false,
  label: String? = null,
  disabled: Boolean = false,
  messages: CalmLensMessages = CalmLensMessages.viewer,
  onSeek: (Double) -> Unit = {},
  onPlayingChange: (Boolean) -> Unit = {},
  onRangeChange: ((ClosedRange<Double>, CalmLensRangeEdge) -> Unit)? = null,
): Unit {
  val context = LocalContext.current.applicationContext
  var ownDuration by remember(src) { mutableStateOf(0.0) }
  val frames = remember(src) { mutableStateListOf<ImageBitmap?>() }
  var space by remember { mutableStateOf<Constraints?>(null) }
  LaunchedEffect(src, space) {
    val box = space ?: return@LaunchedEffect
    frames.clear()
    readFrames(context, src, box.maxWidth, box.maxHeight, { length, count ->
      ownDuration = length
      repeat(count) { frames.add(null) }
    }) { index, frame -> frames[index] = frame }
  }
  val options = TimelineOptions(
    currentTime, if (duration > 0) duration else ownDuration, playing, range, minRange, trackOnly, label, disabled, messages, onSeek,
    onPlayingChange, onRangeChange,
  )
  TimelineControl(options, "calmlens.filmstrip", modifier) { _, art ->
    BoxWithConstraints(art.clip(RoundedCornerShape(4.dp)).background(LocalCalmLensStyle.current.surfaceColor())) {
      val size = Constraints.fixed(constraints.maxWidth, constraints.maxHeight)
      LaunchedEffect(size) { space = size }
      Row {
        for (frame in frames) {
          Box(Modifier.weight(1f).fillMaxHeight().clipToBounds()) {
            frame?.let { Image(it, null, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
          }
        }
      }
    }
  }
}

/** Reads as many of the video's frames as fit `width` × `height` pixels, one at a time. */
private suspend fun readFrames(
  context: Context,
  src: String,
  width: Int,
  height: Int,
  opened: (seconds: Double, count: Int) -> Unit,
  read: (index: Int, frame: ImageBitmap) -> Unit,
) = withContext(Dispatchers.IO) {
  if (src.isEmpty() || width <= 0 || height <= 0) return@withContext
  val retriever = MediaMetadataRetriever()
  try {
    val uri = Uri.parse(src)
    if (uri.scheme == "http" || uri.scheme == "https") retriever.setDataSource(src, emptyMap()) else retriever.setDataSource(context, uri)
    val number = { key: Int -> retriever.extractMetadata(key)?.toLongOrNull() ?: 0L }
    val milliseconds = number(MediaMetadataRetriever.METADATA_KEY_DURATION)
    val sides = number(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH) to number(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)
    val (wide, tall) = if (number(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION) % 180 == 0L) sides else sides.second to sides.first
    if (milliseconds <= 0 || wide <= 0 || tall <= 0) return@withContext
    val frameWidth = max(1, (height * wide.toDouble() / tall).roundToInt())
    val count = (width.toDouble() / frameWidth).roundToInt().coerceIn(MIN_FRAMES, MAX_FRAMES)
    withContext(Dispatchers.Main) { opened(milliseconds / 1000.0, count) }
    for (index in 0 until count) {
      ensureActive()
      val time = ((index + 0.5) / count * milliseconds * 1000).toLong()
      val frame: Bitmap = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
        retriever.getScaledFrameAtTime(time, MediaMetadataRetriever.OPTION_CLOSEST, frameWidth, height)
      } else {
        retriever.getFrameAtTime(time, MediaMetadataRetriever.OPTION_CLOSEST)
      } ?: continue
      withContext(Dispatchers.Main) { read(index, frame.asImageBitmap()) }
    }
  } catch (_: IOException) {
  } catch (_: IllegalArgumentException) {
    // Not a video it can open: the strip stays blank.
  } catch (_: SecurityException) {
  } finally {
    retriever.release()
  }
}

private const val MIN_FRAMES = 4
private const val MAX_FRAMES = 16
