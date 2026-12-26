package com.calmlens.android

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaPlayer
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.widget.MediaController
import android.widget.VideoView
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.lifecycle.compose.LifecycleStartEffect
import com.calmlens.app.AssetView
import com.calmlens.exception.CalmLensException
import com.calmlens.internal.CdnUrls
import com.calmlens.internal.Json
import com.calmlens.models.ImageTransformOptions
import com.google.gson.JsonObject
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request

internal fun assetUrlOf(url: String): String {
  val path = url.split("?", limit = 2)[0].trimEnd('/')
  val parts = path.split('/')
  val assetsIndex = parts.lastIndexOf("assets")
  return if (assetsIndex >= 3 && parts.size > assetsIndex + 3) {
    parts.subList(0, assetsIndex + 3).joinToString("/")
  } else {
    path
  }
}

private fun buildAssetLocationUrl(
  base: String,
  resource: String,
  lens: String? = null,
  transform: Any? = null,
  claims: AssetView.ViewerClaims? = null,
): String {
  val location = JsonObject().apply {
    addProperty("resource", resource)
    if (lens != null) addProperty("lens", lens)
    if (claims != null) {
      val claimsObj = JsonObject().apply {
        claims.region()?.takeIf { it.isNotEmpty() }?.let { addProperty("region", it) }
        if (claims.ageConfirmed()) addProperty("ageConfirmed", true)
      }
      if (claimsObj.size() > 0) add("viewerClaims", claimsObj)
    }
  }
  val resolvedTransform: Any = when (transform) {
    is Map<*, *> -> Json.GSON.fromJson(Json.GSON.toJsonTree(transform), ImageTransformOptions::class.java)
    null -> ""
    else -> transform
  }
  return CdnUrls.appendAssetLocation(base, location, resolvedTransform)
}

private fun regionOnlyClaims(claims: AssetView.ViewerClaims?): AssetView.ViewerClaims? {
  val region = claims?.region()?.takeIf { it.isNotEmpty() } ?: return null
  return AssetView.ViewerClaims(region, false)
}

/**
 * A responsive image for a CalmLens CDN asset URL: picks widths for the view's pixel size, shows
 * a blurred placeholder while loading, and caches decoded bitmaps in memory.
 */
@Composable
public fun CalmLensImage(
  src: String,
  modifier: Modifier = Modifier,
  alt: String = "",
  widths: List<Int>? = null,
  lens: String? = null,
  transform: Any? = null,
  viewerClaims: AssetView.ViewerClaims? = LocalCalmLensViewerClaims.current,
  contentScale: ContentScale = ContentScale.Fit,
  imageLoader: CalmLensImageLoader = LocalCalmLensImageLoader.current,
  onLoad: () -> Unit = {},
  onError: () -> Unit = {},
): Unit {
  val style = LocalCalmLensStyle.current
  val currentOnLoad by rememberUpdatedState(onLoad)
  val currentOnError by rememberUpdatedState(onError)
  var loaded by remember(src, lens, transform, viewerClaims) { mutableStateOf(false) }

  val base = remember(src) { if (src.isEmpty()) "" else assetUrlOf(src) }
  val placeholderUrl = remember(base, viewerClaims) {
    if (base.isEmpty()) null
    else runCatching { buildAssetLocationUrl(base, "placeholder", claims = regionOnlyClaims(viewerClaims)) }.getOrNull()
  }

  BoxWithConstraints(
    modifier
      .clip(RoundedCornerShape(style.cornerRadius()))
      .background(style.surfaceColor())
      .testTag("calmlens.image")
      .semantics {
        contentDescription = alt
        role = Role.Image
      },
  ) {
    val pixels = with(LocalDensity.current) { maxOf(maxWidth.toPx(), 320f) }
    val targetWidths = remember(widths) {
      (widths ?: AssetView.DEFAULT_IMAGE_WIDTHS).filter { it > 0 }.sorted()
    }
    val chosenWidth = targetWidths.firstOrNull { it >= pixels } ?: targetWidths.lastOrNull()
    val candidateUrl = remember(base, chosenWidth, lens, transform, viewerClaims) {
      if (base.isEmpty()) return@remember null
      val builtInLens = if (chosenWidth != null && lens == null && transform == null) AssetView.builtInWidthLens(chosenWidth) else null
      val effectiveLens = builtInLens ?: lens
      val effectiveTransform = if (chosenWidth != null && lens == null && builtInLens == null) {
        when (transform) {
          is String -> listOf(transform, "width=$chosenWidth").filter { it.isNotEmpty() }.joinToString(",")
          is ImageTransformOptions -> buildAssetWidthOptions(transform, chosenWidth)
          is Map<*, *> -> {
            val map = transform.toMutableMap()
            map["width"] = chosenWidth
            map
          }
          null -> "width=$chosenWidth"
          else -> transform
        }
      } else {
        transform
      }
      runCatching { buildAssetLocationUrl(base, "rendered", lens = effectiveLens, transform = effectiveTransform, claims = viewerClaims) }.getOrNull()
    }

    if (!loaded && placeholderUrl != null) {
      RemoteImage(
        placeholderUrl,
        null,
        imageLoader,
        Modifier.fillMaxSize().blur(20.dp),
        contentScale = ContentScale.Crop,
      )
    }
    if (candidateUrl != null) {
      RemoteImage(
        candidateUrl,
        null,
        imageLoader,
        Modifier.fillMaxSize(),
        loaded = {
          loaded = true
          currentOnLoad()
        },
        failed = { currentOnError() },
        contentScale = contentScale,
      )
    }
  }
}

