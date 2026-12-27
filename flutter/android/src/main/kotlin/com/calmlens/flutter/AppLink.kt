package com.calmlens.flutter

import android.os.Handler
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.calmlens.android.CalmLensMediaSource
import com.calmlens.android.MediaPlayback
import com.google.gson.Gson
import com.google.gson.GsonBuilder
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import io.flutter.plugin.common.BinaryMessenger
import io.flutter.plugin.common.MethodCall
import io.flutter.plugin.common.MethodChannel
import java.util.concurrent.CompletableFuture
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.future.await

/** An error the app's callback threw, with its message when it's for the person to see. */
internal class CallFailed(message: String?) : Exception(message)

internal fun JsonElement?.asObject(): JsonObject = this?.takeIf { it.isJsonObject }?.asJsonObject ?: JsonObject()

internal fun JsonObject.string(key: String): String? = get(key)?.takeIf { it.isJsonPrimitive }?.asString

/** What Dart asked a view to show. */
internal data class Shown(val widget: String, val options: JsonObject)

/** A view's options from Dart, and its way back to the app's callbacks. */
internal class AppLink(messenger: BinaryMessenger, id: Int) : MethodChannel.MethodCallHandler {
  private val channel = MethodChannel(messenger, "com.calmlens/view_$id").also { it.setMethodCallHandler(this) }
  private val main = Handler(Looper.getMainLooper())

  /** The widget to show, once Dart has said. */
  var shown by mutableStateOf<Shown?>(null)
    private set

  /** The player an asset's source is with, for what Dart says about it. */
  var media: CalmLensMediaSource? = null

  override fun onMethodCall(call: MethodCall, result: MethodChannel.Result) {
    when (call.method) {
      "update" -> shown = Shown(call.argument<String>("widget")!!, JsonParser.parseString(call.argument<String>("options")).asObject())
      "mediaFailed" -> media?.failed(MediaPlayback(call.argument<Double>("position") ?: 0.0, call.argument<Boolean>("playing") ?: false))
      "mediaLoaded" -> media?.loaded()
      else -> return result.notImplemented()
    }
    result.success(null)
  }

  private fun send(name: String, payload: Map<String, Any?>, timeoutMs: Long = CALL_TIMEOUT_MS): CompletableFuture<JsonElement> {
    val answer = CompletableFuture<JsonElement>()
    main.post {
      channel.invokeMethod(
        "call",
        mapOf("name" to name, "payload" to gson.toJson(payload)),
        object : MethodChannel.Result {
          override fun success(result: Any?) {
            answer.complete(JsonParser.parseString(result as? String ?: "null"))
          }

          override fun error(code: String, message: String?, details: Any?) {
            answer.completeExceptionally(CallFailed(message))
          }

          override fun notImplemented() {
            answer.completeExceptionally(CallFailed(null))
          }
        },
      )
    }
    main.postDelayed({ answer.completeExceptionally(CallFailed(null)) }, timeoutMs)
    return answer
  }

  /** Runs one of the app's callbacks, and waits for what it resolves to. */
  suspend fun call(name: String, payload: Map<String, Any?> = emptyMap(), timeoutMs: Long = CALL_TIMEOUT_MS): JsonElement =
    send(name, payload, timeoutMs).await()

  /** Runs a callback that answers nothing. */
  fun tell(name: String, payload: Map<String, Any?> = emptyMap()) {
    main.post { channel.invokeMethod("call", mapOf("name" to name, "payload" to gson.toJson(payload))) }
  }

  /** The app's answer to [name], as text. */
  suspend fun text(name: String): String = textOf(name, call(name, timeoutMs = TOKEN_TIMEOUT_MS))

  /** The app's client token, for a caller that waits off the main thread. */
  fun waitForToken(): String = textOf("getToken", send("getToken", emptyMap(), TOKEN_TIMEOUT_MS).get(TOKEN_TIMEOUT_MS, TimeUnit.MILLISECONDS))

  private fun textOf(name: String, answer: JsonElement): String =
    answer.takeIf { it.isJsonPrimitive }?.asString?.ifBlank { null } ?: throw IllegalStateException("$name returned nothing")

  /** Tells Dart how tall the content is. */
  fun resized(height: Double) {
    main.post { channel.invokeMethod("height", height) }
  }

  /** Has Flutter scroll to the field being typed in, which it only does for its own. */
  fun focused(area: List<Double>) {
    main.post { channel.invokeMethod("focused", area) }
  }

  fun close() = channel.setMethodCallHandler(null)

  private companion object {
    // As long as an app's own request could take, uploads included.
    const val CALL_TIMEOUT_MS = 600_000L
    const val TOKEN_TIMEOUT_MS = 60_000L
    val gson: Gson = GsonBuilder().serializeNulls().create()
  }
}
