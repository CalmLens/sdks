package com.calmlens.android

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.ColorScheme
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.compositeOver
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.constrainHeight
import androidx.compose.ui.unit.dp
import com.calmlens.app.CalmLensAppClient
import com.calmlens.app.Comment
import com.calmlens.app.PickedAsset
import com.google.gson.Gson
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.time.Instant

/** Marks what CalmLens's React Native and Flutter packages share. It isn't for apps, and can change in any release. */
@RequiresOptIn("Shared by CalmLens's own React Native and Flutter packages. It can change in any release.")
@Retention(AnnotationRetention.BINARY)
@Target(AnnotationTarget.CLASS)
public annotation class CalmLensBridgeApi

/**
 * What the React Native and Flutter packages both need to show these views: their options read from
 * JSON, and what the views tell the app as maps to send back. Dates are in milliseconds since the
 * epoch.
 */
@CalmLensBridgeApi
public object AppBridge {
  /** The value [json] holds; null for none, or for text that isn't JSON. */
  public fun parse(json: String?): JsonElement? = json?.let { runCatching { JsonParser.parseString(it) }.getOrNull() }

  public fun chatItems(json: JsonElement?): List<ChatItem> = objects(json).mapNotNull { item ->
    ChatItem(
      id = item.string("id") ?: return@mapNotNull null,
      mine = item.flag("mine"),
      author = item.get("author")?.takeIf { it.isJsonObject }?.asJsonObject?.let { author ->
        author.string("name")?.let { ChatItem.Author(it, author.string("avatarUrl")) }
      },
      text = item.string("text"),
      attachments = item.objects("attachments").mapNotNull(::attachment),
      sentAt = item.instant("sentAt"),
      status = named<ChatItemStatus>(item.string("status")) ?: ChatItemStatus.SENT,
      statusText = item.string("statusText"),
      covered = item.flag("covered"),
      read = item.flag("read"),
      reactions = item.objects("reactions").mapNotNull { reaction ->
        ChatReaction(
          emoji = reaction.string("emoji") ?: return@mapNotNull null,
          count = reaction.string("count")?.toDoubleOrNull()?.toInt() ?: 1,
          mine = reaction.flag("mine"),
        )
      },
    )
  }

  public fun chatReactionChoices(json: JsonElement?): List<ChatReactionChoice> = objects(json).mapNotNull { choice ->
    ChatReactionChoice(choice.string("emoji") ?: return@mapNotNull null, choice.string("label") ?: return@mapNotNull null)
  }

  public fun chatRevealed(json: JsonElement?): ChatRevealed = json.asObject().let { shown ->
    ChatRevealed(shown.string("text"), if (shown.has("attachments")) shown.objects("attachments").mapNotNull(::attachment) else null)
  }

  public fun reportReasons(json: JsonElement?): List<ReportReason> = objects(json).mapNotNull { reason ->
    ReportReason(reason.string("id") ?: return@mapNotNull null, reason.string("label").orEmpty(), reason.flag("noteRequired"))
  }

  public fun editorPhotos(json: JsonElement?): List<EditorPhoto> = objects(json).mapNotNull { photo ->
    EditorPhoto(
      id = photo.string("id") ?: return@mapNotNull null,
      url = photo.string("url"),
      alt = photo.string("alt"),
      status = named<EditorPhotoStatus>(photo.string("status")) ?: EditorPhotoStatus.ACCEPTED,
      statusText = photo.string("statusText"),
    )
  }

  public fun reviewQueuePage(json: JsonElement?): ReviewQueuePage = json.asObject().let { page ->
    ReviewQueuePage(
      page.objects("items").mapNotNull { item ->
        ReviewQueueItem(
          id = item.string("id") ?: return@mapNotNull null,
          type = named<ReviewQueueItem.Type>(item.string("type")) ?: ReviewQueueItem.Type.FILE,
          text = item.string("text"),
          url = item.string("url"),
          name = item.string("name"),
          alt = item.string("alt"),
          author = item.string("author"),
          queuedAt = item.instant("queuedAt"),
          reason = item.string("reason"),
          reportNote = item.string("reportNote"),
          categories = item.get("categories")?.takeIf { it.isJsonArray }?.asJsonArray?.map { it.asString }.orEmpty(),
          decision = item.string("decision"),
          context = item.objects("context").map { ReviewQueueItem.Post(it.string("text").orEmpty(), it.string("author")) },
        )
      },
      page.string("nextCursor"),
    )
  }

