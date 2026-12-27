@file:OptIn(CalmLensBridgeApi::class)

package com.calmlens.flutter

import android.content.Context
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.remember
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import com.calmlens.android.AppBridge
import com.calmlens.android.CalmLensAsset
import com.calmlens.android.CalmLensAudio
import com.calmlens.android.CalmLensBridgeApi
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
import com.calmlens.android.CalmLensRangeEdge
import com.calmlens.android.CalmLensReportDialog
import com.calmlens.android.CalmLensReviewQueue
import com.calmlens.android.CalmLensReviews
import com.calmlens.android.CalmLensSpreadsheet
import com.calmlens.android.CalmLensText
import com.calmlens.android.CalmLensUploader
import com.calmlens.android.CalmLensVideo
import com.calmlens.android.CalmLensWaveform
import com.calmlens.android.ChatReactionChoice
import com.calmlens.android.PickedFile
import com.calmlens.android.ReviewQueueDecision
import com.calmlens.android.WebViewHumanCheck
import com.calmlens.app.AssetView
import com.calmlens.app.CalmLensAppClient
import com.calmlens.app.CalmLensPickerClient
import com.google.gson.JsonElement
import com.google.gson.JsonObject

/** Reads a widget's options, and offers the callbacks the app gave. */
private class Options(val app: AppLink, val json: JsonObject) {
  private fun value(key: String): JsonElement? = json.get(key)?.takeUnless { it.isJsonNull }

  fun text(key: String): String? = value(key)?.asString
  fun flag(key: String, standard: Boolean): Boolean = value(key)?.asBoolean ?: standard
  fun number(key: String): Int? = value(key)?.asInt
  fun decimal(key: String): Double? = value(key)?.asDouble
  fun numbers(key: String): List<Int>? = value(key)?.asJsonArray?.map { it.asInt }
  fun texts(key: String): List<String>? = value(key)?.asJsonArray?.map { it.asString }

  fun has(callback: String): Boolean = texts("callbacks")?.contains(callback) ?: false

  /** What a view starts again for, as it reads them only once. */
  fun identity(vararg keys: String): String = keys.map { json.get(it) }.toString() + has("getToken")

  fun messages(standard: CalmLensMessages): CalmLensMessages = standard.with(strings(json.get("messages")))

  val cdnBaseUrl: String get() = text("cdnBaseUrl") ?: WebViewHumanCheck.DEFAULT_CDN_BASE_URL

  val readerToken: (suspend () -> String)? get() = if (has("getToken")) ({ app.text("getToken") }) else null
  val uploadToken: CalmLensAppClient.UploadTokenProvider?
    get() = if (has("getToken")) CalmLensAppClient.UploadTokenProvider { app.waitForToken() } else null

  fun picker(context: Context, accept: List<String>): CalmLensFilePicker? {
    if (!has("pick")) return null
    return CalmLensFilePicker { source, multiple, _ ->
      val request = mapOf("source" to source.name.lowercase(), "multiple" to multiple, "accept" to accept)
      val files = try {
        app.call("pick", request)
      } catch (_: CallFailed) {
        null
      }
      files?.takeIf { it.isJsonArray }?.asJsonArray?.map { it.asObject() }?.mapNotNull { file ->
        file.string("uri")?.let { PickedFile.fromUri(context, Uri.parse(it), file.string("name"), file.string("type")) }
      }.orEmpty()
    }
  }

  val claims: AssetView.ViewerClaims?
    get() = value("viewerClaims")?.asObject()?.let { AssetView.ViewerClaims(it.string("region"), it.get("ageConfirmed")?.asBoolean ?: false) }

  fun seek(seconds: Double) = app.tell("onSeek", mapOf("seconds" to seconds))
  fun playingChange(playing: Boolean) = app.tell("onPlayingChange", mapOf("playing" to playing))
  val rangeChange: ((ClosedRange<Double>, CalmLensRangeEdge) -> Unit)?
    get() = if (has("onRangeChange")) ({ range, moved -> app.tell("onRangeChange", AppBridge.rangeChange(range, moved)) }) else null

