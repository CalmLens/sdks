@file:OptIn(CalmLensBridgeApi::class)

package com.calmlens.reactnative

import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import com.calmlens.android.AppBridge
import com.calmlens.android.CalmLensAsset
import com.calmlens.android.CalmLensBridgeApi
import com.calmlens.android.CalmLensAudio
import com.calmlens.android.CalmLensChat
import com.calmlens.android.CalmLensComments
import com.calmlens.android.CalmLensComposer
import com.calmlens.android.CalmLensCropper
import com.calmlens.android.CalmLensDocument
import com.calmlens.android.CalmLensFilePicker
import com.calmlens.android.CalmLensFileSource
import com.calmlens.android.CalmLensFilmstrip
import com.calmlens.android.CalmLensImage
import com.calmlens.android.CalmLensImageSize
import com.calmlens.android.CalmLensMediaPicker
import com.calmlens.android.CalmLensMediaSource
import com.calmlens.android.CalmLensMessages
import com.calmlens.android.CalmLensPageStrip
import com.calmlens.android.CalmLensPhotoEditor
import com.calmlens.android.CalmLensReportDialog
import com.calmlens.android.CalmLensReviewQueue
import com.calmlens.android.CalmLensReviews
import com.calmlens.android.CalmLensSpreadsheet
import com.calmlens.android.CalmLensText
import com.calmlens.android.CalmLensUploader
import com.calmlens.android.CalmLensVideo
import com.calmlens.android.CalmLensWaveform
import com.calmlens.android.ChatReactionChoice
import com.calmlens.android.MediaPlayback
import com.calmlens.android.PickedFile
import com.calmlens.android.ReviewQueueDecision
import com.calmlens.android.WebViewHumanCheck
import com.calmlens.app.AssetView
import com.calmlens.app.CalmLensAppClient
import com.calmlens.app.CalmLensPickerClient
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.views.ComposeProps
import expo.modules.kotlin.views.ShadowNodeProxy
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.future.await
import kotlinx.coroutines.withTimeout

