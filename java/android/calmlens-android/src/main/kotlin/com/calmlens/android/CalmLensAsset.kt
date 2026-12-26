package com.calmlens.android

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import com.calmlens.ErrorCodes
import com.calmlens.Transport
import com.calmlens.app.AssetView
import com.calmlens.exception.CalmLensException
import com.google.gson.JsonObject
import java.io.ByteArrayInputStream
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.OkHttpClient
import okhttp3.Request

/** Loads an image from a URL; the asset view uses the cached OkHttp loader by default. */
public fun interface CalmLensImageLoader {
  /** The image, or null when it couldn't be loaded. */
  public suspend fun load(url: String): ImageBitmap?
}

/** Where a player was when it failed, so it resumes there beneath a fresh URL or the file. */
public data class MediaPlayback(val positionSeconds: Double = 0.0, val playing: Boolean = false)

/**
 * A video or audio file or stream for the app's player, with what to tell the view as it plays.
 *
 * @property kind `video` or `audio`
 * @property url what to play: the adaptive stream (an HLS playlist, which ExoPlayer plays) when it is
 *   ready, or the rendered file; when the stream fails the view hands the player the file
 * @property streaming whether [url] is the HLS stream
 * @property poster the preview still, if any: a video's poster or an audio waveform
 * @property peaks audio's waveform peaks from 0 to 1
 * @property captions WebVTT captions when available
 * @property alt describes the media
 * @property resumeFrom where to resume once [url] has loaded, after a failure
 * @property failed call when the player fails, with where it was: a stream gives way to the file; a
 *   file plays again once beneath a fresh asset URL from `onExpired`, and otherwise the CDN decides
 *   between the unavailable and age notices
 * @property loaded call once the player has loaded [url], so a later expiry can fetch a fresh URL again
 */
public class CalmLensMediaSource internal constructor(
  public val kind: String,
  public val url: String,
  public val streaming: Boolean,
  public val poster: String?,
  public val peaks: List<Double>?,
  public val captions: AssetView.Captions?,
  public val alt: String,
  public val resumeFrom: MediaPlayback?,
  public val failed: (MediaPlayback?) -> Unit,
  public val loaded: () -> Unit,
)

/**
 * Shows an asset from its asset URL (public, or signed by your server): images at the width that
 * covers the view, over a blurred placeholder; video and audio in the app's [player]; without one,
 * audio through its waveform, and video as its preview still with a button that opens it; documents,
 * text and spreadsheets in their viewers. With [onOpen], files that don't show here are their preview
 * still with a button that opens them. A signed URL
 * that expires is replaced by a fresh one from [onExpired]. Age-restricted content stays behind its
 * notice until the viewer reveals it; content the CDN refuses shows the unavailable notice. Test
 * tags: `asset.image`, `asset.unavailable`, `asset.age-gate`, `asset.reveal` and `asset.open`.
 */
@Composable
public fun CalmLensAsset(
  src: String,
  modifier: Modifier = Modifier,
  alt: String? = null,
  options: AssetView.Options = AssetView.Options.DEFAULT,
  messages: CalmLensMessages = CalmLensMessages.uploader,
  transport: Transport? = LocalCalmLensTransport.current,
  imageLoader: CalmLensImageLoader = LocalCalmLensImageLoader.current,
  onExpired: (suspend () -> String)? = null,
  onOpen: ((String) -> Unit)? = null,
  player: (@Composable (CalmLensMediaSource) -> Unit)? = null,
) {
  val envClaims = LocalCalmLensViewerClaims.current
  val effectiveOptions = remember(options, envClaims) {
    if (options.viewerClaims() == null && envClaims != null) options.withViewerClaims(envClaims) else options
  }
  val scope = rememberCoroutineScope()
  val expired by rememberUpdatedState(onExpired)
  val openHandler by rememberUpdatedState(onOpen)
  val state = remember(src, effectiveOptions.viewerClaims(), transport) {
    AssetState(src, effectiveOptions.viewerClaims(), transport, scope) { expired?.invoke() }
      .also { it.refreshes = expired != null }
  }
  state.refreshes = onExpired != null
  LaunchedEffect(state) { state.load() }
  AssetContent(state, modifier, alt, effectiveOptions, messages, imageLoader, openHandler, player)
}