  /** Options for a chat's message box. */
  public fun composerOptions(
    json: JsonElement?,
    messages: Map<String, String>,
    getToken: CalmLensAppClient.UploadTokenProvider?,
  ): ChatComposerOptions {
    val options = json.asObject()
    val defaults = ChatComposerOptions()
    return ChatComposerOptions(
      placeholder = options.string("placeholder"),
      maxLength = options.get("maxLength")?.asInt,
      attachments = options.get("attachments")?.asBoolean ?: defaults.attachments,
      accept = options.getAsJsonArray("accept")?.map { it.asString } ?: defaults.accept,
      multiple = options.get("multiple")?.asBoolean ?: defaults.multiple,
      maxFiles = options.get("maxFiles")?.asInt ?: defaults.maxFiles,
      uploaderId = options.string("uploaderId"),
      token = if (getToken == null) options.string("token") else null,
      getToken = getToken,
      projectId = options.string("projectId"),
      messages = CalmLensMessages.composer.with(messages),
      defaultValue = options.string("defaultValue") ?: defaults.defaultValue,
    )
  }

  /** A transform: a selector string, or options as maps and lists. */
  public fun transform(json: JsonElement?): Any? = Gson().fromJson(json, Any::class.java)

  public fun comment(comment: Comment): Map<String, Any?> =
    mapOf("id" to comment.id(), "status" to comment.status(), "parentId" to comment.parentId())

  public fun review(review: Comment): Map<String, Any?> =
    comment(review) + mapOf("rating" to review.rating(), "title" to review.title(), "verified" to review.verified())

  public fun submission(submission: ComposerSubmission): Map<String, Any?> = mapOf(
    "text" to submission.text,
    "assetIds" to submission.assetIds,
    "files" to submission.files.map { mapOf("name" to it.name, "contentType" to it.contentType) },
  )

  public fun upload(result: UploadResult): Map<String, Any?> = mapOf(
    "assetId" to result.assetId,
    "decision" to result.decision,
    "name" to result.file.name,
    "contentType" to result.file.contentType,
    "unmetFaceRequirement" to result.unmetFaceRequirement,
  )

  public fun failure(failure: UploadFailure): Map<String, Any?> = mapOf(
    "errorCode" to failure.errorCode,
    "assetId" to failure.assetId,
    "name" to failure.file.name,
    "contentType" to failure.file.contentType,
  )

  public fun asset(asset: PickedAsset): Map<String, Any?> = mapOf(
    "id" to asset.id(),
    "name" to asset.name(),
    "mimeType" to asset.mimeType(),
    "kind" to asset.kind(),
    "size" to asset.size(),
    "width" to asset.width(),
    "height" to asset.height(),
    "folderId" to asset.folderId(),
    "createdAt" to asset.createdAt(),
    "url" to asset.url(),
    "previewUrl" to asset.previewUrl(),
    "altText" to asset.altText(),
  )

  /** A source for the app's own player. */
  public fun mediaSource(source: CalmLensMediaSource): Map<String, Any?> = mapOf(
    "kind" to source.kind,
    "src" to source.url,
    "streaming" to source.streaming,
    "poster" to source.poster,
    "peaks" to source.peaks,
    "captions" to source.captions?.let { mapOf("src" to it.src(), "language" to it.language()) },
    "alt" to source.alt,
    "resumeFrom" to source.resumeFrom?.let { mapOf("position" to it.positionSeconds, "playing" to it.playing) },
  )

  /** A crop, or null when it's missing any side. */
  public fun imageCrop(json: JsonElement?): CalmLensImageCrop? {
    val crop = json.asObject()
    fun number(key: String) = crop.string(key)?.toDoubleOrNull()
    return CalmLensImageCrop(
      x = number("x") ?: return null,
      y = number("y") ?: return null,
      width = number("width") ?: return null,
      height = number("height") ?: return null,
      rotate = number("rotate")?.toInt() ?: 0,
      flip = crop.string("flip"),
      shape = cropShape(crop.string("shape")),
    )
  }

  public fun cropShape(name: String?): CalmLensCropShape = named<CalmLensCropShape>(name) ?: CalmLensCropShape.RECTANGLE

