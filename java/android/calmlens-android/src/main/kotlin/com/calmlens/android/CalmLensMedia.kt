package com.calmlens.android

import android.net.Uri
import android.widget.MediaController
import android.widget.VideoView
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.fillMaxSize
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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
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
import com.calmlens.app.AssetView
import com.calmlens.internal.CdnUrls
import com.calmlens.internal.Json
import com.calmlens.models.ImageTransformOptions
import com.google.gson.JsonObject
import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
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
  val base = remember(src) { if (src.isEmpty()) "" else assetUrlOf(src) }
  var fallbackToFile by remember(src, stream, viewerClaims) { mutableStateOf(false) }

  val streamUrl = remember(base, stream, fallbackToFile, viewerClaims) {
    if (!stream || fallbackToFile || base.isEmpty()) null
    else runCatching { buildAssetLocationUrl(base, "hls", claims = viewerClaims) }.getOrNull()
  }
  val renderedUrl = remember(base, viewerClaims) {
    if (base.isEmpty()) null
    else runCatching { buildAssetLocationUrl(base, "rendered", claims = viewerClaims) }.getOrNull()
  }
  val captionsUrl = remember(base, captions, viewerClaims) {
    if (!captions || base.isEmpty()) null
    else runCatching { buildAssetLocationUrl(base, "captions", claims = viewerClaims) }.getOrNull()
  }

  var cues by remember(captionsUrl) { mutableStateOf<List<WebVTTCue>>(emptyList()) }
  var activeCue by remember(captionsUrl) { mutableStateOf<String?>(null) }
  var showCaptions by remember(captionsUrl) { mutableStateOf(true) }
  var videoViewRef by remember { mutableStateOf<VideoView?>(null) }

  LaunchedEffect(captionsUrl) {
    cues = emptyList()
    activeCue = null
    val url = captionsUrl ?: return@LaunchedEffect
    val parsed = withContext(Dispatchers.IO) {
      try {
        captionsHttpClient.newCall(Request.Builder().url(url).build()).execute().use { response ->
          if (!response.isSuccessful) emptyList()
          else response.body?.string()?.let(WebVTTCue::parse).orEmpty()
        }
      } catch (_: IOException) {
        emptyList()
      }
    }
    cues = parsed
  }

  val targetUrl = streamUrl ?: renderedUrl
  val isStreaming = streamUrl != null
  val onStreamError = {
    if (streamUrl != null && !fallbackToFile) fallbackToFile = true
  }

  if (player == null) {
    LaunchedEffect(videoViewRef, cues) {
      val view = videoViewRef ?: return@LaunchedEffect
      if (cues.isEmpty()) {
        activeCue = null
        return@LaunchedEffect
      }
      while (isActive) {
        val seconds = runCatching { view.currentPosition / 1000.0 }.getOrDefault(0.0)
        activeCue = cues.firstOrNull { seconds >= it.startSeconds && seconds <= it.endSeconds }?.text
        delay(200)
      }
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
    if (targetUrl != null) {
      if (player != null) {
        player(targetUrl, isStreaming, onStreamError)
      } else {
        var attachedUrl by remember { mutableStateOf<String?>(null) }
        AndroidView(
          factory = { context ->
            VideoView(context).apply {
              val controller = MediaController(context)
              controller.setAnchorView(this)
              setMediaController(controller)
              setOnErrorListener { _, _, _ ->
                if (streamUrl != null && !fallbackToFile) {
                  fallbackToFile = true
                  true
                } else {
                  false
                }
              }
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
    if (showCaptions && activeCue != null) {
      Text(
        activeCue ?: "",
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
    if (cues.isNotEmpty() && player == null) {
      IconButton(
        onClick = { showCaptions = !showCaptions },
        modifier = Modifier
          .align(Alignment.TopEnd)
          .padding(8.dp)
          .size(32.dp)
          .background(Color.Black.copy(alpha = 0.55f), CircleShape)
          .testTag("calmlens.video.captions-toggle")
          .semantics { contentDescription = messages["captions"] },
      ) {
        Text(
          "CC",
          color = if (showCaptions) Color.White else Color.White.copy(alpha = 0.55f),
          style = MaterialTheme.typography.labelSmall,
          fontWeight = FontWeight.Bold,
        )
      }
    }
  }
}
