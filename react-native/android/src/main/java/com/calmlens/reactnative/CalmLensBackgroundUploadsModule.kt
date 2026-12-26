package com.calmlens.reactnative

import android.content.Context
import android.net.Uri
import com.calmlens.android.BackgroundUpload
import com.calmlens.android.BackgroundUploadConfig
import com.calmlens.android.BackgroundUploadRequest
import com.calmlens.android.BackgroundUploadStatus
import com.calmlens.android.BackgroundUploadTokenProvider
import com.calmlens.android.CalmLensBackgroundUploads
import com.calmlens.app.HumanCheck
import com.calmlens.exception.CalmLensException
import com.google.gson.Gson
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.UUID
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.ExecutionException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/**
 * Background uploads for React Native: the Android library's own, which carry on when JavaScript isn't
 * running. Uploads and options cross as JSON. While JavaScript runs, it can supply client tokens and
 * the human check, which the native side asks for with `onRequest` events.
 */
class CalmLensBackgroundUploadsModule : Module() {
  private val context: Context get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()
  private val waiting = ConcurrentHashMap<String, CompletableFuture<String?>>()
  private var listening: AutoCloseable? = null

  override fun definition() = ModuleDefinition {
    Name("CalmLensBackgroundUploads")

    Events("onChange", "onRequest")

    OnStartObserving("onChange") {
      listening?.close()
      listening = CalmLensBackgroundUploads.addListener(context) { sendEvent("onChange", mapOf("upload" to json(it))) }
    }

    OnStopObserving("onChange") {
      listening?.close()
      listening = null
    }

    OnDestroy {
      listening?.close()
      listening = null
      waiting.values.forEach { it.completeExceptionally(IllegalStateException("JavaScript stopped")) }
      waiting.clear()
      // Nobody answers this module's requests any more. A module that replaced it has set its own.
      appContext.reactContext?.applicationContext?.let { stopAsking(it) }
    }

    AsyncFunction("configure") { options: String -> configure(parse(options)) }

    AsyncFunction("enqueue") Coroutine { request: String -> io { json(CalmLensBackgroundUploads.enqueue(context, uploadRequest(parse(request)))) } }

    AsyncFunction("list") Coroutine { -> io { CalmLensBackgroundUploads.list(context).joinToString(",", "[", "]") { json(it) } } }

    AsyncFunction("get") Coroutine { id: String -> io { CalmLensBackgroundUploads.get(context, id)?.let { json(it) } } }

    AsyncFunction("cancel") Coroutine { id: String -> io { CalmLensBackgroundUploads.cancel(context, id) } }

    AsyncFunction("retry") Coroutine { id: String -> io { CalmLensBackgroundUploads.retry(context, id) } }

    AsyncFunction("remove") Coroutine { id: String -> io { CalmLensBackgroundUploads.remove(context, id) } }

    AsyncFunction("clear") Coroutine { -> io { CalmLensBackgroundUploads.clear(context) } }

    AsyncFunction("resume") Coroutine { -> io { CalmLensBackgroundUploads.resume(context) } }

    AsyncFunction("answer") { requestId: String, value: String?, message: String? ->
      val request = waiting.remove(requestId)
      if (message == null) request?.complete(value) else request?.completeExceptionally(IllegalStateException(message))
      Unit
    }
  }

  /** Runs what reads or copies files, giving JavaScript the SDK's error code. */
  private suspend fun <T> io(work: () -> T): T = withContext(Dispatchers.IO) {
    try {
      work()
    } catch (failure: CalmLensException) {
      throw CodedException(failure.code, failure.message, failure)
    }
  }