private fun buildAssetWidthOptions(options: ImageTransformOptions, width: Int): ImageTransformOptions {
  val tree = Json.GSON.toJsonTree(options).asJsonObject
  tree.addProperty("width", width)
  return Json.GSON.fromJson(tree, ImageTransformOptions::class.java)
}

internal data class WebVTTCue(val startSeconds: Double, val endSeconds: Double, val text: String) {
  companion object {
    private val tagRegex = Regex("<[^>]+>")

    fun parse(vtt: String): List<WebVTTCue> {
      val cues = mutableListOf<WebVTTCue>()
      val blocks = vtt.replace("\r\n", "\n").split("\n\n")
      for (block in blocks) {
        val lines = block.split("\n")
        val timingIndex = lines.indexOfFirst { it.contains("-->") }
        if (timingIndex < 0) continue
        val parts = lines[timingIndex].split("-->")
        if (parts.size < 2) continue
        val start = parseTimestamp(parts[0]) ?: continue
        val end = parseTimestamp(parts[1].trim().split(Regex("\\s+")).first()) ?: continue
        val body = lines.drop(timingIndex + 1).joinToString("\n").replace(tagRegex, "").trim()
        if (body.isNotEmpty()) cues.add(WebVTTCue(start, end, body))
      }
      return cues
    }

    private fun parseTimestamp(raw: String): Double? {
      val parts = raw.trim().split(":")
      if (parts.size != 2 && parts.size != 3) return null
      val seconds = parts.last().replace(',', '.').toDoubleOrNull() ?: return null
      return if (parts.size == 2) {
        val minutes = parts[0].toDoubleOrNull() ?: return null
        minutes * 60.0 + seconds
      } else {
        val hours = parts[0].toDoubleOrNull() ?: return null
        val minutes = parts[1].toDoubleOrNull() ?: return null
        hours * 3600.0 + minutes * 60.0 + seconds
      }
    }
  }
}

private val captionsHttpClient: OkHttpClient by lazy {
  OkHttpClient.Builder()
    .connectTimeout(15, TimeUnit.SECONDS)
    .readTimeout(30, TimeUnit.SECONDS)
    .build()
}

/**
 * What a video or audio view plays: the HLS stream until it fails, then the rendered file, with the
 * asset's WebVTT captions.
 */
