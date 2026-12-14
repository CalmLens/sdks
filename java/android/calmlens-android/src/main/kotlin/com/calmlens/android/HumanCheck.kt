package com.calmlens.android

import android.annotation.SuppressLint
import android.net.Uri
import android.view.ViewGroup
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import com.calmlens.ErrorCodes
import com.calmlens.app.HumanCheck
import com.calmlens.exception.CalmLensException
import com.google.gson.JsonParser
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Runs CalmLens's human check (Cloudflare Turnstile on the CDN's own page) in a WebView, for projects
 * and uploaders whose human check is on. The views create one themselves; render
 * [HumanCheckHost] for it, as they do. Turnstile usually passes without the reader doing anything;
 * when it needs a click, the check shows in a dialog.
 *
 * @param cdnBaseUrl the CDN, `https://cdn.calmlens.com/v1` by default
 * @param projectId the project ID, for a comments view; null for an uploader
 */
public class WebViewHumanCheck(
  private val cdnBaseUrl: String = DEFAULT_CDN_BASE_URL,
  private val projectId: String? = null,
) : HumanCheck {
  internal class Pending(val url: String, val result: CompletableFuture<String>) {
    var interactive by mutableStateOf(false)
    var webView: WebView? = null
  }

  internal var pending by mutableStateOf<Pending?>(null)

  /** Blocks until the reader passes the check; the views call it off the main thread. */
  override fun run(required: HumanCheck.Required): String {
    val query = buildList {
      if (projectId != null) add("project=" + Uri.encode(projectId))
      add("action=" + Uri.encode(required.action() ?: "upload"))
      add("channel=native")
      if (required.mode() == "always") add("appearance=always")
    }
    val check = Pending("${cdnBaseUrl.trimEnd('/')}/embed/human-check?${query.joinToString("&")}", CompletableFuture())
    pending = check
    try {
      return check.result.get(TIMEOUT_SECONDS, TimeUnit.SECONDS)
    } catch (timeout: TimeoutException) {
      throw CalmLensException.of(TURNSTILE_FAILED, "The human check didn't answer")
    } catch (failed: ExecutionException) {
      throw failed.cause as? CalmLensException ?: CalmLensException.of(TURNSTILE_FAILED, "The human check failed")
    } finally {
      if (pending === check) pending = null
    }
  }

  private val cdn = Uri.parse(cdnBaseUrl)

  /**
   * The CDN's origin, as a WebView origin rule: only frames on it can post to the app, and the
   * page can't navigate off it.
   */
  internal val cdnOrigin: String =
    "${cdn.scheme?.lowercase()}://${cdn.host?.lowercase()}" + if (cdn.port == -1 || cdn.port == defaultPort(cdn)) "" else ":${cdn.port}"

  /** Whether [url] is a page on the CDN's origin. */
  internal fun isCdnPage(url: Uri): Boolean =
    url.scheme.equals(cdn.scheme, ignoreCase = true) && url.host.equals(cdn.host, ignoreCase = true) &&
      (if (url.port == -1) defaultPort(url) else url.port) == (if (cdn.port == -1) defaultPort(cdn) else cdn.port)

  /** A message the CDN's page posted: `{calmlensHumanCheck: 1, type, token?}`. */
  internal fun receive(pending: Pending, text: String) {
    val message = runCatching { JsonParser.parseString(text).asJsonObject }.getOrNull() ?: return
    if (message.get("calmlensHumanCheck")?.asInt != 1) return
    when (message.get("type")?.asString) {
      "token" -> pending.result.complete(message.get("token").asString)
      "not-required" -> pending.result.complete("")
      "interactive" -> pending.interactive = true
      "error" -> pending.result.completeExceptionally(CalmLensException.of(TURNSTILE_FAILED, "The human check failed"))
    }
  }

  internal fun failLoad(pending: Pending) {
    pending.result.completeExceptionally(CalmLensException.of(TURNSTILE_FAILED, "The human check failed to load"))
  }

  internal fun cancel() {
    pending?.result?.completeExceptionally(CalmLensException.of(ErrorCodes.SDK_CANCELLED, "The human check was closed"))
  }

  public companion object {
    public const val DEFAULT_CDN_BASE_URL: String = "https://cdn.calmlens.com/v1"
    internal const val TURNSTILE_FAILED = "turnstile/failed"
    private const val TIMEOUT_SECONDS = 120L

    private fun defaultPort(url: Uri): Int =
      when (url.scheme?.lowercase()) {
        "https" -> 443
        "http" -> 80
        else -> -1
      }
  }
}

/** Shows [check]'s page while a view waits for it: hidden, or in a dialog once it needs a click. */
@SuppressLint("SetJavaScriptEnabled")
@Composable
public fun HumanCheckHost(check: WebViewHumanCheck) {
  val pending = check.pending ?: return
  val context = LocalContext.current
  var webView by remember(pending) { mutableStateOf<WebView?>(null) }

  LaunchedEffect(pending) {
    val created = withContext(Dispatchers.Main) {
      WebView(context).apply {
        settings.javaScriptEnabled = true
        webViewClient = HumanCheckClient(check, pending)
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
          pending.result.completeExceptionally(
            CalmLensException.of(WebViewHumanCheck.TURNSTILE_FAILED, "This device's WebView can't run the human check"),
          )
        } else {
          // Only the CDN's page in the main frame can post to the app, not frames or pages from elsewhere.
          WebViewCompat.addWebMessageListener(this, "CalmLensHumanCheck", setOf(check.cdnOrigin)) { _, message, _, isMainFrame, _ ->
            val text = message.data
            if (isMainFrame && text != null) check.receive(pending, text)
          }
          loadUrl(pending.url)
        }
      }
    }
    pending.webView = created
    webView = created
  }

  DisposableEffect(pending) {
    onDispose {
      val current = pending.webView
      pending.webView = null
      current?.let {
        (it.parent as? ViewGroup)?.removeView(it)
        it.stopLoading()
        it.destroy()
      }
    }
  }

  val activeWebView = webView ?: return
  if (pending.interactive) {
    Dialog(onDismissRequest = { check.cancel() }) {
      Box(Modifier.fillMaxWidth().height(160.dp).testTag("human-check")) { HumanCheckPage(activeWebView) }
    }
  } else {
    Box(Modifier.size(1.dp)) { HumanCheckPage(activeWebView) }
  }
}

/** Keeps the check's page on the CDN: other pages never load in its main frame. */
internal class HumanCheckClient(
  private val check: WebViewHumanCheck,
  private val pending: WebViewHumanCheck.Pending? = null,
) : WebViewClient() {
  override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean =
    request.isForMainFrame && !check.isCdnPage(request.url)

  override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
    if (request.isForMainFrame) pending?.let { check.failLoad(it) }
  }

  override fun onReceivedHttpError(view: WebView, request: WebResourceRequest, errorResponse: WebResourceResponse) {
    if (request.isForMainFrame && errorResponse.statusCode >= 400) pending?.let { check.failLoad(it) }
  }
}

@Composable
private fun HumanCheckPage(webView: WebView) {
  AndroidView(
    factory = { context ->
      FrameLayout(context).apply { attachWebView(this, webView) }
    },
    update = { container -> attachWebView(container, webView) },
    onRelease = { container -> container.removeAllViews() },
  )
}

private fun attachWebView(container: FrameLayout, webView: WebView) {
  if (webView.parent === container) return
  (webView.parent as? ViewGroup)?.removeView(webView)
  container.removeAllViews()
  container.addView(
    webView,
    FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
  )
}