@Composable
internal fun AssetContent(
  state: AssetState,
  modifier: Modifier,
  alt: String?,
  options: AssetView.Options,
  messages: CalmLensMessages,
  imageLoader: CalmLensImageLoader,
  onOpen: ((String) -> Unit)?,
  player: (@Composable (CalmLensMediaSource) -> Unit)?,
) {
  val style = LocalCalmLensStyle.current
  val view = AssetView.resolve(state.src, state.shownInfo, state.unavailable || state.failed, options.withViewerClaims(state.claims))
  val description = alt ?: state.info?.get("altText")?.takeIf { it.isJsonPrimitive }?.asString ?: ""
  val context = LocalContext.current
  val open = onOpen ?: { url: String ->
    try {
      context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
    }
  }
  val extracted = state.shownInfo?.get("content")?.takeIf { it.isJsonObject }?.asJsonObject
    ?.get("extractedText")?.takeIf { it.isJsonObject }?.asJsonObject?.get("content")?.takeIf { it.isJsonPrimitive }?.asString
  when {
    view.kind() == "text" -> {
      var text by remember(state.src, state.claims, extracted) { mutableStateOf(extracted) }
      LaunchedEffect(state.src, state.claims, extracted) {
        if (extracted == null) {
          try {
            text = state.fetchText()
            state.loaded()
          } catch (failure: Exception) {
            if (failure is kotlinx.coroutines.CancellationException) throw failure
            state.resourceFailed()
          }
        }
      }
      text?.let { CalmLensText(it, modifier) } ?: androidx.compose.material3.CircularProgressIndicator()
      return
    }
    view.kind() == "spreadsheet" && extracted != null -> return CalmLensSpreadsheet(extracted, modifier, messages = messages)
    view.kind() == "document" && onOpen == null && view.src() != null ->
      return CalmLensDocument(view.src(), modifier, messages = messages)
    view.kind() == "audio" && player == null && onOpen == null && (view.stream() ?: view.src()) != null ->
      return AudioContent(
        state.src, modifier, stream = view.stream() != null, captions = true, waveform = true,
        label = description.ifEmpty { CalmLensMessages.viewer["audioLabel"] }, viewerClaims = state.claims, messages = messages,
        info = state.shownInfo, onFailed = state::resourceFailed, onLoaded = state::loaded,
      )
  }
  val ratio = view.width()?.let { width -> view.height()?.takeIf { it > 0 }?.let { width.toFloat() / it } }
  val shape = RoundedCornerShape(style.cornerRadius())
  Box(
    modifier.fillMaxWidth()
      .then(if (ratio != null) Modifier.ratioWithin(ratio) else Modifier.heightIn(min = 160.dp))
      .clip(shape)
      .background(style.surfaceColor()),
  ) {
    val media = if (player != null && (view.kind() == "video" || view.kind() == "audio")) mediaSource(view, description, state) else null
    if (media != null && player != null) {
      key(media.url, media.resumeFrom) { player(media) }
    } else when (view.kind()) {
      "pending" -> Placeholder(view.placeholderUrl(), imageLoader)
      "unavailable" -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Text(messages["unavailable"], Modifier.testTag("asset.unavailable"), color = style.textColor())
      }
      "age-restricted" -> {
        Placeholder(view.placeholderUrl(), imageLoader)
        Notice {
          Text(messages["sensitiveTitle"], Modifier.testTag("asset.age-gate"), color = Color.White, style = MaterialTheme.typography.titleSmall)
          Text(messages["sensitiveBody"], color = Color.White)
          Button(onClick = { state.reveal() }, modifier = Modifier.testTag("asset.reveal"), colors = style.buttonColors()) {
            Text(messages["reveal"])
          }
        }
      }
      "image", "website" -> {
        Placeholder(view.placeholderUrl(), imageLoader)
        ResponsiveImage(view, description, imageLoader, state)
        view.link()?.let { link ->
          val host = Uri.parse(link).host ?: link
          Button(
            onClick = { open(link) },
            Modifier.align(Alignment.BottomEnd).padding(8.dp).testTag("asset.open"),
            colors = style.buttonColors(),
          ) { Text(messages.format("openWebsite", "host" to host)) }
        }
      }
      else -> {
        val still = view.poster() ?: view.still() ?: view.waveformUrl()
        if (still != null) RemoteImage(still, description, imageLoader, Modifier.fillMaxSize())
        val target = view.stream() ?: view.src()
        val label = when (view.kind()) {
          "video", "audio" -> messages["play"]
          "document" -> messages["openDocument"]
          else -> messages["open"]
        }
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
          Button(onClick = { open(target ?: state.src) }, Modifier.testTag("asset.open"), colors = style.buttonColors()) { Text(label) }
        }
      }
    }
  }
}

