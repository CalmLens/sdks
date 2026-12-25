package com.calmlens.reactnative

import android.os.Handler
import android.os.Looper
import com.calmlens.android.ChatAttachment
import com.calmlens.android.ChatItem
import com.calmlens.android.ChatItemStatus
import com.calmlens.android.ChatReaction
import com.calmlens.android.ChatReactionChoice
import com.calmlens.android.ChatRevealed
import com.calmlens.android.EditorPhoto
import com.calmlens.android.EditorPhotoStatus
import com.calmlens.android.ReportReason
import com.calmlens.android.ReviewQueueItem
import com.calmlens.android.ReviewQueuePage
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.time.Instant
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.withTimeout

// The app's own data for the chat, report dialog, photo editor and review queue, which JavaScript
// sends as JSON with its dates in milliseconds since the epoch.

private fun JsonObject.string(key: String): String? = get(key)?.takeIf { it.isJsonPrimitive }?.asString

private fun JsonObject.flag(key: String): Boolean = get(key)?.takeIf { it.isJsonPrimitive }?.asBoolean ?: false

private fun JsonObject.instant(key: String): Instant? = get(key)?.takeIf { it.isJsonPrimitive }?.let { Instant.ofEpochMilli(it.asLong) }

private fun JsonObject.objects(key: String): List<JsonObject> = objects(get(key))

private fun objects(value: JsonElement?): List<JsonObject> =
  value?.takeIf { it.isJsonArray }?.asJsonArray?.filter { it.isJsonObject }?.map { it.asJsonObject }.orEmpty()

internal fun jsonObject(json: String?): JsonObject =
  json?.let { JsonParser.parseString(it) }?.takeIf { it.isJsonObject }?.asJsonObject ?: JsonObject()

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

internal fun chatItems(json: String): List<ChatItem> = objects(JsonParser.parseString(json)).mapNotNull { item ->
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

internal fun chatReactionChoices(json: String): List<ChatReactionChoice> = objects(JsonParser.parseString(json)).mapNotNull { choice ->
  ChatReactionChoice(choice.string("emoji") ?: return@mapNotNull null, choice.string("label") ?: return@mapNotNull null)
}

internal fun chatRevealed(json: String?): ChatRevealed = jsonObject(json).let { shown ->
  ChatRevealed(shown.string("text"), if (shown.has("attachments")) shown.objects("attachments").mapNotNull(::attachment) else null)
}

internal fun reportReasons(json: String): List<ReportReason> = objects(JsonParser.parseString(json)).mapNotNull { reason ->
  ReportReason(reason.string("id") ?: return@mapNotNull null, reason.string("label").orEmpty(), reason.flag("noteRequired"))
}

internal fun editorPhotos(json: String): List<EditorPhoto> = objects(JsonParser.parseString(json)).mapNotNull { photo ->
  EditorPhoto(
    id = photo.string("id") ?: return@mapNotNull null,
    url = photo.string("url"),
    alt = photo.string("alt"),
    status = named<EditorPhotoStatus>(photo.string("status")) ?: EditorPhotoStatus.ACCEPTED,
    statusText = photo.string("statusText"),
  )
}

internal fun reviewQueuePage(json: String?): ReviewQueuePage = jsonObject(json).let { page ->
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

/** The app's callbacks, run in JavaScript, by request. */
internal object CallRequests {
  /** An error the app's callback threw, with its message for the view to show. */
  private class CallFailed(message: String?) : Exception(message)

  // As long as an app's own request could take, uploads included.
  private const val TIMEOUT_MS = 600_000L
  private val main = Handler(Looper.getMainLooper())
  private val waiting = ConcurrentHashMap<String, CompletableDeferred<String?>>()

  /** Has JavaScript run a callback, and waits for what it resolves to, as JSON. */
  suspend fun call(name: String, payload: Map<String, Any?>, dispatch: (Map<String, Any?>) -> Unit): String? {
    val requestId = UUID.randomUUID().toString()
    val answer = CompletableDeferred<String?>()
    waiting[requestId] = answer
    send(requestId, name, payload, dispatch)
    try {
      return withTimeout(TIMEOUT_MS) { answer.await() }
    } catch (_: kotlinx.coroutines.TimeoutCancellationException) {
      throw CallFailed(null)
    } finally {
      waiting.remove(requestId)
    }
  }

  /** Has JavaScript run a callback that answers nothing. */
  fun tell(name: String, payload: Map<String, Any?>, dispatch: (Map<String, Any?>) -> Unit) =
    send(UUID.randomUUID().toString(), name, payload, dispatch)

  private fun send(requestId: String, name: String, payload: Map<String, Any?>, dispatch: (Map<String, Any?>) -> Unit) {
    main.post { dispatch(mapOf("requestId" to requestId, "name" to name, "payload" to payload)) }
  }

  fun resolve(requestId: String, value: String?, failed: Boolean, message: String?) {
    val answer = waiting.remove(requestId) ?: return
    if (failed) answer.completeExceptionally(CallFailed(message)) else answer.complete(value)
  }
}
