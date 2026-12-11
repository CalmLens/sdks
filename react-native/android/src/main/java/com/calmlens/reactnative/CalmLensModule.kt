package com.calmlens.reactnative

import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.key
import com.calmlens.android.CalmLensAsset
import com.calmlens.android.CalmLensComments
import com.calmlens.android.CalmLensMessages
import com.calmlens.android.CalmLensUploader
import com.calmlens.android.UploadResult
import com.calmlens.android.WebViewHumanCheck
import com.calmlens.app.AssetView
import com.calmlens.app.CalmLensAppClient
import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.AutoSizingComposable
import expo.modules.kotlin.views.ComposeProps
import expo.modules.kotlin.views.Direction
import java.util.EnumSet
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit

data class CalmLensCommentsProps(
  val siteId: String = "",
  val thread: String = "",
  val commenterToken: String? = null,
  val baseUrl: String? = null,
  val cdnBaseUrl: String? = null,
  val messages: Map<String, String> = emptyMap(),
) : ComposeProps

data class CalmLensUploaderProps(
  val uploaderId: String = "",
  val uploadToken: String? = null,
  /** Whether JavaScript supplies a new token for each upload, through onUploadTokenRequest. */
  val requestsUploadTokens: Boolean = false,
  val multiple: Boolean = false,
  val accept: List<String> = emptyList(),
  val baseUrl: String? = null,
  val cdnBaseUrl: String? = null,
  val messages: Map<String, String> = emptyMap(),
) : ComposeProps

data class CalmLensAssetProps(
  val src: String = "",
  val alt: String? = null,
  val display: String = "full",
  val region: String? = null,
  val ageConfirmed: Boolean = false,
  val lens: String? = null,
  /** A selector string or structured options, as JSON. */
  val transform: String? = null,
  val widths: List<Int>? = null,
  val stream: Boolean = true,
  val messages: Map<String, String> = emptyMap(),
  /** Whether JavaScript opens media itself, through onOpen. */
  val handlesOpen: Boolean = false,
) : ComposeProps

/**
 * The CalmLens views for React Native: the Compose comments, uploader and asset views, with their
 * props and events. `resolveUploadToken` answers an uploader's request for a new upload token.
 */
class CalmLensModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CalmLens")

    AsyncFunction("resolveUploadToken") { requestId: String, token: String?, message: String? ->
      UploadTokenRequests.resolve(requestId, token, message)
    }

    View<CalmLensCommentsProps>("CalmLensCommentsView") {
      val onCommentPosted by Event<Map<String, Any?>>()
      Content { props ->
        AutoSizingComposable(view.shadowNodeProxy, EnumSet.of(Direction.VERTICAL)) {
          key(props.siteId, props.thread, props.baseUrl, props.cdnBaseUrl) {
            CalmLensComments(
              siteId = props.siteId,
              thread = props.thread,
              commenterToken = props.commenterToken,
              baseUrl = props.baseUrl,
              cdnBaseUrl = props.cdnBaseUrl ?: WebViewHumanCheck.DEFAULT_CDN_BASE_URL,
              messages = CalmLensMessages.comments.with(props.messages),
              onCommentPosted = { comment ->
                onCommentPosted(mapOf("id" to comment.id(), "status" to comment.status(), "parentId" to comment.parentId()))
              },
            )
          }
        }
      }
    }

    View<CalmLensUploaderProps>("CalmLensUploaderView") {
      val onUploaded by Event<Map<String, Any?>>()
      val onRejected by Event<Map<String, Any?>>()
      val onUploadTokenRequest by Event<Map<String, Any?>>()
      Content { props ->
        val tokens = if (props.requestsUploadTokens) {
          CalmLensAppClient.UploadTokenProvider { UploadTokenRequests.request { onUploadTokenRequest(it) } }
        } else {
          null
        }
        AutoSizingComposable(view.shadowNodeProxy, EnumSet.of(Direction.VERTICAL)) {
          key(props.uploaderId, props.uploadToken, props.requestsUploadTokens, props.baseUrl, props.cdnBaseUrl) {
            CalmLensUploader(
              uploaderId = props.uploaderId,
              uploadToken = if (props.requestsUploadTokens) null else props.uploadToken,
              uploadTokens = tokens,
              multiple = props.multiple,
              accept = props.accept.ifEmpty { listOf("*/*") },
              baseUrl = props.baseUrl,
              cdnBaseUrl = props.cdnBaseUrl ?: WebViewHumanCheck.DEFAULT_CDN_BASE_URL,
              messages = CalmLensMessages.uploader.with(props.messages),
              onUploaded = { onUploaded(payload(it)) },
              onRejected = { onRejected(payload(it)) },
            )
          }
        }
      }
    }

    View<CalmLensAssetProps>("CalmLensAssetView") {
      val onOpen by Event<Map<String, Any?>>()
      Content { props ->
        val claims = if (props.region != null || props.ageConfirmed) AssetView.ViewerClaims(props.region, props.ageConfirmed) else null
        val options = AssetView.Options(props.display, claims, props.lens, transform(props.transform), props.widths, props.stream)
        key(props.src, options) {
          CalmLensAsset(
            src = props.src,
            alt = props.alt,
            options = options,
            messages = CalmLensMessages.uploader.with(props.messages),
            onOpen = if (props.handlesOpen) { url: String -> onOpen(mapOf("url" to url)) } else null,
          )
        }
      }
    }
  }

  private fun payload(result: UploadResult): Map<String, Any?> =
    mapOf("assetId" to result.assetId, "decision" to result.decision, "name" to result.file.name, "contentType" to result.file.contentType)

  /** A transform's JSON: a selector string, or options as maps and lists. */
  private fun transform(json: String?): Any? = json?.let { Gson().fromJson<Any>(it, object : TypeToken<Any>() {}.type) }
}

/** Upload tokens the uploaders asked JavaScript for, by request. */
internal object UploadTokenRequests {
  private const val TIMEOUT_SECONDS = 60L
  private val waiting = ConcurrentHashMap<String, CompletableFuture<String>>()
  private val main = Handler(Looper.getMainLooper())

  /** Asks JavaScript for a token and waits for it, off the main thread. */
  fun request(dispatch: (Map<String, Any?>) -> Unit): String {
    val requestId = UUID.randomUUID().toString()
    val token = CompletableFuture<String>()
    waiting[requestId] = token
    main.post { dispatch(mapOf("requestId" to requestId)) }
    try {
      return token.get(TIMEOUT_SECONDS, TimeUnit.SECONDS)
    } finally {
      waiting.remove(requestId)
    }
  }

  fun resolve(requestId: String, token: String?, message: String?) {
    val future = waiting.remove(requestId) ?: return
    if (!token.isNullOrBlank()) future.complete(token) else future.completeExceptionally(IllegalStateException(message ?: "The upload token provider returned no token"))
  }
}