/** What the app's player plays: the stream until it fails, then the file. */
private fun mediaSource(view: AssetView, description: String, state: AssetState): CalmLensMediaSource? {
  val stream = view.stream()?.takeIf { it != state.failedStream }
  val url = stream ?: view.src() ?: return null
  return CalmLensMediaSource(
    kind = view.kind(),
    url = url,
    streaming = stream != null,
    poster = view.poster() ?: view.waveformUrl(),
    peaks = view.peaks(),
    captions = view.captions(),
    alt = description,
    resumeFrom = state.resume,
    failed = { playback -> state.mediaFailed(playback, stream) },
    loaded = { state.loaded() },
  )
}

/**
 * One asset view's connection to the CDN, as JavaScript's `AssetSession`: it reads the asset's info,
 * retries a resource that failed once beneath a fresh asset URL from `onExpired`, and then, or
 * without `onExpired`, asks the CDN again whether the viewer may see the asset.
 */
internal class AssetState(
  src: String,
  claims: AssetView.ViewerClaims?,
  private val transport: Transport?,
  private val scope: CoroutineScope,
  private val onExpired: suspend () -> String?,
) {
  /** Whether the app gave `onExpired`. */
  var refreshes = false
  var src by mutableStateOf(src)
    private set
  var claims by mutableStateOf(claims)
    private set
  var info by mutableStateOf<JsonObject?>(null)
    private set

  /** The availability the CDN gave when a resource failed, over the info's. */
  private var availability by mutableStateOf<String?>(null)

  /** The CDN refused the asset, or its URL expired with no fresh one. */
  var unavailable by mutableStateOf(false)
    private set

  /** The asset is available but what was shown of it failed to load. */
  var failed by mutableStateOf(false)
    private set

  /** The stream that failed, after which the file plays. */
  var failedStream by mutableStateOf<String?>(null)
    private set

  /** Where the player resumes after a failure. */
  var resume by mutableStateOf<MediaPlayback?>(null)
    private set
  private var refreshing = false

  /** The info with the CDN's later answer about availability. */
  val shownInfo: JsonObject?
    get() {
      val shown = info ?: return null
      val override = availability ?: return shown
      return shown.deepCopy().apply { addProperty("availability", override) }
    }

  suspend fun fetchText(): String {
    val url = src
    val viewer = claims
    return withContext(Dispatchers.IO) { AssetView.fetchText(url, viewer, transport) }
  }

  private suspend fun fetch(): JsonObject = withContext(Dispatchers.IO) { AssetView.fetchInfo(src, claims, transport) }

  suspend fun load() {
    try {
      info = fetch()
      unavailable = false
    } catch (refused: CalmLensException) {
      refused(refused)
    }
  }

  /** Shows age-restricted content: the viewer confirmed their age. */
  fun reveal() {
    claims = AssetView.ViewerClaims(claims?.region(), true)
    availability = null
    scope.launch { load() }
  }

  /** A resource that was shown failed to load. */
  fun resourceFailed() {
    scope.launch { checkFailed() }
  }

  private suspend fun checkFailed() {
    if (unavailable || failed) return
    if (refreshes && !refreshing) {
      val previous = src
      val fresh = refresh() ?: return
      // The same URL won't load again: check availability as if there were nothing to refresh.
      if (fresh == previous) checkFailed() else load()
      return
    }
    try {
      val answer = fetch().get("availability")?.takeIf { it.isJsonPrimitive }?.asString ?: "unavailable"
      if (answer == "available") failed = true else availability = answer
    } catch (refused: CalmLensException) {
      refused(refused)
    }
  }

  /** A resource loaded: a later failure may refresh the asset URL again. */
  fun loaded() {
    refreshing = false
  }

  /** The app's player failed: a stream gives way to the file, a file is a failed resource. */
  fun mediaFailed(playback: MediaPlayback?, stream: String?) {
    resume = playback ?: MediaPlayback()
    if (stream != null) failedStream = stream else resourceFailed()
  }

  /** A fresh asset URL from `onExpired`, or null (showing the unavailable notice) without one. */
  private suspend fun refresh(): String? {
    if (!refreshes) {
      unavailable = true
      return null
    }
    refreshing = true
    val fresh = try {
      onExpired()
    } catch (failure: CancellationException) {
      throw failure
    } catch (_: Exception) {
      null
    }
    if (fresh.isNullOrEmpty()) {
      unavailable = true
      return null
    }
    src = fresh
    return fresh
  }

  /** The info couldn't be read: an expired signed URL is refreshed, anything else is unavailable. */
  private suspend fun refused(error: CalmLensException) {
    if (error.code == ErrorCodes.SIGNED_URL_EXPIRED && refreshes && !refreshing) {
      if (refresh() != null) load()
      return
    }
    if (error.code == ErrorCodes.VIEWER_AGE_CONFIRMATION_REQUIRED) {
      availability = "age-restricted"
      if (info == null) info = JsonObject().apply { addProperty("availability", "age-restricted") }
    } else {
      unavailable = true
    }
  }
}