@Stable
private class StreamedMedia(src: String, stream: Boolean, private val claims: AssetView.ViewerClaims?) {
  private val base = if (src.isEmpty()) "" else assetUrlOf(src)
  private val streamUrl = if (stream) resourceUrl("hls") else null
  private val renderedUrl = resourceUrl("rendered")
  private var streamFailed by mutableStateOf(false)

  val streaming: Boolean get() = streamUrl != null && !streamFailed
  val url: String? get() = if (streaming) streamUrl else renderedUrl

  var cues by mutableStateOf<List<WebVTTCue>>(emptyList())
  var activeCue by mutableStateOf<String?>(null)
  var showCaptions by mutableStateOf(true)

  fun resourceUrl(resource: String): String? =
    if (base.isEmpty()) null else runCatching { buildAssetLocationUrl(base, resource, claims = claims) }.getOrNull()

  /** The player failed: a stream gives way to the file. False when there is nothing left to play. */
  fun failed(): Boolean {
    if (!streaming) return false
    streamFailed = true
    return true
  }

  /** Follows the captions of a player at [position], in seconds. */
  suspend fun followCaptions(position: () -> Double) {
    if (cues.isEmpty()) {
      activeCue = null
      return
    }
    while (currentCoroutineContext().isActive) {
      val seconds = position()
      activeCue = cues.firstOrNull { seconds >= it.startSeconds && seconds <= it.endSeconds }?.text
      delay(200)
    }
  }
}

@Composable
private fun rememberStreamedMedia(
  src: String,
  stream: Boolean,
  captions: Boolean,
  viewerClaims: AssetView.ViewerClaims?,
): StreamedMedia {
  val media = remember(src, stream, viewerClaims) { StreamedMedia(src, stream, viewerClaims) }
  LaunchedEffect(media, captions) {
    media.cues = emptyList()
    media.activeCue = null
    media.showCaptions = true
    val url = (if (captions) media.resourceUrl("captions") else null) ?: return@LaunchedEffect
    media.cues = withContext(Dispatchers.IO) {
      try {
        captionsHttpClient.newCall(Request.Builder().url(url).build()).execute().use { response ->
          if (!response.isSuccessful) emptyList()
          else response.body?.string()?.let(WebVTTCue::parse).orEmpty()
        }
      } catch (_: IOException) {
        emptyList()
      }
    }
  }
  return media
}

@Composable
private fun CaptionsToggle(media: StreamedMedia, label: String, modifier: Modifier) {
  IconButton(
    onClick = { media.showCaptions = !media.showCaptions },
    modifier = modifier
      .size(32.dp)
      .background(Color.Black.copy(alpha = 0.55f), CircleShape)
      .semantics { contentDescription = label },
  ) {
    val icons = LocalCalmLensIcons.current
    IconView(if (media.showCaptions) icons.captions else icons.captionsOff, Modifier.size(20.dp), tint = Color.White)
  }
}

/**
 * Plays a CalmLens video asset (`stream` HLS playlist with `rendered` fallback) and overlays
 * WebVTT captions when available, or hands the active URL and fallback trigger to a custom [player].
 */