  /** A selector string, or options as maps and lists. */
  val transform: Any? get() = AppBridge.transform(value("transform"))
  val widths: List<Int>? get() = numbers("widths")
  val range: ClosedRange<Double>? get() = value("range")?.asObject()?.let { AppBridge.timelineRange(it.get("start")?.asDouble, it.get("end")?.asDouble) }
}

private fun strings(value: JsonElement?): Map<String, String> = value.asObject().entrySet().associate { it.key to it.value.asString }

/** The widget Dart asked for, with its options. */
@Composable
internal fun AppView(app: AppLink, shown: Shown) {
  val options = remember(shown) { Options(app, shown.options) }
  AppBridge.Themed(shown.options.get("theme"), shown.options.get("icons")) {
    when (shown.widget) {
      "comments" -> Fitted(app) { Comments(options) }
      "reviews" -> Fitted(app) { Reviews(options) }
      "uploader" -> Fitted(app) { Uploader(options) }
      "composer" -> Fitted(app) { Composer(options) }
      "photo-editor" -> Fitted(app) { PhotoEditor(options) }
      "review-queue" -> Fitted(app) { ReviewQueue(options) }
      "text" -> Fitted(app) { CalmLensText(options.text("text").orEmpty()) }
      "spreadsheet" -> Fitted(app) {
        CalmLensSpreadsheet(
          options.text("text").orEmpty(),
          pageSize = options.number("pageSize") ?: 100,
          messages = options.messages(CalmLensMessages.viewer),
        )
      }
      "document" -> Fitted(app) {
        CalmLensDocument(
          options.text("src").orEmpty(),
          initialPage = options.number("initialPage") ?: 1,
          messages = options.messages(CalmLensMessages.viewer),
        )
      }
      "waveform" -> Fitted(app) { Waveform(options) }
      "filmstrip" -> Fitted(app) { Filmstrip(options) }
      "cropper" -> Fitted(app) { Cropper(options) }
      "page-strip" -> Fitted(app) { PageStrip(options) }
      "asset" -> Asset(options)
      "image" -> Image(options)
      "video" -> key(options.identity("src", "stream", "captions", "viewerClaims")) {
        CalmLensVideo(
          src = options.text("src").orEmpty(),
          stream = options.flag("stream", true),
          captions = options.flag("captions", true),
          alt = options.text("alt"),
          viewerClaims = options.claims,
          messages = options.messages(CalmLensMessages.viewer),
        )
      }
      "audio" -> key(options.identity("src", "stream", "captions", "viewerClaims")) {
        CalmLensAudio(
          src = options.text("src").orEmpty(),
          stream = options.flag("stream", true),
          captions = options.flag("captions", true),
          waveform = options.flag("waveform", true),
          alt = options.text("alt"),
          viewerClaims = options.claims,
          messages = options.messages(CalmLensMessages.viewer),
        )
      }
      "media-picker" -> MediaPicker(options)
      "chat" -> Chat(options)
      "report-dialog" -> ReportDialog(options)
    }
  }
}

@Composable
private fun Comments(options: Options) = with(options) {
  key(identity("projectId", "thread", "namespace", "url", "title", "baseUrl", "cdnBaseUrl", "live")) {
    CalmLensComments(
      thread = text("thread").orEmpty(),
      projectId = text("projectId"),
      token = text("token"),
      getToken = remember { readerToken },
      namespace = text("namespace"),
      url = text("url"),
      title = text("title"),
      baseUrl = text("baseUrl"),
      cdnBaseUrl = cdnBaseUrl,
      messages = messages(CalmLensMessages.comments),
      live = flag("live", true),
      onCommentPosted = { app.tell("onCommentPosted", AppBridge.comment(it)) },
    )
  }
}

@Composable
private fun Reviews(options: Options) = with(options) {
  key(identity("projectId", "thread", "namespace", "url", "title", "sort", "showTitle", "allowReplies", "baseUrl", "cdnBaseUrl", "live")) {
    CalmLensReviews(
      thread = text("thread").orEmpty(),
      projectId = text("projectId"),
      token = text("token"),
      getToken = remember { readerToken },
      namespace = text("namespace") ?: "reviews",
      url = text("url"),
      title = text("title"),
      sort = text("sort"),
      showTitle = flag("showTitle", true),
      allowReplies = flag("allowReplies", true),
      baseUrl = text("baseUrl"),
      cdnBaseUrl = cdnBaseUrl,
      messages = messages(CalmLensMessages.reviews),
      live = flag("live", true),
      onReviewPosted = { app.tell("onReviewPosted", AppBridge.review(it)) },
    )
  }
}