@Composable
private fun Notice(content: @Composable () -> Unit) {
  Column(
    Modifier.fillMaxSize().background(Color.Black.copy(alpha = 0.45f)).padding(12.dp),
    verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
    horizontalAlignment = Alignment.CenterHorizontally,
  ) { content() }
}

@Composable
private fun Placeholder(url: String?, loader: CalmLensImageLoader) {
  if (url != null) RemoteImage(url, "", loader, Modifier.fillMaxSize().blur(20.dp), contentScale = ContentScale.Crop)
}

/** The image at the smallest width that covers the view, or its only URL. */
@Composable
private fun ResponsiveImage(view: AssetView, description: String, loader: CalmLensImageLoader, state: AssetState) {
  BoxWithConstraints(
    Modifier.fillMaxSize().testTag("asset.image").semantics {
      contentDescription = description
      role = Role.Image
    },
  ) {
    val pixels = with(LocalDensity.current) { maxWidth.toPx() }
    val sources = view.sources()
    val url = if (sources.isNullOrEmpty()) view.src() else (sources.firstOrNull { it.width() >= pixels } ?: sources.last()).src()
    RemoteImage(url, null, loader, Modifier.fillMaxSize(), loaded = state::loaded, failed = state::resourceFailed)
  }
}

@Composable
internal fun RemoteImage(
  url: String,
  description: String?,
  loader: CalmLensImageLoader,
  modifier: Modifier,
  loaded: () -> Unit = {},
  failed: () -> Unit = {},
  contentScale: ContentScale = ContentScale.Fit,
  /** Told the image's width over its height once it has loaded. */
  measured: (Float) -> Unit = {},
) {
  val currentMeasured by rememberUpdatedState(measured)
  val currentLoaded by rememberUpdatedState(loaded)
  val currentFailed by rememberUpdatedState(failed)
  val bitmap by produceState<ImageBitmap?>(null, url, loader) {
    value = loader.load(url)?.also { if (it.width > 0 && it.height > 0) currentMeasured(it.width.toFloat() / it.height) }
    if (value == null) currentFailed() else currentLoaded()
  }
  bitmap?.let { Image(it, description, modifier, contentScale = contentScale) }
}