@Composable
public fun CalmLensVideo(
  src: String,
  modifier: Modifier = Modifier,
  stream: Boolean = true,
  captions: Boolean = true,
  alt: String? = null,
  viewerClaims: AssetView.ViewerClaims? = LocalCalmLensViewerClaims.current,
  messages: CalmLensMessages = CalmLensMessages.viewer,
  player: (@Composable (url: String, streaming: Boolean, onError: () -> Unit) -> Unit)? = null,
): Unit {
  val style = LocalCalmLensStyle.current
  val media = rememberStreamedMedia(src, stream, captions, viewerClaims)
  val currentMedia by rememberUpdatedState(media)
  var videoViewRef by remember { mutableStateOf<VideoView?>(null) }

  if (player == null) {
    LaunchedEffect(videoViewRef, media, media.cues) {
      val view = videoViewRef ?: return@LaunchedEffect
      media.followCaptions { runCatching { view.currentPosition / 1000.0 }.getOrDefault(0.0) }
    }
    DisposableEffect(Unit) {
      onDispose {
        runCatching { videoViewRef?.stopPlayback() }
        videoViewRef = null
      }
    }
  }

  Box(
    modifier
      .clip(RoundedCornerShape(style.cornerRadius()))
      .background(style.surfaceColor())
      .testTag("calmlens.video")
      .semantics { contentDescription = alt ?: messages["videoLabel"] },
  ) {
    val targetUrl = media.url
    if (targetUrl != null) {
      if (player != null) {
        player(targetUrl, media.streaming) { media.failed() }
      } else {
        var attachedUrl by remember { mutableStateOf<String?>(null) }
        AndroidView(
          factory = { context ->
            VideoView(context).apply {
              val controller = MediaController(context)
              controller.setAnchorView(this)
              setMediaController(controller)
              setOnErrorListener { _, _, _ -> currentMedia.failed() }
              videoViewRef = this
            }
          },
          update = { view ->
            videoViewRef = view
            if (attachedUrl != targetUrl) {
              attachedUrl = targetUrl
              view.setVideoURI(Uri.parse(targetUrl))
              view.start()
            }
          },
          modifier = Modifier.fillMaxSize(),
        )
      }
    }
    if (media.showCaptions && media.activeCue != null) {
      Text(
        media.activeCue ?: "",
        modifier = Modifier
          .align(Alignment.BottomCenter)
          .padding(horizontal = 12.dp, vertical = 40.dp)
          .background(Color.Black.copy(alpha = 0.75f), RoundedCornerShape(6.dp))
          .padding(horizontal = 10.dp, vertical = 6.dp)
          .testTag("calmlens.video.caption"),
        color = Color.White,
        style = MaterialTheme.typography.bodySmall,
        fontWeight = FontWeight.Medium,
        textAlign = TextAlign.Center,
      )
    }
    if (media.cues.isNotEmpty() && player == null) {
      CaptionsToggle(media, messages["captions"], Modifier.align(Alignment.TopEnd).padding(8.dp).testTag("calmlens.video.captions-toggle"))
    }
  }
}

/**
 * Plays a CalmLens audio asset (`stream` HLS playlist with `rendered` fallback) through its
 * waveform, which is its controls, with WebVTT captions when available, or hands the active URL and
 * fallback trigger to a custom [player] below the waveform's picture. The waveform's shape comes from
 * the asset's info.
 */
@Composable
public fun CalmLensAudio(
  src: String,
  modifier: Modifier = Modifier,
  stream: Boolean = true,
  captions: Boolean = true,
  waveform: Boolean = true,
  alt: String? = null,
  viewerClaims: AssetView.ViewerClaims? = LocalCalmLensViewerClaims.current,
  messages: CalmLensMessages = CalmLensMessages.viewer,
  player: (@Composable (url: String, streaming: Boolean, onError: () -> Unit) -> Unit)? = null,
): Unit {
  val transport = LocalCalmLensTransport.current
  val info by produceState<JsonObject?>(null, src, viewerClaims, transport, waveform) {
    value = null
    if (!waveform || src.isEmpty()) return@produceState
    value = withContext(Dispatchers.IO) {
      try {
        AssetView.fetchInfo(src, viewerClaims, transport)
      } catch (_: CalmLensException) {
        // It still plays and seeks, along a plain line.
        null
      }
    }
  }
  AudioContent(src, modifier, stream, captions, waveform, alt ?: messages["audioLabel"], viewerClaims, messages, info, player = player)
}