@Composable
private fun Uploader(options: Options) = with(options) {
  key(identity("projectId", "uploaderId", "baseUrl", "cdnBaseUrl")) {
    CalmLensUploader(
      uploaderId = text("uploaderId").orEmpty(),
      token = text("token"),
      getToken = remember { uploadToken },
      projectId = text("projectId"),
      multiple = flag("multiple", false),
      accept = texts("accept") ?: listOf("*/*"),
      baseUrl = text("baseUrl"),
      cdnBaseUrl = cdnBaseUrl,
      messages = messages(CalmLensMessages.uploader),
      filePicker = picker(LocalContext.current, texts("accept").orEmpty()),
      onUploaded = { app.tell("onUploaded", AppBridge.upload(it)) },
      onRejected = { app.tell("onRejected", AppBridge.upload(it)) },
      onFailed = { app.tell("onFailed", AppBridge.failure(it)) },
    )
  }
}

@Composable
private fun Composer(options: Options) = with(options) {
  key(identity("projectId", "uploaderId", "baseUrl", "cdnBaseUrl")) {
    CalmLensComposer(
      onSubmit = { app.call("onSubmit", AppBridge.submission(it)) },
      defaultValue = text("defaultValue").orEmpty(),
      placeholder = text("placeholder"),
      maxLength = number("maxLength"),
      allowEmpty = flag("allowEmpty", false),
      clearOnSubmit = flag("clearOnSubmit", true),
      accept = texts("accept") ?: listOf("image/*", "video/*"),
      multiple = flag("multiple", true),
      maxFiles = number("maxFiles") ?: 4,
      attachments = flag("attachments", true),
      uploaderId = text("uploaderId"),
      token = text("token"),
      getToken = remember { uploadToken },
      projectId = text("projectId"),
      baseUrl = text("baseUrl"),
      cdnBaseUrl = cdnBaseUrl,
      messages = messages(CalmLensMessages.composer),
      onCancel = if (has("onCancel")) ({ app.tell("onCancel") }) else null,
    )
  }
}

@Composable
private fun PhotoEditor(options: Options) = with(options) {
  val accept = texts("accept") ?: listOf("image/*")
  key(identity("uploaderId", "projectId", "baseUrl", "cdnBaseUrl")) {
    CalmLensPhotoEditor(
      photos = remember(json.get("photos")) { AppBridge.editorPhotos(json.get("photos")) },
      uploaderId = text("uploaderId").orEmpty(),
      token = text("token"),
      getToken = remember { uploadToken },
      projectId = text("projectId"),
      maxPhotos = number("maxPhotos") ?: 6,
      label = text("label"),
      disabled = flag("disabled", false),
      accept = accept,
      baseUrl = text("baseUrl"),
      cdnBaseUrl = cdnBaseUrl,
      messages = messages(CalmLensMessages.photos),
      uploaderMessages = messages(CalmLensMessages.uploader),
      filePicker = picker(LocalContext.current, accept),
      onAdd = if (has("onAdd")) ({ upload -> app.call("onAdd", AppBridge.upload(upload)) }) else null,
      onRemove = if (has("onRemove")) ({ photo -> app.call("onRemove", mapOf("id" to photo.id)) }) else null,
      onReorder = if (has("onReorder")) ({ ids -> app.call("onReorder", mapOf("ids" to ids)) }) else null,
    )
  }
}

