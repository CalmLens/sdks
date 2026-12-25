package com.calmlens.android

import android.content.Context
import android.media.MediaPlayer
import android.net.Uri
import android.widget.MediaController
import android.widget.VideoView
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.calmlens.exception.CalmLensException
import java.io.IOException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * What to show for an exception the app's code threw: the views' own text for a CalmLens error code,
 * else its message when it has one, else [fallback].
 */
internal fun failureText(failure: Exception, messages: CalmLensMessages, fallback: String): String = when (failure) {
  is CalmLensException -> if (messages.has(failure.code)) messages[failure.code] else fallback
  // Written for a log rather than a reader, such as "Unable to resolve host".
  is IOException -> fallback
  else -> failure.message?.takeIf { it.isNotBlank() } ?: fallback
}

/** [url] when it is a web address or a file on the device, which are safe to load. */
internal fun safeMediaUrl(url: String?): String? =
  url?.takeIf { Uri.parse(it).scheme?.lowercase() in setOf("https", "http", "content", "file") }

/** Has TalkBack read [text] out, for a change the reader can't see. */
@Composable
internal fun Announcement(text: String) {
  Spacer(
    Modifier.size(1.dp).semantics {
      liveRegion = LiveRegionMode.Polite
      contentDescription = text
    },
  )
}

/** An error under a form or list, with its icon. TalkBack reads it out as it appears. */
@Composable
internal fun ProblemText(text: String, tag: String) {
  val style = LocalCalmLensStyle.current
  Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    Icon(CalmLensVectors.AlertCircle, contentDescription = null, modifier = Modifier.size(14.dp), tint = style.dangerColor())
    Text(
      text,
      Modifier.testTag(tag).semantics { liveRegion = LiveRegionMode.Assertive },
      color = style.dangerColor(),
      style = MaterialTheme.typography.bodySmall,
    )
  }
}

/** Loads the device's own files here, and everything else through [web]. */
private class DeviceImageLoader(private val context: Context, private val web: CalmLensImageLoader) : CalmLensImageLoader {
  override suspend fun load(url: String): ImageBitmap? {
    val uri = Uri.parse(url)
    if (uri.scheme != "content" && uri.scheme != "file") return web.load(url)
    return pictureOf { context.contentResolver.openInputStream(uri) }
  }
}

/** The picture in a file at a size to show, or null when it isn't one. */
internal suspend fun pictureOf(open: () -> java.io.InputStream?): ImageBitmap? = withContext(Dispatchers.IO) {
  try {
    open()?.use { it.readBytes() }?.let { HttpImageLoader.decodeSampledOriented(it, PICTURE_DIMENSION) }?.asImageBitmap()
  } catch (_: IOException) {
    null
  } catch (_: SecurityException) {
    null
  }
}

private const val PICTURE_DIMENSION = 1024

@Composable
internal fun rememberDeviceImageLoader(web: CalmLensImageLoader): CalmLensImageLoader {
  val context = LocalContext.current
  return remember(context, web) { DeviceImageLoader(context, web) }
}

internal enum class MediaKind { IMAGE, VIDEO, AUDIO }

/** A picture, video or voice clip from the app's own address. */
@Composable
internal fun AttachedMedia(
  kind: MediaKind,
  url: String,
  label: String,
  tag: String,
  loader: CalmLensImageLoader,
  modifier: Modifier = Modifier,
  /** The media's width over its height. Without it, an image takes its own once it has loaded. */
  ratio: Float? = null,
) {
  val style = LocalCalmLensStyle.current
  var ownRatio by remember(url) { mutableStateOf<Float?>(null) }
  val frame = modifier.aspectRatio(ratio ?: ownRatio ?: (4f / 3f)).clip(RoundedCornerShape(style.cornerRadius())).background(style.surfaceColor())
  when (kind) {
    MediaKind.IMAGE -> Box(
      frame.testTag(tag).semantics {
        contentDescription = label
        role = Role.Image
      },
    ) { RemoteImage(url, null, loader, Modifier.fillMaxSize(), measured = { ownRatio = it }) }
    MediaKind.VIDEO -> Box(frame.testTag(tag).semantics { contentDescription = label }) {
      AndroidView(
        factory = { context -> VideoView(context).apply { setMediaController(MediaController(context).also { it.setAnchorView(this) }) } },
        update = { view ->
          if (view.tag != url) {
            view.tag = url
            view.setVideoURI(Uri.parse(url))
            // Shows the first frame rather than a black box until it's played.
            view.seekTo(1)
          }
        },
        onRelease = { it.stopPlayback() },
        modifier = Modifier.fillMaxSize(),
      )
    }
    MediaKind.AUDIO -> AudioClip(url, label, tag)
  }
}

@Composable
private fun AudioClip(url: String, label: String, tag: String) {
  val context = LocalContext.current
  var playing by remember(url) { mutableStateOf(false) }
  var player by remember(url) { mutableStateOf<MediaPlayer?>(null) }
  DisposableEffect(url) { onDispose { player?.release() } }
  TextButton(
    onClick = {
      val current = player
      when {
        current == null -> {
          playing = true
          player = MediaPlayer().apply {
            setOnPreparedListener { if (playing) start() }
            setOnCompletionListener { playing = false }
            setOnErrorListener { _, _, _ ->
              playing = false
              player = null
              release()
              true
            }
            try {
              setDataSource(context, Uri.parse(url))
              prepareAsync()
            } catch (_: IOException) {
              playing = false
            }
          }
        }
        playing -> {
          playing = false
          if (current.isPlaying) current.pause()
        }
        else -> {
          playing = true
          current.start()
        }
      }
    },
    modifier = Modifier.testTag(tag),
    colors = ButtonDefaults.textButtonColors(contentColor = androidx.compose.material3.LocalContentColor.current),
  ) {
    Icon(if (playing) CalmLensVectors.Pause else CalmLensVectors.Play, contentDescription = null, modifier = Modifier.size(20.dp))
    Spacer(Modifier.size(6.dp))
    Text(label)
  }
}