  public fun crop(crop: CalmLensImageCrop): Map<String, Any?> = mapOf(
    "x" to crop.x, "y" to crop.y, "width" to crop.width, "height" to crop.height, "rotate" to crop.rotate, "flip" to crop.flip,
    "shape" to crop.shape.name.lowercase(),
  )

  /** The part of a recording that plays, or null without both ends in order. */
  public fun timelineRange(start: Double?, end: Double?): ClosedRange<Double>? =
    if (start != null && end != null && start <= end) start..end else null

  public fun rangeChange(range: ClosedRange<Double>, moved: CalmLensRangeEdge): Map<String, Any?> =
    mapOf("start" to range.start, "end" to range.endInclusive, "moved" to moved.name.lowercase())

  /** A theme: colours as `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()` or `rgba()`, and the radius. */
  public fun style(json: JsonElement?): CalmLensStyle {
    val theme = json.asObject()
    fun color(key: String) = theme.string(key)?.let(::parseColor)
    return CalmLensStyle(
      accent = color("accent"),
      accentText = color("accentText"),
      text = color("text"),
      muted = color("muted"),
      border = color("border"),
      surface = color("surface"),
      background = color("background"),
      success = color("success"),
      warning = color("warning"),
      danger = color("danger"),
      radius = theme.string("radius")?.toFloatOrNull()?.dp,
    )
  }

  /**
   * Shows [content] in the app's theme and with its icons, each the name of a drawable of its own. These apps have no Material theme for the views to follow, so
   * this makes one: light or dark as the app is, in the theme's colours.
   */
  @Composable
  public fun Themed(theme: JsonElement?, icons: JsonElement?, content: @Composable () -> Unit) {
    val style = remember(theme) { style(theme) }
    val dark = isSystemInDarkTheme()
    val colors = remember(style, dark) { colorScheme(style, dark) }
    MaterialTheme(colorScheme = colors) {
      CompositionLocalProvider(
        LocalCalmLensStyle provides style, LocalCalmLensIcons provides ownIcons(icons), LocalContentColor provides colors.onSurface, content = content,
      )
    }
  }

  /** Lays [content] out at the height it takes at the width it has, and reports that height in dp. */
  @Composable
  public fun FittedHeight(onHeight: (Double) -> Unit, content: @Composable () -> Unit) {
    Layout(content) { measurables, constraints ->
      val placeables = measurables.map { it.measure(constraints.copy(minHeight = 0, maxHeight = Constraints.Infinity)) }
      val height = placeables.maxOfOrNull { it.height } ?: 0
      onHeight((height / density).toDouble())
      layout(constraints.maxWidth, constraints.constrainHeight(height)) { placeables.forEach { it.place(0, 0) } }
    }
  }
}

private fun JsonObject.string(key: String): String? = get(key)?.takeIf { it.isJsonPrimitive }?.asString

private fun JsonObject.flag(key: String): Boolean = get(key)?.takeIf { it.isJsonPrimitive }?.asBoolean ?: false

private fun JsonObject.instant(key: String): Instant? = get(key)?.takeIf { it.isJsonPrimitive }?.let { Instant.ofEpochMilli(it.asLong) }

private fun JsonObject.objects(key: String): List<JsonObject> = objects(get(key))

private fun objects(value: JsonElement?): List<JsonObject> =
  value?.takeIf { it.isJsonArray }?.asJsonArray?.filter { it.isJsonObject }?.map { it.asJsonObject }.orEmpty()

private fun JsonElement?.asObject(): JsonObject = this?.takeIf { it.isJsonObject }?.asJsonObject ?: JsonObject()

private inline fun <reified T : Enum<T>> named(name: String?): T? = enumValues<T>().firstOrNull { it.name.equals(name, ignoreCase = true) }

private fun attachment(json: JsonObject): ChatAttachment? {
  return ChatAttachment(
    type = named<ChatAttachment.Type>(json.string("type")) ?: return null,
    url = json.string("url") ?: return null,
    name = json.string("name"),
    alt = json.string("alt"),
    width = json.string("width")?.toDoubleOrNull()?.toInt(),
    height = json.string("height")?.toDoubleOrNull()?.toInt(),
  )
}