@Composable
private fun MediaPicker(options: Options) = with(options) {
  key(identity("projectId", "multiple", "maxSelected", "accept", "folderId", "uploaderId", "sources", "baseUrl", "cdnBaseUrl")) {
    CalmLensMediaPicker(
      onSelect = { assets -> app.tell("onSelect", mapOf("assets" to assets.map(AppBridge::asset))) },
      projectId = text("projectId"),
      token = text("token"),
      getToken = remember { if (has("getToken")) CalmLensPickerClient.TokenProvider { app.waitForToken() } else null },
      multiple = flag("multiple", false),
      maxSelected = number("maxSelected"),
      accept = texts("accept")?.ifEmpty { null }?.joinToString(","),
      folderId = text("folderId"),
      uploaderId = text("uploaderId"),
      sources = texts("sources").orEmpty().mapNotNull { id -> CalmLensFileSource.entries.firstOrNull { it.name.lowercase() == id } },
      baseUrl = text("baseUrl"),
      cdnBaseUrl = cdnBaseUrl,
      messages = messages(CalmLensMessages.uploader),
      filePicker = picker(LocalContext.current, texts("accept").orEmpty()),
      onCancel = if (has("onCancel")) ({ app.tell("onCancel") }) else null,
      onSelectionChange = { assets -> app.tell("onSelectionChange", mapOf("assets" to assets.map(AppBridge::asset))) },
    )
  }
}

@Composable
private fun Image(options: Options) = with(options) {
  key(identity("src", "lens", "transform", "viewerClaims")) {
    CalmLensImage(
      src = text("src").orEmpty(),
      alt = text("alt").orEmpty(),
      widths = widths,
      lens = text("lens"),
      transform = transform,
      viewerClaims = claims,
      contentScale = if (text("contentMode") == "fill") ContentScale.Crop else ContentScale.Fit,
      onLoad = { app.tell("onLoad") },
      onError = { app.tell("onError") },
    )
  }
}

@Composable
private fun Asset(options: Options) = with(options) {
  key(identity("src", "display", "viewerClaims", "lens", "transform", "widths", "stream")) {
    CalmLensAsset(
      src = text("src").orEmpty(),
      alt = text("alt"),
      options = AssetView.Options(text("display") ?: "full", claims, text("lens"), transform, widths, flag("stream", true)),
      messages = messages(CalmLensMessages.uploader),
      onExpired = if (has("onExpired")) ({ app.text("onExpired") }) else null,
      onOpen = if (has("onOpen")) ({ url: String -> app.tell("onOpen", mapOf("url" to url)) }) else null,
      player = if (has("onMediaSource")) ({ source -> AppPlayerHost(app, source) }) else null,
    )
  }
}

@Composable
private fun Chat(options: Options) = with(options) {
  CalmLensChat(
    items = remember(json.get("items")) { AppBridge.chatItems(json.get("items")) },
    label = text("label"),
    hasOlder = flag("hasOlder", false),
    typing = texts("typing").orEmpty(),
    disabled = flag("disabled", false),
    composer = remember(json.get("composer"), has("getToken")) {
      AppBridge.composerOptions(json.get("composer"), strings(json.get("composer").asObject().get("messages")), uploadToken)
    },
    messages = messages(CalmLensMessages.chat),
    onSend = if (has("onSend")) ({ message -> app.call("onSend", AppBridge.submission(message)) }) else null,
    onRetry = if (has("onRetry")) ({ item -> app.call("onRetry", mapOf("id" to item.id)) }) else null,
    onReveal = if (has("onReveal")) ({ item -> AppBridge.chatRevealed(app.call("onReveal", mapOf("id" to item.id))) }) else null,
    onReport = if (has("onReport")) ({ item -> app.tell("onReport", mapOf("id" to item.id)) }) else null,
    onLoadOlder = if (has("onLoadOlder")) ({ app.call("onLoadOlder") }) else null,
    onTyping = if (has("onTyping")) ({ app.tell("onTyping") }) else null,
    reactionChoices = remember(json.get("reactionChoices")) {
      json.get("reactionChoices")?.let(AppBridge::chatReactionChoices) ?: ChatReactionChoice.defaults
    },
    onReact = if (has("onReact")) ({ item, emoji -> app.call("onReact", mapOf("id" to item.id, "emoji" to emoji)) }) else null,
  )
}

@Composable
private fun ReportDialog(options: Options) = with(options) {
  if (flag("open", false)) {
    CalmLensReportDialog(
      onReport = { app.call("onReport", mapOf("reason" to it.reason, "note" to it.note)) },
      onClose = { app.tell("onClose") },
      reasons = json.get("reasons")?.let(AppBridge::reportReasons),
      noteMaxLength = number("noteMaxLength") ?: 1000,
      messages = messages(CalmLensMessages.report),
    )
  }
}