/** An audio asset's player, for the audio view and, with what it knows of the asset, the asset view. */
@Composable
internal fun AudioContent(
  src: String,
  modifier: Modifier,
  stream: Boolean,
  captions: Boolean,
  waveform: Boolean,
  label: String,
  viewerClaims: AssetView.ViewerClaims?,
  messages: CalmLensMessages,
  info: JsonObject?,
  onFailed: () -> Unit = {},
  onLoaded: () -> Unit = {},
  player: (@Composable (url: String, streaming: Boolean, onError: () -> Unit) -> Unit)? = null,
) {
  val style = LocalCalmLensStyle.current
  val context = LocalContext.current.applicationContext
  val media by rememberUpdatedState(rememberStreamedMedia(src, stream, captions, viewerClaims))
  val currentOnFailed by rememberUpdatedState(onFailed)
  val currentOnLoaded by rememberUpdatedState(onLoaded)
  // The same player beneath a fresh URL, so it carries on from where it was.
  val audio = remember(assetUrlOf(src)) {
    AudioPlayback(context, onError = { media.failed() }, onFailed = { currentOnFailed() }, onLoaded = { currentOnLoaded() })
  }
  val targetUrl = media.url

  if (player == null) {
    LaunchedEffect(audio, targetUrl) { targetUrl?.let(audio::load) }
    LaunchedEffect(audio, media, media.cues) { media.followCaptions { audio.position.toDouble() } }
    LifecycleStartEffect(audio) { onStopOrDispose { audio.pause() } }
  }
  DisposableEffect(audio) { onDispose { audio.release() } }

  val content = info?.objectAt("content")
  val peaks = remember(content) {
    content?.objectAt("rendered")?.get("peaks")?.takeIf { it.isJsonArray }?.asJsonArray?.mapNotNull { runCatching { it.asDouble }.getOrNull() }.orEmpty()
  }
  // Its picture, for an asset processed before there were peaks.
  val stillUrl = if (waveform && content != null && peaks.isEmpty()) media.resourceUrl("preview") else null
  val shape = @Composable { played: Float, art: Modifier ->
    when {
      !waveform -> Line(played, art)
      stillUrl != null -> RemoteImage(stillUrl, null, LocalCalmLensImageLoader.current, art, contentScale = ContentScale.FillBounds)
      else -> WaveformArt(peaks, played, art)
    }
  }

  Column(
    modifier
      .fillMaxWidth()
      .clip(RoundedCornerShape(style.cornerRadius()))
      .background(style.surfaceColor())
      .padding(12.dp)
      .testTag("calmlens.audio")
      .semantics { contentDescription = label },
    verticalArrangement = Arrangement.spacedBy(8.dp),
  ) {
    if (player != null) {
      if (waveform) shape(0f, Modifier.fillMaxWidth().height(64.dp).testTag("calmlens.audio.waveform"))
      if (targetUrl != null) player(targetUrl, media.streaming) { media.failed() }
      return@Column
    }
    if (media.cues.isNotEmpty()) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(
          media.activeCue?.takeIf { media.showCaptions } ?: "",
          Modifier.weight(1f).testTag("calmlens.audio.caption"),
          color = style.textColor(),
          style = MaterialTheme.typography.bodyMedium,
        )
        CaptionsToggle(media, messages["captions"], Modifier.testTag("calmlens.audio.captions-toggle"))
      }
    }
    val known = content?.get("durationSeconds")?.takeIf { it.isJsonPrimitive }?.let { runCatching { it.asDouble }.getOrNull() } ?: 0.0
    val options = TimelineOptions(
      currentTime = audio.position.toDouble(),
      duration = if (audio.duration > 0f) audio.duration.toDouble() else known,
      playing = audio.playing,
      disabled = targetUrl == null,
      messages = messages,
      onSeek = { audio.seekTo(it.toFloat()) },
      onPlayingChange = { if (it) audio.play() else audio.pause() },
      waiting = audio.waiting,
      failed = audio.failed,
    )
    TimelineControl(options, "calmlens.audio", height = if (waveform) 64.dp else 44.dp, root = "calmlens.audio.waveform", art = shape)
  }
}

private fun JsonObject.objectAt(key: String): JsonObject? = get(key)?.takeIf { it.isJsonObject }?.asJsonObject

