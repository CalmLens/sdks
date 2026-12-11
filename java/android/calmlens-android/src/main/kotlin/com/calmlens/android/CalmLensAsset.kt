package com.calmlens.android

import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.BitmapFactory
import android.net.Uri
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.calmlens.Transport
import com.calmlens.app.AssetView
import com.calmlens.exception.CalmLensException
import com.google.gson.JsonObject
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Loads an image from a URL; the asset view uses the platform's HTTP by default. */
public fun interface CalmLensImageLoader {
  /** The image, or null when it couldn't be loaded. Called off the main thread. */
  public fun load(url: String): ImageBitmap?
}

/**
 * Shows an asset from its asset URL (public, or signed by your server): images at the width that
 * covers the view, over a blurred placeholder; video, audio, documents, text and spreadsheets as
 * their preview still with a button that opens them (in the device's player or viewer, or through
 * [onOpen]). Age-restricted content stays behind its notice until the viewer reveals it; content the
 * CDN refuses shows the unavailable notice. Test tags: `asset.image`, `asset.unavailable`,
 * `asset.age-gate`, `asset.reveal` and `asset.open`.
 *
 * @param src the asset URL (`getAssetUrl`, or signed by your server)
 * @param alt describes the content; the asset's own alt text by default, `""` for decorative
 * @param options the display, viewer claims, lens, transform, widths and streaming
 * @param onOpen opens video, audio, documents and other files; an `ACTION_VIEW` intent by default
 */
@Composable
public fun CalmLensAsset(
  src: String,
  modifier: Modifier = Modifier,
  alt: String? = null,
  options: AssetView.Options = AssetView.Options.DEFAULT,
  messages: CalmLensMessages = CalmLensMessages.uploader,
  transport: Transport? = null,
  imageLoader: CalmLensImageLoader = HttpImageLoader,
  onOpen: ((String) -> Unit)? = null,
) {
  var claims by remember(src, options) { mutableStateOf(options.viewerClaims()) }
  var info by remember(src) { mutableStateOf<JsonObject?>(null) }
  var unavailable by remember(src) { mutableStateOf(false) }
  LaunchedEffect(src, claims) {
    try {
      info = withContext(Dispatchers.IO) { AssetView.fetchInfo(src, claims, transport) }
      unavailable = false
    } catch (refused: CalmLensException) {
      unavailable = true
    }
  }
  val view = AssetView.resolve(src, info, unavailable, options.withViewerClaims(claims))
  val description = alt ?: info?.get("altText")?.takeIf { it.isJsonPrimitive }?.asString ?: ""
  val context = LocalContext.current
  val open = onOpen ?: { url: String ->
    try {
      context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    } catch (_: ActivityNotFoundException) {
    }
  }
  val ratio = view.width()?.let { width -> view.height()?.takeIf { it > 0 }?.let { width.toFloat() / it } }
  Box(modifier.fillMaxWidth().then(if (ratio != null) Modifier.aspectRatio(ratio) else Modifier.heightIn(min = 160.dp))) {
    when (view.kind()) {
      "pending" -> Placeholder(view.placeholderUrl(), imageLoader)
      "unavailable" -> Notice { Text(messages["unavailable"], Modifier.testTag("asset.unavailable"), color = Color.White) }
      "age-restricted" -> {
        Placeholder(view.placeholderUrl(), imageLoader)
        Notice {
          Text(messages["sensitiveTitle"], Modifier.testTag("asset.age-gate"), color = Color.White, style = MaterialTheme.typography.titleSmall)
          Text(messages["sensitiveBody"], color = Color.White)
          Button(
            onClick = { claims = AssetView.ViewerClaims(claims?.region(), true) },
            modifier = Modifier.testTag("asset.reveal"),
          ) { Text(messages["reveal"]) }
        }
      }
      "image", "website" -> {
        Placeholder(view.placeholderUrl(), imageLoader)
        ResponsiveImage(view, description, imageLoader)
        view.link()?.let { link ->
          val host = Uri.parse(link).host ?: link
          Button(onClick = { open(link) }, Modifier.align(Alignment.BottomEnd).padding(8.dp).testTag("asset.open")) {
            Text(messages.format("openWebsite", "host" to host))
          }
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
          Button(onClick = { open(target ?: src) }, Modifier.testTag("asset.open")) { Text(label) }
        }
      }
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
  if (url != null) RemoteImage(url, "", loader, Modifier.fillMaxSize())
}

/** The image at the smallest width that covers the view, or its only URL. */
@Composable
private fun ResponsiveImage(view: AssetView, description: String, loader: CalmLensImageLoader) {
  BoxWithConstraints(
    Modifier.fillMaxSize().testTag("asset.image").semantics {
      contentDescription = description
      role = Role.Image
    },
  ) {
    val pixels = with(LocalDensity.current) { maxWidth.toPx() }
    val sources = view.sources()
    val url = if (sources.isNullOrEmpty()) view.src() else (sources.firstOrNull { it.width() >= pixels } ?: sources.last()).src()
    RemoteImage(url, null, loader, Modifier.fillMaxSize())
  }
}

@Composable
private fun RemoteImage(url: String, description: String?, loader: CalmLensImageLoader, modifier: Modifier) {
  val bitmap by produceState<ImageBitmap?>(null, url, loader) { value = withContext(Dispatchers.IO) { loader.load(url) } }
  bitmap?.let { Image(it, description, modifier, contentScale = ContentScale.Fit) }
}

/** Loads images over HTTP with the platform's [HttpURLConnection]. */
public object HttpImageLoader : CalmLensImageLoader {
  override fun load(url: String): ImageBitmap? = try {
    val connection = URL(url).openConnection() as HttpURLConnection
    try {
      connection.connectTimeout = 15_000
      connection.readTimeout = 30_000
      if (connection.responseCode in 200..299) connection.inputStream.use { BitmapFactory.decodeStream(it)?.asImageBitmap() } else null
    } finally {
      connection.disconnect()
    }
  } catch (_: java.io.IOException) {
    null
  }
}