  private fun configure(options: JsonObject) {
    val lasting = BackgroundUploadConfig(notificationTitle = options.text("notificationTitle"), baseUrl = options.text("baseUrl"))
    synchronized(CalmLensBackgroundUploadsModule) {
      configured = this
      withoutJavaScript = lasting
    }
    CalmLensBackgroundUploads.configure(
      context,
      BackgroundUploadConfig(
        getToken = if (options.flag("getsTokens")) {
          BackgroundUploadTokenProvider { ask(TOKEN_SECONDS, mapOf("kind" to "token", "upload" to json(it))) }
        } else null,
        humanCheck = if (options.flag("runsHumanCheck")) {
          HumanCheck { ask(HUMAN_CHECK_SECONDS, mapOf("kind" to "humanCheck", "mode" to it.mode(), "action" to it.action())).orEmpty() }
        } else null,
        notificationTitle = lasting.notificationTitle,
        baseUrl = lasting.baseUrl,
      ),
    )
  }

  private fun stopAsking(context: Context) {
    val lasting = synchronized(CalmLensBackgroundUploadsModule) {
      if (configured !== this) return
      configured = null
      withoutJavaScript
    }
    CalmLensBackgroundUploads.configure(context, lasting)
  }

  private fun uploadRequest(options: JsonObject): BackgroundUploadRequest {
    val uri = options.text("uri").orEmpty()
    return BackgroundUploadRequest(
      uploaderId = options.text("uploaderId").orEmpty(),
      uri = if (uri.startsWith("/")) Uri.fromFile(File(uri)) else Uri.parse(uri),
      projectId = options.text("projectId"),
      name = options.text("name"),
      contentType = options.text("contentType"),
      token = options.text("token"),
      tokenUrl = options.text("tokenUrl"),
      metadata = options.get("metadata")?.takeIf { it.isJsonObject }?.asJsonObject?.entrySet().orEmpty().associate { it.key to it.value.asString },
      idempotencyKey = options.text("idempotencyKey"),
      baseUrl = options.text("baseUrl"),
    )
  }

  /** Asks JavaScript and waits for its answer, off the main thread. */
  private fun ask(seconds: Long, request: Map<String, Any?>): String? {
    val requestId = UUID.randomUUID().toString()
    val answer = CompletableFuture<String?>()
    waiting[requestId] = answer
    try {
      sendEvent("onRequest", request + ("requestId" to requestId))
      return answer.get(seconds, TimeUnit.SECONDS)
    } catch (failure: ExecutionException) {
      throw failure.cause as? Exception ?: failure
    } finally {
      waiting.remove(requestId)
    }
  }

  private companion object {
    const val TOKEN_SECONDS = 60L
    const val HUMAN_CHECK_SECONDS = 600L

    /** The module whose JavaScript answers for the process's uploads. */
    var configured: CalmLensBackgroundUploadsModule? = null
    var withoutJavaScript = BackgroundUploadConfig()

    val gson = Gson()

    fun parse(json: String): JsonObject = JsonParser.parseString(json).asJsonObject

    fun JsonObject.text(name: String): String? = get(name)?.takeIf { it.isJsonPrimitive }?.asString?.ifBlank { null }

    fun JsonObject.flag(name: String): Boolean = get(name)?.takeIf { it.isJsonPrimitive }?.asBoolean == true

    fun json(upload: BackgroundUpload): String = gson.toJson(
      mapOf(
        "id" to upload.id,
        "uploaderId" to upload.uploaderId,
        "projectId" to upload.projectId,
        "name" to upload.name,
        "contentType" to upload.contentType,
        "size" to upload.size,
        "status" to when (upload.status) {
          BackgroundUploadStatus.WAITING -> "waiting"
          BackgroundUploadStatus.WAITING_FOR_TOKEN -> "waiting-for-token"
          BackgroundUploadStatus.UPLOADING -> "uploading"
          BackgroundUploadStatus.UPLOADED -> "uploaded"
          BackgroundUploadStatus.FAILED -> "failed"
          BackgroundUploadStatus.CANCELLED -> "cancelled"
        },
        "bytesSent" to upload.bytesSent,
        "assetId" to upload.assetId,
        "errorCode" to upload.errorCode,
        "errorMessage" to upload.errorMessage,
        "metadata" to upload.metadata,
        "createdAt" to upload.createdAt,
      ),
    )
  }
}