/** The app's icons, by the names of its drawables. */
@Composable
private fun ownIcons(json: JsonElement?): CalmLensIcons {
  val context = LocalContext.current
  val ids = remember(json) {
    json.asObject().entrySet().mapNotNull { (key, value) ->
      val name = value.takeIf { it.isJsonPrimitive }?.asString ?: return@mapNotNull null
      val id = context.resources.getIdentifier(name, "drawable", context.packageName)
      if (id == 0) null else key to id
    }
  }
  if (ids.isEmpty()) return remember { CalmLensIcons() }
  val own = ids.associate { (key, id) -> key to CalmLensIcon(painterResource(id)) }
  return remember(own) {
    val base = CalmLensIcons()
    CalmLensIcons(
      play = own["play"] ?: base.play,
      pause = own["pause"] ?: base.pause,
      star = own["star"] ?: base.star,
      starFilled = own["starFilled"] ?: base.starFilled,
      react = own["react"] ?: base.react,
      report = own["report"] ?: base.report,
      more = own["more"] ?: base.more,
      attach = own["attach"] ?: base.attach,
      send = own["send"] ?: base.send,
      add = own["add"] ?: base.add,
      remove = own["remove"] ?: base.remove,
      check = own["check"] ?: base.check,
      success = own["success"] ?: base.success,
      warning = own["warning"] ?: base.warning,
      error = own["error"] ?: base.error,
      camera = own["camera"] ?: base.camera,
      folder = own["folder"] ?: base.folder,
      image = own["image"] ?: base.image,
      video = own["video"] ?: base.video,
      audio = own["audio"] ?: base.audio,
      document = own["document"] ?: base.document,
      file = own["file"] ?: base.file,
      previousPage = own["previousPage"] ?: base.previousPage,
      nextPage = own["nextPage"] ?: base.nextPage,
      captions = own["captions"] ?: base.captions,
      captionsOff = own["captionsOff"] ?: base.captionsOff,
      rotate = own["rotate"] ?: base.rotate,
      mirror = own["mirror"] ?: base.mirror,
      zoomIn = own["zoomIn"] ?: base.zoomIn,
      zoomOut = own["zoomOut"] ?: base.zoomOut,
      grip = own["grip"] ?: base.grip,
    )
  }
}

private fun colorScheme(style: CalmLensStyle, dark: Boolean): ColorScheme {
  val base = if (dark) darkColorScheme() else lightColorScheme()
  val panel = style.surface ?: if (dark) Color(0xFF1C1C1E) else Color.White
  val text = style.text ?: if (dark) Color.White else Color(0xFF1C1C1E)
  val muted = style.muted ?: if (dark) Color(0xFFAEAEB2) else Color(0xFF5C5C61)
  val filled = style.surface ?: if (dark) Color(0xFF2C2C2E) else Color(0xFFF2F2F7)
  val border = style.border ?: if (dark) Color(0xFF48484A) else Color(0xFFD1D1D6)
  val accent = style.accent ?: base.primary
  return base.copy(
    primary = accent,
    onPrimary = style.accentText ?: base.onPrimary,
    // Quieter buttons: a tint of the accent over the panel.
    secondaryContainer = accent.copy(alpha = 0.16f).compositeOver(panel),
    onSecondaryContainer = text,
    background = style.background ?: panel,
    onBackground = text,
    surface = panel,
    onSurface = text,
    surfaceVariant = filled,
    onSurfaceVariant = muted,
    surfaceContainerLowest = panel,
    surfaceContainerLow = panel,
    surfaceContainer = panel,
    surfaceContainerHigh = panel,
    surfaceContainerHighest = filled,
    surfaceTint = Color.Transparent,
    outline = muted,
    outlineVariant = border,
    error = style.danger ?: base.error,
  )
}

private fun parseColor(value: String): Color? {
  val text = value.trim().lowercase()
  if (text == "transparent") return Color.Transparent
  if (text.startsWith("#")) {
    var hex = text.drop(1)
    if (hex.length == 3 || hex.length == 4) hex = hex.map { "$it$it" }.joinToString("")
    val number = hex.toLongOrNull(16) ?: return null
    return when (hex.length) {
      6 -> Color(0xFF000000 or number)
      8 -> Color(((number and 0xFF) shl 24) or (number shr 8))
      else -> null
    }
  }
  if (!text.startsWith("rgb")) return null
  val parts = text.substringAfter("(").substringBeforeLast(")").split(',', ' ', '/').mapNotNull { it.toFloatOrNull() }
  if (parts.size < 3) return null
  return Color(parts[0] / 255f, parts[1] / 255f, parts[2] / 255f, parts.getOrElse(3) { 1f })
}