@Composable
private fun ReviewQueue(options: Options) = with(options) {
  CalmLensReviewQueue(
    load = { cursor -> AppBridge.reviewQueuePage(app.call("load", mapOf("cursor" to cursor))) },
    onDecide = { item, verdict -> app.call("onDecide", mapOf("id" to item.id, "decision" to verdict.decision.value, "note" to verdict.note)) },
    decisions = texts("decisions")?.mapNotNull { wanted -> ReviewQueueDecision.entries.firstOrNull { it.value == wanted } }
      ?: ReviewQueueDecision.entries,
    coverMedia = flag("coverMedia", true),
    noteMaxLength = number("noteMaxLength") ?: 1499,
    messages = messages(CalmLensMessages.queue),
  )
}

@Composable
private fun Waveform(options: Options) = with(options) {
  CalmLensWaveform(
    peaks = remember(json.get("peaks")) { json.get("peaks")?.asJsonArray?.map { it.asDouble }.orEmpty() },
    currentTime = decimal("currentTime") ?: 0.0,
    duration = decimal("duration") ?: 0.0,
    playing = flag("playing", false),
    range = range,
    minRange = decimal("minRange") ?: 0.1,
    trackOnly = flag("trackOnly", false),
    label = text("label"),
    disabled = flag("disabled", false),
    messages = messages(CalmLensMessages.viewer),
    onSeek = ::seek,
    onPlayingChange = ::playingChange,
    onRangeChange = rangeChange,
  )
}

@Composable
private fun Filmstrip(options: Options) = with(options) {
  CalmLensFilmstrip(
    src = text("src").orEmpty(),
    currentTime = decimal("currentTime") ?: 0.0,
    duration = decimal("duration") ?: 0.0,
    playing = flag("playing", false),
    range = range,
    minRange = decimal("minRange") ?: 0.1,
    trackOnly = flag("trackOnly", false),
    label = text("label"),
    disabled = flag("disabled", false),
    messages = messages(CalmLensMessages.viewer),
    onSeek = ::seek,
    onPlayingChange = ::playingChange,
    onRangeChange = rangeChange,
  )
}

@Composable
private fun Cropper(options: Options) = with(options) {
  CalmLensCropper(
    src = text("src").orEmpty(),
    imageSize = json.get("imageSize")?.asObject()?.let { CalmLensImageSize(it.get("width").asDouble, it.get("height").asDouble) },
    value = AppBridge.imageCrop(json.get("value")),
    aspectRatio = decimal("aspectRatio"),
    shapes = texts("shapes").orEmpty().map(AppBridge::cropShape),
    label = text("label"),
    disabled = flag("disabled", false),
    messages = messages(CalmLensMessages.uploader),
    onChange = { app.tell("onChange", AppBridge.crop(it)) },
  )
}

@Composable
private fun PageStrip(options: Options) = with(options) {
  CalmLensPageStrip(
    src = text("src").orEmpty(),
    pages = numbers("pages"),
    selected = number("selected"),
    rotate = number("rotate") ?: 0,
    label = text("label"),
    disabled = flag("disabled", false),
    messages = messages(CalmLensMessages.pages),
    onPagesChange = if (has("onPagesChange")) ({ pages -> app.tell("onPagesChange", mapOf("pages" to pages)) }) else null,
    onSelect = { app.tell("onSelect", mapOf("page" to it)) },
  )
}

/** A view as tall as its content, whose height Dart is told. */
@Composable
private fun Fitted(app: AppLink, content: @Composable () -> Unit) = AppBridge.FittedHeight(app::resized, content)

/** Where the app's player sits: hands Dart each source, and takes it away when the view shows something else. */
@Composable
private fun AppPlayerHost(app: AppLink, source: CalmLensMediaSource) {
  LaunchedEffect(source.url, source.resumeFrom) {
    app.media = source
    app.tell(
      "onMediaSource",
      mapOf("source" to AppBridge.mediaSource(source)),
    )
  }
  DisposableEffect(app) {
    onDispose {
      app.media = null
      app.tell("onMediaSource", mapOf("source" to null))
    }
  }
}