/** The track without a waveform. */
@Composable
private fun Line(played: Float, modifier: Modifier) {
  val style = LocalCalmLensStyle.current
  Box(modifier, contentAlignment = Alignment.CenterStart) {
    Box(Modifier.fillMaxWidth().height(5.dp).background(style.textColor().copy(alpha = 0.5f), CircleShape))
    Box(Modifier.fillMaxWidth(played).height(5.dp).background(style.accentColor(), CircleShape))
  }
}

/** Plays one asset's audio with the platform's player; its times are in seconds. */
@Stable
private class AudioPlayback(
  private val context: Context,
  /** Whether there's another file to load after a failure. */
  private val onError: () -> Boolean,
  private val onFailed: () -> Unit,
  private val onLoaded: () -> Unit,
) {
  private val audioManager = context.getSystemService(AudioManager::class.java)
  private val attributes = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_MEDIA)
    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
    .build()
  private val focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
    .setAudioAttributes(attributes)
    .setOnAudioFocusChangeListener { if (it < 0) pause() }
    .build()
  private val handler = Handler(Looper.getMainLooper())
  private var player: MediaPlayer? = null
  private var prepared by mutableStateOf(false)
  private var buffering by mutableStateOf(false)
  private var url: String? = null

  /** Whether it was playing when it failed. */
  private var resumes = false

  /** Playing, or about to once the audio is ready. */
  var playing by mutableStateOf(false)
    private set
  var failed by mutableStateOf(false)
    private set
  val waiting: Boolean get() = playing && (!prepared || buffering)
  var position by mutableFloatStateOf(0f)
    private set
  var duration by mutableFloatStateOf(0f)
    private set

  private val tick = object : Runnable {
    override fun run() {
      val current = player?.takeIf { prepared && playing } ?: return
      position = current.currentPosition / 1000f
      handler.postDelayed(this, 33)
    }
  }

  /** Loads a URL, carrying on from where the one before it failed. */
  fun load(url: String) {
    close()
    this.url = url
    failed = false
    playing = playing || resumes
    resumes = false
    val next = MediaPlayer()
    player = next
    next.setAudioAttributes(attributes)
    next.setOnPreparedListener {
      prepared = true
      duration = maxOf(next.duration, 0) / 1000f
      if (position > 0f) next.seekTo((position * 1000).toInt())
      if (playing) start()
      onLoaded()
    }
    next.setOnInfoListener { _, what, _ ->
      if (what == MediaPlayer.MEDIA_INFO_BUFFERING_START) buffering = true
      if (what == MediaPlayer.MEDIA_INFO_BUFFERING_END) buffering = false
      true
    }
    next.setOnCompletionListener {
      pause()
      position = 0f
      next.seekTo(0)
    }
    next.setOnErrorListener { _, _, _ ->
      fail()
      true
    }
    try {
      next.setDataSource(context, Uri.parse(url))
      next.prepareAsync()
    } catch (_: IOException) {
      fail()
    }
  }

  private fun fail() {
    close()
    if (onError()) return
    val was = playing
    pause()
    resumes = was
    failed = true
    onFailed()
  }

  fun play() {
    playing = true
    if (failed) url?.let(::load)
    if (prepared) start()
  }

  private fun start() {
    if (audioManager.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
      playing = false
      return
    }
    player?.start()
    handler.removeCallbacks(tick)
    handler.post(tick)
  }

  fun pause() {
    resumes = false
    if (!playing) return
    playing = false
    handler.removeCallbacks(tick)
    if (prepared) player?.pause()
    audioManager.abandonAudioFocusRequest(focus)
  }

  fun seekTo(seconds: Float) {
    position = if (duration > 0f) seconds.coerceIn(0f, duration) else maxOf(seconds, 0f)
    // Until it's ready it only knows where to start.
    if (prepared) player?.seekTo((position * 1000).toLong(), MediaPlayer.SEEK_CLOSEST)
  }

  private fun close() {
    handler.removeCallbacks(tick)
    prepared = false
    buffering = false
    player?.release()
    player = null
  }

  fun release() {
    pause()
    close()
  }
}
