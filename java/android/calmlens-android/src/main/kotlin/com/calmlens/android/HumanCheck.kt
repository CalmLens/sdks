package com.calmlens.android

import android.annotation.SuppressLint
import android.net.Uri
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.compose.ui.window.Dialog
import com.calmlens.ErrorCodes
import com.calmlens.app.HumanCheck
import com.calmlens.exception.CalmLensException
import com.google.gson.JsonParser
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.TimeoutException

/**
 * Runs CalmLens's human check (Cloudflare Turnstile on the CDN's own page) in a WebView, for sites
 * and uploaders whose human check is on. The views create one themselves; render
 * [HumanCheckHost] for it, as they do. Turnstile usually passes without the reader doing anything;
 * when it needs a click, the check shows in a dialog.
 *
 * @param cdnBaseUrl the CDN, `https://cdn.calmlens.com/v1` by default
 * @param siteId the comment site, for a comments view; null for an uploader
 */
public class WebViewHumanCheck(
  private val cdnBaseUrl: String = DEFAULT_CDN_BASE_URL,
  private val siteId: String? = null,
) : HumanCheck {
  internal class Pending(val url: String, val result: CompletableFuture<String>) {
    var interactive by mutableStateOf(false)
  }

  internal var pending by mutableStateOf<Pending?>(null)

  /** Blocks until the reader passes the check; the views call it off the main thread. */
  override fun run(required: HumanCheck.Required): String {
    val query = buildList {
      if (siteId != null) add("site=" + Uri.encode(siteId))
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

  internal fun cancel() {
    pending?.result?.completeExceptionally(CalmLensException.of(ErrorCodes.SDK_CANCELLED, "The human check was closed"))
  }

  public companion object {
    public const val DEFAULT_CDN_BASE_URL: String = "https://cdn.calmlens.com/v1"
    internal const val TURNSTILE_FAILED = "turnstile/failed"
    private const val TIMEOUT_SECONDS = 120L
  }
}

/** Shows [check]'s page while a view waits for it: hidden, or in a dialog once it needs a click. */
@Composable
public fun HumanCheckHost(check: WebViewHumanCheck) {
  val pending = check.pending ?: return
  if (pending.interactive) {
    Dialog(onDismissRequest = { check.cancel() }) {
      Box(Modifier.fillMaxWidth().height(160.dp).testTag("human-check")) { HumanCheckPage(pending) }
    }
  } else {
    Box(Modifier.size(1.dp)) { HumanCheckPage(pending) }
  }
}

@SuppressLint("SetJavaScriptEnabled")
@Composable
private fun HumanCheckPage(pending: WebViewHumanCheck.Pending) {
  AndroidView(
    factory = { context ->
      WebView(context).apply {
        settings.javaScriptEnabled = true
        webViewClient = WebViewClient()
        addJavascriptInterface(
          object {
            @JavascriptInterface
            fun postMessage(text: String) {
              val message = runCatching { JsonParser.parseString(text).asJsonObject }.getOrNull() ?: return
              if (message.get("calmlensHumanCheck")?.asInt != 1) return
              when (message.get("type")?.asString) {
                "token" -> pending.result.complete(message.get("token").asString)
                "not-required" -> pending.result.complete("")
                "interactive" -> post { pending.interactive = true }
                "error" -> pending.result.completeExceptionally(
                  CalmLensException.of(WebViewHumanCheck.TURNSTILE_FAILED, "The human check failed"),
                )
              }
            }
          },
          "CalmLensHumanCheck",
        )
        loadUrl(pending.url)
      }
    },
  )
}