data class CalmLensCommentsProps(
  val projectId: String = "",
  val thread: String = "",
  val namespace: String? = null,
  val url: String? = null,
  val title: String? = null,
  val token: String? = null,
  val requestsTokens: Boolean = false,
  val baseUrl: String? = null,
  val cdnBaseUrl: String? = null,
  val live: Boolean = true,
  val messages: Map<String, String> = emptyMap(),
  /** The theme, as JSON. */
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

data class CalmLensReviewsProps(
  val projectId: String = "",
  val thread: String = "",
  val namespace: String = "reviews",
  val url: String? = null,
  val title: String? = null,
  val token: String? = null,
  val requestsTokens: Boolean = false,
  val sort: String? = null,
  val showTitle: Boolean = true,
  val allowReplies: Boolean = true,
  val baseUrl: String? = null,
  val cdnBaseUrl: String? = null,
  val live: Boolean = true,
  val messages: Map<String, String> = emptyMap(),
  /** The theme, as JSON. */
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

data class CalmLensUploaderProps(
  val projectId: String? = null,
  val uploaderId: String = "",
  val token: String? = null,
  /** Whether JavaScript supplies a new client token for each upload, through onTokenRequest. */
  val requestsTokens: Boolean = false,
  /** Whether JavaScript runs the app's picker, through onPickRequest. */
  val picksFiles: Boolean = false,
  val multiple: Boolean = false,
  val accept: List<String> = emptyList(),
  val baseUrl: String? = null,
  val cdnBaseUrl: String? = null,
  val messages: Map<String, String> = emptyMap(),
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

data class CalmLensImageProps(
  val src: String = "",
  val alt: String = "",
  val widths: List<Int>? = null,
  val lens: String? = null,
  val transform: String? = null,
  val region: String? = null,
  val ageConfirmed: Boolean = false,
  val contentMode: String = "fit",
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

data class CalmLensVideoProps(
  val src: String = "",
  val stream: Boolean = true,
  val captions: Boolean = true,
  val alt: String? = null,
  val region: String? = null,
  val ageConfirmed: Boolean = false,
  val messages: Map<String, String> = emptyMap(),
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

data class CalmLensAudioProps(
  val src: String = "",
  val stream: Boolean = true,
  val captions: Boolean = true,
  val waveform: Boolean = true,
  val alt: String? = null,
  val region: String? = null,
  val ageConfirmed: Boolean = false,
  val messages: Map<String, String> = emptyMap(),
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

data class CalmLensWaveformProps(
  val peaks: List<Double> = emptyList(),
  val currentTime: Double = 0.0,
  val duration: Double = 0.0,
  val playing: Boolean = false,
  val range: Map<String, Double>? = null,
  /** Whether the app takes `onRangeChange`. */
  val trims: Boolean = false,
  val minRange: Double = 0.1,
  val trackOnly: Boolean = false,
  val label: String? = null,
  val disabled: Boolean = false,
  val messages: Map<String, String> = emptyMap(),
  /** The theme, as JSON. */
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

data class CalmLensFilmstripProps(
  val src: String = "",
  val currentTime: Double = 0.0,
  val duration: Double = 0.0,
  val playing: Boolean = false,
  val range: Map<String, Double>? = null,
  /** Whether the app takes `onRangeChange`. */
  val trims: Boolean = false,
  val minRange: Double = 0.1,
  val trackOnly: Boolean = false,
  val label: String? = null,
  val disabled: Boolean = false,
  val messages: Map<String, String> = emptyMap(),
  /** The theme, as JSON. */
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

data class CalmLensCropperProps(
  val src: String = "",
  val imageSize: Map<String, Double>? = null,
  /** The crop, as JSON. */
  val value: String? = null,
  val aspectRatio: Double? = null,
  val shapes: List<String> = emptyList(),
  val label: String? = null,
  val disabled: Boolean = false,
  val messages: Map<String, String> = emptyMap(),
  /** The theme, as JSON. */
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
  /** Whether it takes its own height, as the app's style gives it none. */
  val autoSize: Boolean = true,
) : ComposeProps

data class CalmLensPageStripProps(
  val src: String = "",
  val pages: List<Int>? = null,
  val selected: Int? = null,
  val rotate: Int = 0,
  val label: String? = null,
  val disabled: Boolean = false,
  /** Whether the app takes `onPagesChange`. */
  val changes: Boolean = false,
  val messages: Map<String, String> = emptyMap(),
  /** The theme, as JSON. */
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

data class CalmLensViewerProps(
  val kind: String = "",
  val text: String = "",
  val pageSize: Int = 100,
  val initialPage: Int = 1,
  val src: String = "",
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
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
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
  /** Whether JavaScript opens media itself, through onOpen. */
  val handlesOpen: Boolean = false,
  /** Whether JavaScript fetches a fresh asset URL once a signed one expires, through onExpiredRequest. */
  val refreshesUrl: Boolean = false,
  /** JavaScript's player for this view, which gets its sources through onMediaSource; none without one. */
  val playerId: String? = null,
) : ComposeProps

data class CalmLensMediaPickerProps(
  val projectId: String = "",
  val token: String? = null,
  /** Whether JavaScript supplies a fresh client token, through onTokenRequest. */
  val requestsTokens: Boolean = false,
  val multiple: Boolean = false,
  val maxSelected: Int? = null,
  val accept: String? = null,
  val folderId: String? = null,
  val cancellable: Boolean = false,
  val uploaderId: String? = null,
  /** Where the reader can add files from: `camera`, `photos` and `files`. */
  val sources: List<String> = listOf("camera", "photos", "files"),
  /** Whether JavaScript runs the app's picker, through onPickRequest. */
  val picksFiles: Boolean = false,
  val baseUrl: String? = null,
  val cdnBaseUrl: String? = null,
  val messages: Map<String, String> = emptyMap(),
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

data class CalmLensComposerProps(
  val defaultValue: String = "",
  val placeholder: String? = null,
  val maxLength: Int? = null,
  val allowEmpty: Boolean = false,
  val clearOnSubmit: Boolean = true,
  val accept: List<String> = listOf("image/*", "video/*"),
  val multiple: Boolean = true,
  val maxFiles: Int = 4,
  val attachments: Boolean = true,
  val projectId: String? = null,
  val uploaderId: String? = null,
  val token: String? = null,
  val requestsTokens: Boolean = false,
  val picksFiles: Boolean = false,
  val cancellable: Boolean = false,
  val baseUrl: String? = null,
  val cdnBaseUrl: String? = null,
  val messages: Map<String, String> = emptyMap(),
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

data class CalmLensChatProps(
  /** The messages, as JSON. */
  val items: String = "[]",
  val label: String? = null,
  val hasOlder: Boolean = false,
  val typing: List<String> = emptyList(),
  val disabled: Boolean = false,
  /** The message box's options, as JSON. */
  val composer: String? = null,
  val composerMessages: Map<String, String> = emptyMap(),
  /** The reactions to choose from, as JSON; the usual ones by default. */
  val reactionChoices: String? = null,
  /** The callbacks the app gave. */
  val callbacks: List<String> = emptyList(),
  val requestsTokens: Boolean = false,
  val messages: Map<String, String> = emptyMap(),
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

data class CalmLensReportDialogProps(
  val open: Boolean = false,
  /** The reasons, as JSON; the usual ones by default. */
  val reasons: String? = null,
  val noteMaxLength: Int = 1000,
  val messages: Map<String, String> = emptyMap(),
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

data class CalmLensPhotoEditorProps(
  /** The saved photos, as JSON. */
  val photos: String = "[]",
  val uploaderId: String = "",
  val projectId: String? = null,
  val maxPhotos: Int = 6,
  val label: String? = null,
  val disabled: Boolean = false,
  val accept: List<String> = emptyList(),
  val token: String? = null,
  val requestsTokens: Boolean = false,
  /** Whether photos go as background uploads, which carry on without the editor. */
  val background: Boolean = false,
  val picksFiles: Boolean = false,
  /** The callbacks the app gave. */
  val callbacks: List<String> = emptyList(),
  val baseUrl: String? = null,
  val cdnBaseUrl: String? = null,
  val messages: Map<String, String> = emptyMap(),
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

data class CalmLensReviewQueueProps(
  val decisions: List<String>? = null,
  val coverMedia: Boolean = true,
  val noteMaxLength: Int = 1499,
  val messages: Map<String, String> = emptyMap(),
  val theme: String? = null,
  /** The app's icons, as JSON. */
  val icons: String? = null,
) : ComposeProps

/**
 * The CalmLens views for React Native: the Compose comments, uploader, media picker and asset views,
 * with their props and events. The module's functions answer what the views ask JavaScript for: an
 * upload or picker token, the files the app's picker returned, a fresh asset URL, what the app's
 * player did, and what its callbacks resolved to.
 */
class CalmLensModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("CalmLens")

    AsyncFunction("resolveText") { requestId: String, text: String?, message: String? ->
      TextRequests.resolve(requestId, text, message)
    }

    AsyncFunction("resolvePick") { requestId: String, files: List<Map<String, String>>? ->
      val context = appContext.reactContext ?: return@AsyncFunction
      val picked = files.orEmpty().mapNotNull { file ->
        file["uri"]?.let { PickedFile.fromUri(context, Uri.parse(it), file["name"], file["type"]) }
      }
      PickRequests.resolve(requestId, picked)
    }

    AsyncFunction("resolveCall") { requestId: String, value: String?, failed: Boolean, message: String? ->
      CallRequests.resolve(requestId, value, failed, message)
    }

    AsyncFunction("mediaFailed") { playerId: String, position: Double, playing: Boolean ->
      main.post { MediaPlayers.sources[playerId]?.failed?.invoke(MediaPlayback(position, playing)) }
    }

    AsyncFunction("mediaLoaded") { playerId: String ->
      main.post { MediaPlayers.sources[playerId]?.loaded?.invoke() }
    }

    View(CalmLensHostView::class) { Name("CalmLensHostView") }

    View<CalmLensCommentsProps>("CalmLensCommentsView") {
      val onCommentPosted by Event<Map<String, Any?>>()
      val onTokenRequest by Event<Map<String, Any?>>()
      Content { props ->
        AutoHeight(view.shadowNodeProxy) {
          key(props.projectId, props.thread, props.namespace, props.url, props.title, props.baseUrl, props.cdnBaseUrl, props.live, props.requestsTokens) {
            Styled(props.theme, props.icons) {
            CalmLensComments(
              thread = props.thread,
              projectId = props.projectId,
              token = props.token,
              namespace = props.namespace,
              url = props.url,
              title = props.title,
              baseUrl = props.baseUrl,
              cdnBaseUrl = props.cdnBaseUrl ?: WebViewHumanCheck.DEFAULT_CDN_BASE_URL,
              live = props.live,
              messages = CalmLensMessages.comments.with(props.messages),
              onCommentPosted = { comment ->
                onCommentPosted(AppBridge.comment(comment))
              },
            )
            }
          }
        }
      }
    }

    View<CalmLensReviewsProps>("CalmLensReviewsView") {
      val onReviewPosted by Event<Map<String, Any?>>()
      val onTokenRequest by Event<Map<String, Any?>>()
      Content { props ->
        AutoHeight(view.shadowNodeProxy) {
          key(props.projectId, props.thread, props.namespace, props.url, props.title, props.sort, props.showTitle, props.allowReplies, props.baseUrl, props.cdnBaseUrl, props.live, props.requestsTokens) {
            Styled(props.theme, props.icons) {
              CalmLensReviews(
                thread = props.thread,
                projectId = props.projectId,
                token = props.token,
                namespace = props.namespace,
                url = props.url,
                title = props.title,
                sort = props.sort,
                showTitle = props.showTitle,
                allowReplies = props.allowReplies,
                baseUrl = props.baseUrl,
                cdnBaseUrl = props.cdnBaseUrl ?: WebViewHumanCheck.DEFAULT_CDN_BASE_URL,
                live = props.live,
                messages = CalmLensMessages.reviews.with(props.messages),
                onReviewPosted = { review ->
                  onReviewPosted(AppBridge.review(review))
                },
              )
            }
          }
        }
      }
    }

    View<CalmLensUploaderProps>("CalmLensUploaderView") {
      val onUploaded by Event<Map<String, Any?>>()
      val onRejected by Event<Map<String, Any?>>()
      val onFailed by Event<Map<String, Any?>>()
      val onTokenRequest by Event<Map<String, Any?>>()
      val onPickRequest by Event<Map<String, Any?>>()
      Content { props ->
        val tokens = if (props.requestsTokens) {
          CalmLensAppClient.UploadTokenProvider { TextRequests.request { onTokenRequest(it) } }
        } else {
          null
        }
        val picker = if (props.picksFiles) {
          CalmLensFilePicker { source, multiple, _ ->
            PickRequests.request {
              onPickRequest(it + mapOf("source" to source.name.lowercase(), "multiple" to multiple, "accept" to props.accept.joinToString(",")))
            }
          }
        } else {
          null
        }
        AutoHeight(view.shadowNodeProxy) {
          key(props.projectId, props.uploaderId, props.requestsTokens, props.baseUrl, props.cdnBaseUrl) {
            Styled(props.theme, props.icons) {
            CalmLensUploader(
              uploaderId = props.uploaderId,
              token = if (props.requestsTokens) null else props.token,
              getToken = tokens,
              projectId = props.projectId,
              multiple = props.multiple,
              accept = props.accept.ifEmpty { listOf("*/*") },
              baseUrl = props.baseUrl,
              cdnBaseUrl = props.cdnBaseUrl ?: WebViewHumanCheck.DEFAULT_CDN_BASE_URL,
              messages = CalmLensMessages.uploader.with(props.messages),
              filePicker = picker,
              onUploaded = { onUploaded(AppBridge.upload(it)) },
              onRejected = { onRejected(AppBridge.upload(it)) },
              onFailed = { onFailed(AppBridge.failure(it)) },
            )
            }
          }
        }
      }
    }

    View<CalmLensViewerProps>("CalmLensViewerView") {
      Content { props ->
        AutoHeight(view.shadowNodeProxy) {
          Styled(props.theme, props.icons) {
            when (props.kind) {
              "text" -> CalmLensText(props.text)
              "spreadsheet" -> CalmLensSpreadsheet(props.text, pageSize = props.pageSize, messages = CalmLensMessages.viewer.with(props.messages))
              "document" -> CalmLensDocument(props.src, initialPage = props.initialPage, messages = CalmLensMessages.viewer.with(props.messages))
            }
          }
        }
      }
    }

    View<CalmLensAssetProps>("CalmLensAssetView") {
      val onOpen by Event<Map<String, Any?>>()
      val onExpiredRequest by Event<Map<String, Any?>>()
      val onMediaSource by Event<Map<String, Any?>>()
      Content { props ->
        val claims = if (props.region != null || props.ageConfirmed) AssetView.ViewerClaims(props.region, props.ageConfirmed) else null
        val options = AssetView.Options(props.display, claims, props.lens, AppBridge.transform(AppBridge.parse(props.transform)), props.widths, props.stream)
        val playerId = props.playerId
        key(props.src, options, playerId) {
          Styled(props.theme, props.icons) {
            CalmLensAsset(
              src = props.src,
              alt = props.alt,
              options = options,
              messages = CalmLensMessages.uploader.with(props.messages),
              onExpired = if (props.refreshesUrl) { -> TextRequests.ask { onExpiredRequest(it) } } else null,
              onOpen = if (props.handlesOpen) { url: String -> onOpen(mapOf("url" to url)) } else null,
              player = if (playerId != null) { source -> JsPlayerHost(playerId, source) { onMediaSource(it) } } else null,
            )
          }
        }
      }
    }

    View<CalmLensMediaPickerProps>("CalmLensMediaPickerView") {
      val onChoose by Event<Map<String, Any?>>()
      val onCancel by Event<Map<String, Any?>>()
      val onSelectionChange by Event<Map<String, Any?>>()
      val onTokenRequest by Event<Map<String, Any?>>()
      val onPickRequest by Event<Map<String, Any?>>()
      Content { props ->
        val tokens = if (props.requestsTokens) {
          CalmLensPickerClient.TokenProvider { TextRequests.request { onTokenRequest(it) } }
        } else {
          null
        }
        val picker = if (props.picksFiles) {
          CalmLensFilePicker { source, multiple, _ ->
            PickRequests.request {
              onPickRequest(it + mapOf("source" to source.name.lowercase(), "multiple" to multiple, "accept" to (props.accept ?: "")))
            }
          }
        } else {
          null
        }
        val sources = props.sources.mapNotNull { id -> CalmLensFileSource.entries.firstOrNull { it.name.lowercase() == id } }
        key(
          props.projectId, props.requestsTokens, props.multiple, props.maxSelected, props.accept, props.folderId,
          props.uploaderId, props.sources, props.picksFiles, props.baseUrl, props.cdnBaseUrl,
        ) {
          Styled(props.theme, props.icons) {
            CalmLensMediaPicker(
              onSelect = { assets -> onChoose(mapOf("assets" to assets.map(AppBridge::asset))) },
              projectId = props.projectId,
              token = if (props.requestsTokens) null else props.token,
              getToken = tokens,
              multiple = props.multiple,
              maxSelected = props.maxSelected,
              accept = props.accept,
              folderId = props.folderId,
              uploaderId = props.uploaderId,
              sources = sources,
              baseUrl = props.baseUrl,
              cdnBaseUrl = props.cdnBaseUrl ?: WebViewHumanCheck.DEFAULT_CDN_BASE_URL,
              messages = CalmLensMessages.uploader.with(props.messages),
              filePicker = picker,
              onCancel = if (props.cancellable) { { onCancel(emptyMap()) } } else null,
              onSelectionChange = { assets -> onSelectionChange(mapOf("assets" to assets.map(AppBridge::asset))) },
            )
          }
        }
      }
    }

    View<CalmLensImageProps>("CalmLensImageView") {
      val onLoad by Event<Map<String, Any?>>()
      val onError by Event<Map<String, Any?>>()
      Content { props ->
        val claims = if (props.region != null || props.ageConfirmed) AssetView.ViewerClaims(props.region, props.ageConfirmed) else null
        key(props.src, props.lens, props.transform, claims) {
          Styled(props.theme, props.icons) {
            CalmLensImage(
              src = props.src,
              alt = props.alt,
              widths = props.widths,
              lens = props.lens,
              transform = AppBridge.transform(AppBridge.parse(props.transform)),
              viewerClaims = claims,
              contentScale = if (props.contentMode == "fill") ContentScale.Crop else ContentScale.Fit,
              onLoad = { onLoad(emptyMap()) },
              onError = { onError(emptyMap()) },
            )
          }
        }
      }
    }

    View<CalmLensVideoProps>("CalmLensVideoView") {
      Content { props ->
        val claims = if (props.region != null || props.ageConfirmed) AssetView.ViewerClaims(props.region, props.ageConfirmed) else null
        key(props.src, props.stream, props.captions, claims) {
          Styled(props.theme, props.icons) {
            CalmLensVideo(
              src = props.src,
              stream = props.stream,
              captions = props.captions,
              alt = props.alt,
              viewerClaims = claims,
              messages = CalmLensMessages.viewer.with(props.messages),
            )
          }
        }
      }
    }

    View<CalmLensAudioProps>("CalmLensAudioView") {
      Content { props ->
        val claims = if (props.region != null || props.ageConfirmed) AssetView.ViewerClaims(props.region, props.ageConfirmed) else null
        key(props.src, props.stream, props.captions, claims) {
          Styled(props.theme, props.icons) {
            CalmLensAudio(
              src = props.src,
              stream = props.stream,
              captions = props.captions,
              waveform = props.waveform,
              alt = props.alt,
              viewerClaims = claims,
              messages = CalmLensMessages.viewer.with(props.messages),
            )
          }
        }
      }
    }

    View<CalmLensWaveformProps>("CalmLensWaveformView") {
      val onSeek by Event<Map<String, Any?>>()
      val onPlayingChange by Event<Map<String, Any?>>()
      val onRangeChange by Event<Map<String, Any?>>()
      Content { props ->
        AutoHeight(view.shadowNodeProxy) {
          Styled(props.theme, props.icons) {
            CalmLensWaveform(
              peaks = props.peaks,
              currentTime = props.currentTime,
              duration = props.duration,
              playing = props.playing,
              range = AppBridge.timelineRange(props.range?.get("start"), props.range?.get("end")),
              minRange = props.minRange,
              trackOnly = props.trackOnly,
              label = props.label,
              disabled = props.disabled,
              messages = CalmLensMessages.viewer.with(props.messages),
              onSeek = { onSeek(mapOf("seconds" to it)) },
              onPlayingChange = { onPlayingChange(mapOf("playing" to it)) },
              onRangeChange = if (props.trims) {
                { range, moved -> onRangeChange(AppBridge.rangeChange(range, moved)) }
              } else {
                null
              },
            )
          }
        }
      }
    }

    View<CalmLensCropperProps>("CalmLensCropperView") {
      val onChange by Event<Map<String, Any?>>()
      Content { props ->
        val cropper = @Composable { modifier: Modifier ->
          Styled(props.theme, props.icons) {
            CalmLensCropper(
              src = props.src,
              modifier = modifier,
              imageSize = props.imageSize?.let { size ->
                size["width"]?.let { width -> size["height"]?.let { height -> CalmLensImageSize(width, height) } }
              },
              value = remember(props.value) { AppBridge.imageCrop(AppBridge.parse(props.value)) },
              aspectRatio = props.aspectRatio,
              shapes = props.shapes.map(AppBridge::cropShape),
              label = props.label,
              disabled = props.disabled,
              messages = CalmLensMessages.uploader.with(props.messages),
              onChange = { crop -> onChange(AppBridge.crop(crop)) },
            )
          }
        }
        if (props.autoSize) AutoHeight(view.shadowNodeProxy) { cropper(Modifier) } else cropper(Modifier.fillMaxSize())
      }
    }

    View<CalmLensPageStripProps>("CalmLensPageStripView") {
      val onPagesChange by Event<Map<String, Any?>>()
      val onSelect by Event<Map<String, Any?>>()
      Content { props ->
        AutoHeight(view.shadowNodeProxy) {
          Styled(props.theme, props.icons) {
            CalmLensPageStrip(
              src = props.src,
              pages = props.pages,
              selected = props.selected,
              rotate = props.rotate,
              label = props.label,
              disabled = props.disabled,
              messages = CalmLensMessages.pages.with(props.messages),
              onPagesChange = if (props.changes) {
                { pages -> onPagesChange(mapOf("pages" to pages)) }
              } else {
                null
              },
              onSelect = { onSelect(mapOf("page" to it)) },
            )
          }
        }
      }
    }

    View<CalmLensFilmstripProps>("CalmLensFilmstripView") {
      val onSeek by Event<Map<String, Any?>>()
      val onPlayingChange by Event<Map<String, Any?>>()
      val onRangeChange by Event<Map<String, Any?>>()
      Content { props ->
        AutoHeight(view.shadowNodeProxy) {
          Styled(props.theme, props.icons) {
            CalmLensFilmstrip(
              src = props.src,
              currentTime = props.currentTime,
              duration = props.duration,
              playing = props.playing,
              range = AppBridge.timelineRange(props.range?.get("start"), props.range?.get("end")),
              minRange = props.minRange,
              trackOnly = props.trackOnly,
              label = props.label,
              disabled = props.disabled,
              messages = CalmLensMessages.viewer.with(props.messages),
              onSeek = { onSeek(mapOf("seconds" to it)) },
              onPlayingChange = { onPlayingChange(mapOf("playing" to it)) },
              onRangeChange = if (props.trims) {
                { range, moved -> onRangeChange(AppBridge.rangeChange(range, moved)) }
              } else {
                null
              },
            )
          }
        }
      }
    }

    View<CalmLensComposerProps>("CalmLensComposerView") {
      val onSubmit by Event<Map<String, Any?>>()
      val onCancel by Event<Map<String, Any?>>()
      val onTokenRequest by Event<Map<String, Any?>>()
      val onPickRequest by Event<Map<String, Any?>>()
      Content { props ->
        val tokens = if (props.requestsTokens) {
          CalmLensAppClient.UploadTokenProvider { TextRequests.request { onTokenRequest(it) } }
        } else {
          null
        }
        val picker = if (props.picksFiles) {
          CalmLensFilePicker { source, multiple, acceptList ->
            PickRequests.request {
              onPickRequest(it + mapOf("source" to source.name.lowercase(), "multiple" to multiple, "accept" to acceptList.joinToString(",")))
            }
          }
        } else {
          null
        }
        AutoHeight(view.shadowNodeProxy) {
          key(props.projectId, props.uploaderId, props.requestsTokens, props.baseUrl, props.cdnBaseUrl) {
            Styled(props.theme, props.icons) {
              CalmLensComposer(
                defaultValue = props.defaultValue,
                placeholder = props.placeholder,
                maxLength = props.maxLength,
                allowEmpty = props.allowEmpty,
                clearOnSubmit = props.clearOnSubmit,
                accept = props.accept.ifEmpty { listOf("image/*", "video/*") },
                multiple = props.multiple,
                maxFiles = props.maxFiles,
                attachments = props.attachments,
                uploaderId = props.uploaderId,
                token = if (props.requestsTokens) null else props.token,
                getToken = tokens,
                projectId = props.projectId,
                baseUrl = props.baseUrl,
                cdnBaseUrl = props.cdnBaseUrl ?: WebViewHumanCheck.DEFAULT_CDN_BASE_URL,
                filePicker = picker,
                messages = CalmLensMessages.composer.with(props.messages),
                onCancel = if (props.cancellable) { { onCancel(emptyMap()) } } else null,
                onSubmit = { onSubmit(AppBridge.submission(it)) },
              )
            }
          }
        }
      }
    }

    View<CalmLensChatProps>("CalmLensChatView") {
      val onCall by Event<Map<String, Any?>>()
      val onTokenRequest by Event<Map<String, Any?>>()
      Content { props ->
        suspend fun call(name: String, payload: Map<String, Any?> = emptyMap()) = CallRequests.call(name, payload) { onCall(it) }
        fun has(name: String) = name in props.callbacks
        val items = remember(props.items) { AppBridge.chatItems(AppBridge.parse(props.items)) }
        val tokens = if (props.requestsTokens) {
          CalmLensAppClient.UploadTokenProvider { TextRequests.request { onTokenRequest(it) } }
        } else {
          null
        }
        Styled(props.theme, props.icons) {
          CalmLensChat(
            items = items,
            label = props.label,
            hasOlder = props.hasOlder,
            typing = props.typing,
            disabled = props.disabled,
            composer = remember(props.composer, props.composerMessages, props.requestsTokens) {
              AppBridge.composerOptions(AppBridge.parse(props.composer), props.composerMessages, tokens)
            },
            messages = CalmLensMessages.chat.with(props.messages),
            onSend = if (has("onSend")) { message -> call("onSend", AppBridge.submission(message)) } else null,
            onRetry = if (has("onRetry")) { item -> call("onRetry", mapOf("id" to item.id)) } else null,
            onReveal = if (has("onReveal")) { item -> AppBridge.chatRevealed(AppBridge.parse(call("onReveal", mapOf("id" to item.id)))) } else null,
            onReport = if (has("onReport")) { item -> CallRequests.tell("onReport", mapOf("id" to item.id)) { onCall(it) } } else null,
            onLoadOlder = if (has("onLoadOlder")) { -> call("onLoadOlder") } else null,
            onTyping = if (has("onTyping")) { -> CallRequests.tell("onTyping", emptyMap()) { onCall(it) } } else null,
            reactionChoices = remember(props.reactionChoices) {
              props.reactionChoices?.let { AppBridge.chatReactionChoices(AppBridge.parse(it)) } ?: ChatReactionChoice.defaults
            },
            onReact = if (has("onReact")) {
              { item, emoji -> call("onReact", mapOf("id" to item.id, "emoji" to emoji)) }
            } else {
              null
            },
          )
        }
      }
    }

    View<CalmLensReportDialogProps>("CalmLensReportDialogView") {
      val onCall by Event<Map<String, Any?>>()
      val onClose by Event<Map<String, Any?>>()
      Content { props ->
        if (props.open) {
          Styled(props.theme, props.icons) {
            CalmLensReportDialog(
              onReport = { report ->
                CallRequests.call("onReport", mapOf("reason" to report.reason, "note" to report.note)) { onCall(it) }
              },
              onClose = { onClose(emptyMap()) },
              reasons = props.reasons?.let { AppBridge.reportReasons(AppBridge.parse(it)) },
              noteMaxLength = props.noteMaxLength,
              messages = CalmLensMessages.report.with(props.messages),
            )
          }
        }
      }
    }

    View<CalmLensPhotoEditorProps>("CalmLensPhotoEditorView") {
      val onCall by Event<Map<String, Any?>>()
      val onTokenRequest by Event<Map<String, Any?>>()
      val onPickRequest by Event<Map<String, Any?>>()
      Content { props ->
        suspend fun call(name: String, payload: Map<String, Any?>) = CallRequests.call(name, payload) { onCall(it) }
        fun has(name: String) = name in props.callbacks
        val photos = remember(props.photos) { AppBridge.editorPhotos(AppBridge.parse(props.photos)) }
        val tokens = remember(props.requestsTokens) {
          if (props.requestsTokens) CalmLensAppClient.UploadTokenProvider { TextRequests.request { onTokenRequest(it) } } else null
        }
        val accept = props.accept.ifEmpty { listOf("image/*") }
        val picker = if (props.picksFiles) {
          CalmLensFilePicker { source, multiple, _ ->
            PickRequests.request {
              onPickRequest(it + mapOf("source" to source.name.lowercase(), "multiple" to multiple, "accept" to accept.joinToString(",")))
            }
          }
        } else {
          null
        }
        AutoHeight(view.shadowNodeProxy) {
          key(props.uploaderId, props.projectId, props.baseUrl, props.cdnBaseUrl) {
            Styled(props.theme, props.icons) {
              CalmLensPhotoEditor(
                photos = photos,
                uploaderId = props.uploaderId,
                token = if (props.requestsTokens) null else props.token,
                getToken = tokens,
                projectId = props.projectId,
                maxPhotos = props.maxPhotos,
                label = props.label,
                disabled = props.disabled,
                accept = accept,
                baseUrl = props.baseUrl,
                cdnBaseUrl = props.cdnBaseUrl ?: WebViewHumanCheck.DEFAULT_CDN_BASE_URL,
                messages = CalmLensMessages.photos.with(props.messages),
                uploaderMessages = CalmLensMessages.uploader.with(props.messages),
                filePicker = picker,
                background = props.background,
                onAdd = if (has("onAdd")) { upload -> call("onAdd", AppBridge.upload(upload)) } else null,
                onRemove = if (has("onRemove")) { photo -> call("onRemove", mapOf("id" to photo.id)) } else null,
                onReorder = if (has("onReorder")) { ids -> call("onReorder", mapOf("ids" to ids)) } else null,
              )
            }
          }
        }
      }
    }

    View<CalmLensReviewQueueProps>("CalmLensReviewQueueView") {
      val onCall by Event<Map<String, Any?>>()
      Content { props ->
        AutoHeight(view.shadowNodeProxy) {
          Styled(props.theme, props.icons) {
            CalmLensReviewQueue(
              load = { cursor -> AppBridge.reviewQueuePage(AppBridge.parse(CallRequests.call("load", mapOf("cursor" to cursor)) { onCall(it) })) },
              onDecide = { item, verdict ->
                CallRequests.call("onDecide", mapOf("id" to item.id, "decision" to verdict.decision.value, "note" to verdict.note)) { onCall(it) }
              },
              decisions = props.decisions?.mapNotNull { wanted -> ReviewQueueDecision.entries.firstOrNull { it.value == wanted } }
                ?: ReviewQueueDecision.entries,
              coverMedia = props.coverMedia,
              noteMaxLength = props.noteMaxLength,
              messages = CalmLensMessages.queue.with(props.messages),
            )
          }
        }
      }
    }
  }
}

private val main = Handler(Looper.getMainLooper())

/**
 * Gives a view the height its content takes at the width it has. Expo's own AutoSizingComposable
 * measures at the width the content would like instead, which is wrong for text that wraps and for
 * a grid of photos.
 */
@Composable
private fun AutoHeight(node: ShadowNodeProxy, content: @Composable () -> Unit) =
  AppBridge.FittedHeight({ height -> node.setViewSize(Double.NaN, height) }, content)

/** The views in the JavaScript theme and icons. */
@Composable
private fun Styled(theme: String?, icons: String?, content: @Composable () -> Unit) =
  AppBridge.Themed(remember(theme) { AppBridge.parse(theme) }, remember(icons) { AppBridge.parse(icons) }, content)

/** The sources the asset views handed JavaScript's players, by player. */
internal object MediaPlayers {
  val sources = ConcurrentHashMap<String, CalmLensMediaSource>()
}

/** Where JavaScript's player sits: hands it each source, and takes it away when the view shows something else. */
@Composable
private fun JsPlayerHost(playerId: String, source: CalmLensMediaSource, dispatch: (Map<String, Any?>) -> Unit) {
  LaunchedEffect(source.url, source.resumeFrom) {
    MediaPlayers.sources[playerId] = source
    dispatch(mapOf("source" to AppBridge.mediaSource(source)))
  }
  DisposableEffect(playerId) {
    onDispose {
      MediaPlayers.sources.remove(playerId)
      dispatch(mapOf("source" to null))
    }
  }
}

/** The files JavaScript's picker returned, by request. */
internal object PickRequests {
  private val waiting = ConcurrentHashMap<String, CompletableDeferred<List<PickedFile>>>()

  /** Asks JavaScript to run the app's picker and waits for its files; none when it fails. */
  suspend fun request(dispatch: (Map<String, Any?>) -> Unit): List<PickedFile> {
    val requestId = UUID.randomUUID().toString()
    val files = CompletableDeferred<List<PickedFile>>()
    waiting[requestId] = files
    main.post { dispatch(mapOf("requestId" to requestId)) }
    return try {
      withTimeout(600_000L) { files.await() }
    } catch (_: kotlinx.coroutines.TimeoutCancellationException) {
      emptyList()
    } finally {
      waiting.remove(requestId)
    }
  }

  fun resolve(requestId: String, files: List<PickedFile>) {
    waiting.remove(requestId)?.complete(files)
  }
}

/** Text the views asked JavaScript for, such as an upload token or a fresh asset URL, by request. */
internal object TextRequests {
  private const val TIMEOUT_SECONDS = 60L
  private val waiting = ConcurrentHashMap<String, CompletableFuture<String>>()

  /** Asks JavaScript and waits for its answer without blocking. */
  suspend fun ask(dispatch: (Map<String, Any?>) -> Unit): String {
    val requestId = UUID.randomUUID().toString()
    val text = CompletableFuture<String>()
    waiting[requestId] = text
    main.post { dispatch(mapOf("requestId" to requestId)) }
    try {
      return withTimeout(TIMEOUT_SECONDS * 1000) { text.await() }
    } finally {
      waiting.remove(requestId)
    }
  }

  /** Asks JavaScript and waits for its answer, off the main thread. */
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

  fun resolve(requestId: String, text: String?, message: String?) {
    val future = waiting.remove(requestId) ?: return
    if (!text.isNullOrBlank()) future.complete(text) else future.completeExceptionally(IllegalStateException(message ?: "JavaScript returned nothing"))
  }
}