/** Loads, downsamples, EXIF-orients, and caches remote images with OkHttp + [LruCache]. */
public object HttpImageLoader : CalmLensImageLoader {
  private const val MAX_DIMENSION = 2048
  private const val CACHE_BYTES = 32 * 1024 * 1024

  private val client: OkHttpClient by lazy {
    OkHttpClient.Builder()
      .connectTimeout(15, TimeUnit.SECONDS)
      .readTimeout(30, TimeUnit.SECONDS)
      .build()
  }

  private val cache = object : LruCache<String, Bitmap>(CACHE_BYTES) {
    override fun sizeOf(key: String, value: Bitmap): Int = value.allocationByteCount
  }

  override suspend fun load(url: String): ImageBitmap? {
    cache.get(url)?.let { return it.asImageBitmap() }
    return withContext(Dispatchers.IO) {
      cache.get(url)?.let { return@withContext it.asImageBitmap() }
      val bytes = read(url) ?: return@withContext null
      val decoded = decodeSampledOriented(bytes, MAX_DIMENSION) ?: return@withContext null
      cache.put(url, decoded)
      decoded.asImageBitmap()
    }
  }

  /** The file at a web address, or null when it couldn't be read. It blocks. */
  internal fun read(url: String): ByteArray? = try {
    client.newCall(Request.Builder().url(url).build()).execute().use { if (it.isSuccessful) it.body?.bytes() else null }
  } catch (_: IOException) {
    null
  }

  /** The image's size as it's seen, which a camera's photo is turned to, or null when it isn't one. */
  internal fun sizeOf(bytes: ByteArray): IntSize? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null
    return if (orientationOf(bytes) >= ExifInterface.ORIENTATION_TRANSPOSE) {
      IntSize(bounds.outHeight, bounds.outWidth)
    } else {
      IntSize(bounds.outWidth, bounds.outHeight)
    }
  }

  private fun orientationOf(bytes: ByteArray): Int = runCatching {
    ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
  }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)

  internal fun decodeSampledOriented(bytes: ByteArray, maxDimension: Int): Bitmap? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    var sampleSize = 1
    while (bounds.outWidth / sampleSize > maxDimension || bounds.outHeight / sampleSize > maxDimension) {
      sampleSize *= 2
    }
    val bitmap = BitmapFactory.decodeByteArray(
      bytes,
      0,
      bytes.size,
      BitmapFactory.Options().apply { inSampleSize = sampleSize },
    ) ?: return null
    val matrix = Matrix()
    when (orientationOf(bytes)) {
      ExifInterface.ORIENTATION_ROTATE_90 -> matrix.postRotate(90f)
      ExifInterface.ORIENTATION_ROTATE_180 -> matrix.postRotate(180f)
      ExifInterface.ORIENTATION_ROTATE_270 -> matrix.postRotate(270f)
      ExifInterface.ORIENTATION_FLIP_HORIZONTAL -> matrix.preScale(-1f, 1f)
      ExifInterface.ORIENTATION_FLIP_VERTICAL -> matrix.preScale(1f, -1f)
      ExifInterface.ORIENTATION_TRANSPOSE -> matrix.apply { postRotate(90f) }.postScale(-1f, 1f)
      ExifInterface.ORIENTATION_TRANSVERSE -> matrix.apply { postRotate(270f) }.postScale(-1f, 1f)
      else -> return bitmap
    }
    val rotated = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
    if (rotated !== bitmap) bitmap.recycle()
    return rotated
  }
}

/**
 * The media's aspect ratio where the app leaves the height free, else the size the app gives, which
 * the media fits inside: unlike `aspectRatio`, never larger than the app's constraints.
 */
private fun Modifier.ratioWithin(ratio: Float): Modifier = layout { measurable, constraints ->
  val width = if (constraints.hasBoundedWidth) constraints.maxWidth else (constraints.maxHeight * ratio).roundToInt()
  val height = (width / ratio).roundToInt().coerceIn(constraints.minHeight, constraints.maxHeight)
  val placeable = measurable.measure(Constraints.fixed(width, height))
  layout(width, height) { placeable.place(0, 0) }
}
