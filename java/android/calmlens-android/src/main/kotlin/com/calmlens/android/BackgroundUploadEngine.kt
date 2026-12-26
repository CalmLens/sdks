package com.calmlens.android

import com.calmlens.ErrorCodes
import com.calmlens.app.HumanCheck
import com.calmlens.exception.CalmLensException
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.io.IOException
import java.net.SocketTimeoutException
import java.nio.charset.StandardCharsets
import java.util.Base64
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import okhttp3.Call
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.MediaType
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okio.BufferedSink

/** Tells a run's threads to stop, and wakes those waiting between tries. */
internal class StopSignal {
  private val latch = CountDownLatch(1)
  val stopped get() = latch.count == 0L

  fun stop() = latch.countDown()

  /** Waits for [millis]; returns whether it was stopped. */
  fun await(millis: Long): Boolean = latch.await(millis, TimeUnit.MILLISECONDS)
}

/**
 * Sends one upload at a time to the end, a request at a time, storing what the API has after each.
 *
 * The API keeps idempotency keys apart by client token, so an upload keeps the token it started with:
 * a retry with the same token and key finds the first try's asset. A new token is only safe when no
 * earlier request could have completed an asset, or when both tokens name the same external ID, which
 * the API gives to one asset only.
 */
internal class UploadEngine(
  private val store: UploadStore,
  private val source: UploadSource,
  private val release: (UploadRecord) -> Unit,
  private val client: OkHttpClient = defaultClient(),
  private val retryDelayMs: Long = 1_000,
  private val config: (UploadRecord) -> BackgroundUploadConfig,
) {
  enum class Outcome { FINISHED, LATER }

  private class Reply(val status: Int, val json: JsonObject?, val retryAfterMs: Long?) {
    val ok get() = status in 200..299 && status != 204
    val code: String get() = json?.text("code") ?: ErrorCodes.SDK_HTTP_ERROR
    val message: String get() = json?.text("message") ?: "HTTP $status"
    val details: JsonObject? get() = json?.child("details")
  }

  private class Fatal(val code: String, message: String) : Exception(message)

  private class Transient(val code: String, message: String, val retryAfterMs: Long? = null) : Exception(message)

  private class NoToken : Exception()

  private val calls = ConcurrentHashMap<String, Call>()
  private val passes = ConcurrentHashMap<String, Pair<String, Long>>()

  /** Ends the request an upload is making. */
  fun abort(id: String) {
    calls[id]?.cancel()
  }

  /** Ends every request. */
  fun abortAll() = calls.values.forEach { it.cancel() }

  /** Sends an upload until it finishes, has to wait, or [stop] says so. */
  fun run(id: String, stop: StopSignal): Outcome {
    var failures = 0
    while (true) {
      val record = store.get(id) ?: return Outcome.FINISHED
      if (record.finished) return Outcome.FINISHED
      if (stop.stopped) return later(id)
      try {
        val sending = store.update(id, persist = false) { it.copy(status = BackgroundUploadStatus.UPLOADING) } ?: return Outcome.FINISHED
        if (sending.startedAssetId == null) start(sending) else part(sending)
        failures = 0
      } catch (_: NoToken) {
        store.update(id) { it.copy(status = BackgroundUploadStatus.WAITING_FOR_TOKEN) }
        return Outcome.FINISHED
      } catch (failure: Fatal) {
        fail(id, failure.code, failure.message)
        return Outcome.FINISHED
      } catch (failure: Transient) {
        if (stop.stopped) return later(id)
        if (System.currentTimeMillis() - record.queuedAt > GIVE_UP_AFTER_MS) {
          fail(id, failure.code, failure.message)
          return Outcome.FINISHED
        }
        store.update(id) { it.copy(errorCode = failure.code, errorMessage = failure.message) }
        val delay = failure.retryAfterMs ?: (retryDelayMs shl failures)
        failures++
        if (failures > MAX_TRIES_PER_RUN || delay > MAX_WAIT_IN_RUN_MS || stop.await(delay)) return later(id)
      } catch (failure: Exception) {
        // Such as a full disk. Tried again with the next run.
        runCatching { store.update(id) { it.copy(errorCode = ErrorCodes.SDK_TRANSPORT_ERROR, errorMessage = failure.toString()) } }
        return later(id)
      }
    }
  }

  private fun later(id: String): Outcome {
    store.update(id, persist = false) { if (it.finished) it else it.copy(status = BackgroundUploadStatus.WAITING) }
    return Outcome.LATER
  }

  private fun fail(id: String, code: String, message: String?) {
    store.update(id) {
      it.copy(
        status = BackgroundUploadStatus.FAILED,
        // A refused token isn't tried again; one that may have created the asset is kept to find it by.
        token = if (it.startSent || it.startedAssetId != null) it.token else null,
        errorCode = code,
        errorMessage = message,
        finishedAt = System.currentTimeMillis(),
      )
    }
  }

  private fun complete(record: UploadRecord, assetId: String) {
    store.update(record.id) {
      it.copy(
        status = BackgroundUploadStatus.UPLOADED,
        assetId = assetId,
        bytesSent = it.size,
        // A photo editor reads the asset's decision with it, for up to a day.
        token = if (it.photoEditor) it.token else null,
        startSent = false,
        finalSent = false,
        errorCode = null,
        errorMessage = null,
        finishedAt = System.currentTimeMillis(),
      )
    }?.let(release)
  }

  // ---------------------------------------------------------------- Requests

  /** Sends the file, or its first part, which creates the asset. */
  private fun start(stored: UploadRecord) {
    var record = stored
    if (record.token == null) {
      record = withNewToken(record)
    } else if (!record.startSent && expired(record.token)) {
      // By the device's clock, which may be wrong: without another token, the API decides.
      record = try { withNewToken(record) } catch (_: NoToken) { record }
    }
    val inParts = record.size > PART_BYTES
    val length = minOf(record.size, PART_BYTES)
    val url = assetsUrl(record).addQueryParameter("wait", "false").addQueryParameter("contentType", record.contentType)
      .addQueryParameter("sizeInBytes", length.toString())
    if (inParts) url.addQueryParameter("partNumber", "1").addQueryParameter("isFinal", "false").addQueryParameter("totalSizeInBytes", record.size.toString())
    val address = url.build()
    val kind = if (inParts) "part" else "content"

    if (inParts && record.startSent) {
      // Asks what an earlier try left behind before sending the part again.
      val probe = send(record, startRequest(record, address, kind).header("Idempotency-Replay-Only", "true").post(form(record, 0, 0) {}).build())
      if (probe.ok) return started(record, probe, inParts)
      if (probe.status != 204) return startRefused(record, probe)
    }
    val reply = send(record, startRequest(record, address, kind).post(
      form(record, 0, length) { store.update(record.id) { it.copy(startSent = true) } },
    ).build())
    if (reply.ok) return started(record, reply, inParts)
    // The API frees the key of a request it refuses, so this try created nothing.
    if (reply.status in 400..499 && reply.code != IN_PROGRESS) store.update(record.id) { it.copy(startSent = record.startSent) }
    startRefused(record, reply)
  }

  private fun started(record: UploadRecord, reply: Reply, inParts: Boolean) {
    val assetId = reply.json?.text("id") ?: throw Transient(ErrorCodes.SDK_INVALID_RESPONSE, "The API returned no uploaded asset")
    val upload = reply.json.child("upload")
    if (!inParts || upload?.text("status") == "completed") return complete(record, assetId)
    val received = (upload?.number("partsReceived")?.toInt() ?: 1).coerceIn(1, partCount(record) - 1)
    store.update(record.id) {
      it.copy(startedAssetId = assetId, partsReceived = received, startSent = false, bytesSent = received * PART_BYTES, errorCode = null, errorMessage = null)
    }
  }

  private fun startRefused(record: UploadRecord, reply: Reply) {
    when (reply.code) {
      TOKEN_EXPIRED -> {
        // A lost first part leaves only an unfinished upload behind, but a whole file may have become an
        // asset under the old token, which can no longer ask.
        if (record.startSent && partCount(record) == 1) {
          val replacement = newToken(record)
          val externalId = externalId(replacement)
          if (externalId == null || externalId != externalId(record.token))
            throw Fatal(OUTCOME_UNKNOWN, "The upload may have arrived, but its client token expired before the API's answer did")
          store.update(record.id) { it.copy(token = replacement) }
        } else {
          withNewToken(record)
        }
        throw Transient(reply.code, reply.message)
      }
      HUMAN_CHECK_REQUIRED -> passHumanCheck(record, reply)
      "asset/duplicate-external-id" -> {
        // The try whose answer was lost created it, under the token this one replaced.
        val existing = if (record.startSent) reply.details?.text("assetId") else null
        if (existing != null) complete(record, existing) else refuse(reply)
      }
      else -> refuse(reply)
    }
  }

  /** Sends the next part of a file in parts. */
  private fun part(record: UploadRecord) {
    val part = record.partsReceived + 1
    val count = partCount(record)
    val offset = (part - 1) * PART_BYTES
    val length = minOf(PART_BYTES, record.size - offset)
    val isFinal = part == count
    val url = assetsUrl(record).addPathSegment(record.startedAssetId!!).addPathSegment("parts")
      .addQueryParameter("partNumber", part.toString()).addQueryParameter("isFinal", isFinal.toString())
      .addQueryParameter("sizeInBytes", length.toString()).build()
    val body = FileBody(record, OCTET_STREAM, ByteArray(0), offset, length, ByteArray(0)) {
      if (isFinal) store.update(record.id) { it.copy(finalSent = true) }
    }
    val reply = send(record, request(record, url).header("X-CalmLens-Upload", "part").header("Idempotency-Key", "${record.key}:part-$part").post(body).build())
    if (reply.ok) {
      if (isFinal) return complete(record, record.startedAssetId)
      store.update(record.id) { it.copy(partsReceived = part, bytesSent = part * PART_BYTES, errorCode = null, errorMessage = null) }
      return
    }
    if (reply.status in 400..499 && reply.code != IN_PROGRESS) store.update(record.id) { it.copy(finalSent = record.finalSent) }
    when (reply.code) {
      // The API already has the parts before the one it asks for: their responses were lost.
      "upload-part/invalid-number" -> {
        val expected = reply.details?.number("expectedPartNumber")?.toInt()
        if (expected == null || expected !in 2..count || expected == part) refuse(reply)
        store.update(record.id) { it.copy(partsReceived = expected!! - 1) }
        if (expected!! < part) throw Transient(reply.code, reply.message)
      }
      // The final part already arrived and completed the upload.
      "upload/not-open" -> {
        val url = assetsUrl(record).addPathSegment(record.startedAssetId).build()
        val current = send(record, request(record, url).get().build())
        if (current.ok && current.json?.child("upload")?.text("status") == "completed") complete(record, record.startedAssetId)
        else if (current.ok) refuse(reply) else partRefused(record, current)
      }
      else -> partRefused(record, reply)
    }
  }

  private fun partRefused(record: UploadRecord, reply: Reply) {
    if (reply.code != TOKEN_EXPIRED && reply.code != "asset/not-found") refuse(reply)
    if (record.finalSent) {
      if (reply.code == TOKEN_EXPIRED) throw Fatal(OUTCOME_UNKNOWN, "The upload may have finished, but its client token expired before the API's answer did")
      refuse(reply)
    }
    if (reply.code == TOKEN_EXPIRED) {
      // A day after it started. The API may let a new token for the same end user carry on with the upload.
      withNewToken(record)
      throw Transient(reply.code, reply.message)
    }
    // The unfinished upload can't be continued any more, and never becomes an asset: start again.
    if (record.restarts >= MAX_RESTARTS) refuse(reply)
    store.update(record.id) {
      it.copy(token = null, key = UUID.randomUUID().toString(), startedAssetId = null, partsReceived = 0, bytesSent = 0, restarts = it.restarts + 1)
    }
  }

  private fun refuse(reply: Reply): Nothing {
    if (reply.status == 408 || reply.status == 425 || reply.status == 429 || reply.status !in 400..499 || reply.code == IN_PROGRESS)
      throw Transient(reply.code, reply.message, reply.retryAfterMs)
    throw Fatal(reply.code, reply.message)
  }

  private fun send(record: UploadRecord, request: Request): Reply {
    val call = client.newCall(request)
    calls[record.id] = call
    try {
      // Cancelled between reading the upload and starting the request.
      if (store.get(record.id) == null) call.cancel()
      call.execute().use { response ->
        val body = response.body
        // Read as a stream with a limit: a proxy's error page could be any size.
        val text = body?.source()?.let { source ->
          source.request(MAX_REPLY_BYTES)
          source.buffer.readString(minOf(source.buffer.size, MAX_REPLY_BYTES), StandardCharsets.UTF_8)
        }.orEmpty()
        val json = runCatching { JsonParser.parseString(text).asJsonObject }.getOrNull()
        val seconds = response.header("Retry-After")?.toLongOrNull() ?: json?.child("details")?.number("retryAfterSeconds")
        return Reply(response.code, json, seconds?.let { it.coerceAtLeast(0) * 1000 })
      }
    } catch (failure: IOException) {
      ((request.body as? FileBody)?.failure ?: failure as? SourceException)?.let { throw Fatal(FILE_UNREADABLE, it.message.orEmpty()) }
      throw Transient(if (failure is SocketTimeoutException) ErrorCodes.SDK_TIMEOUT else ErrorCodes.SDK_TRANSPORT_ERROR, failure.toString())
    } finally {
      calls.remove(record.id, call)
    }
  }

  private fun assetsUrl(record: UploadRecord): HttpUrl.Builder =
    record.baseUrl.toHttpUrl().newBuilder().addPathSegment("uploaders").addPathSegment(record.uploaderId).addPathSegment("assets")

  private fun request(record: UploadRecord, url: HttpUrl) =
    Request.Builder().url(url).header("Accept", "application/json").header("Authorization", "Bearer ${record.token}")

  private fun startRequest(record: UploadRecord, url: HttpUrl, kind: String) =
    request(record, url).header("X-CalmLens-Upload", kind).header("Idempotency-Key", record.key).apply {
      passes[passKey(record)]?.let { (pass, expiresAt) -> if (expiresAt > System.currentTimeMillis()) header("x-calmlens-human-pass", pass) }
    }

  /** An upload form: the asset's name as the JSON `options` part, then the bytes as the `file` part. */
  private fun form(record: UploadRecord, offset: Long, length: Long, onSent: () -> Unit): RequestBody {
    val boundary = "calmlens-" + UUID.randomUUID()
    val options = JsonObject().apply { addProperty("name", record.name) }
    val head = "--$boundary\r\nContent-Disposition: form-data; name=\"options\"\r\nContent-Type: application/json\r\n\r\n$options" +
      "\r\n--$boundary\r\nContent-Disposition: form-data; name=\"file\"\r\nContent-Type: ${record.contentType}\r\n\r\n"
    val tail = "\r\n--$boundary--\r\n"
    return FileBody(record, "multipart/form-data; boundary=$boundary".toMediaType(), head.toByteArray(), offset, length, tail.toByteArray(), onSent)
  }

  /** Part of a file between [head] and [tail], read from its URI as it's sent. */
  private inner class FileBody(
    private val record: UploadRecord,
    private val type: MediaType,
    private val head: ByteArray,
    private val offset: Long,
    private val length: Long,
    private val tail: ByteArray,
    /** Called before the body's last bytes go out: from then on the request may arrive. */
    private val onSent: () -> Unit,
  ) : RequestBody() {
    @Volatile var failure: SourceException? = null

    override fun contentType() = type

    override fun contentLength() = head.size + length + tail.size

    override fun writeTo(sink: BufferedSink) {
      sink.write(head)
      if (length > 0) {
        try {
          source.open(record, offset)
        } catch (unreadable: SourceException) {
          failure = unreadable
          throw unreadable
        }.use { input ->
          val buffer = ByteArray(UploadSource.BUFFER_BYTES)
          var left = length
          var shown = 0L
          while (left > 0) {
            val read = try {
              input.read(buffer, 0, minOf(left, buffer.size.toLong()).toInt())
            } catch (unreadable: Exception) {
              throw SourceException("The file couldn't be read: ${unreadable.message}", unreadable).also { failure = it }
            }
            if (read < 0) throw SourceException("The file is shorter than when it was queued").also { failure = it }
            left -= read
            if (left == 0L) onSent()
            sink.write(buffer, 0, read)
            val now = System.nanoTime()
            if (now - shown > PROGRESS_EVERY_NS) {
              shown = now
              store.update(record.id, persist = false) { it.copy(bytesSent = offset + length - left) }
            }
          }
        }
      } else {
        onSent()
      }
      sink.write(tail)
    }
  }

  // ---------------------------------------------------------------- Tokens and checks

  private fun newToken(record: UploadRecord): String {
    val token = try {
      config(record).getToken?.getToken(record.toUpload())?.ifBlank { null }
        ?: record.tokenUrl?.let { fetchClientTokenFromUrl(null, it, record.projectId) }
    } catch (failure: CalmLensException) {
      throw Transient(failure.code, failure.message.orEmpty())
    } catch (failure: Exception) {
      throw Transient("client-token/refused", "The client token couldn't be fetched: ${failure.message}")
    }
    // When someone else is signed in now, it waits for the person it belongs to.
    if (token == null || (record.owner != null && authorId(token) != record.owner)) throw NoToken()
    return token
  }

  private fun withNewToken(record: UploadRecord): UploadRecord {
    val token = newToken(record)
    return store.update(record.id) { it.copy(token = token, owner = it.owner ?: authorId(token)) } ?: throw Transient(ErrorCodes.SDK_CANCELLED, "The upload was cancelled")
  }

  private fun expired(token: String?): Boolean = (claims(token)?.number("e") ?: Long.MAX_VALUE) <= System.currentTimeMillis()

  private fun externalId(token: String?): String? = claims(token)?.child("u")?.text("x")

  private fun projectId(record: UploadRecord): String? = record.projectId ?: decodeClientTokenProjectId(record.token)

  private fun passKey(record: UploadRecord) = record.baseUrl + " " + (projectId(record) ?: record.uploaderId)

  /** Runs the project's human check and keeps the pass it gives for the uploads that follow. */
  private fun passHumanCheck(record: UploadRecord, refusal: Reply): Nothing {
    // A photo editor's upload waits for the editor, which shows the check, to open again.
    val check = config(record).humanCheck ?: throw if (record.photoEditor) NoToken() else Fatal(refusal.code, refusal.message)
    val project = refusal.details?.text("projectId") ?: projectId(record) ?: throw Fatal(refusal.code, "projectId is required for the human check")
    val action = refusal.details?.text("action") ?: "upload"
    synchronized(passes) {
      val current = passes[passKey(record)]
      // Refused though the pass looked good: get another.
      if (current != null && current.second > System.currentTimeMillis() && record.errorCode != refusal.code) {
        throw Transient(refusal.code, refusal.message)
      }
      val token = try {
        check.run(HumanCheck.Required(refusal.details?.text("mode") ?: "invisible", action))
      } catch (failure: Exception) {
        throw Transient(refusal.code, "The human check didn't finish: ${failure.message}")
      }
      val url = record.baseUrl.toHttpUrl().newBuilder().addPathSegment("projects").addPathSegment(project).addPathSegment("human-check").build()
      val body = JsonObject().apply { addProperty("action", action) }.toString().toRequestBody("application/json".toMediaType())
      val request = request(record, url).post(body).apply { if (!token.isNullOrEmpty()) header("x-turnstile-token", token) }.build()
      val reply = send(record, request)
      if (!reply.ok) refuse(reply)
      val pass = reply.json?.text("pass") ?: throw Transient(ErrorCodes.SDK_INVALID_RESPONSE, "The API returned no human pass")
      passes[passKey(record)] = pass to (reply.json.number("expiresAt") ?: 0)
      // Counted as a try, so a pass the API keeps refusing doesn't go round for ever.
      throw Transient(refusal.code, refusal.message, 0)
    }
  }

  companion object {
    const val DEFAULT_BASE_URL = "https://api.calmlens.com/v1"

    /** The app clients' default part size. A resumed upload must keep the size it started with. */
    const val PART_BYTES = 8L * 1024 * 1024
    const val OUTCOME_UNKNOWN = "sdk/upload-outcome-unknown"
    const val FILE_UNREADABLE = "sdk/file-unreadable"
    private const val TOKEN_EXPIRED = "client-token/expired"
    private const val HUMAN_CHECK_REQUIRED = "human-check/required"
    private const val IN_PROGRESS = "idempotency/request-in-progress"
    private const val MAX_TRIES_PER_RUN = 3
    private const val MAX_WAIT_IN_RUN_MS = 30_000L
    private const val MAX_RESTARTS = 2
    private const val GIVE_UP_AFTER_MS = 3 * 86_400_000L
    private const val MAX_REPLY_BYTES = 1024 * 1024L
    private const val PROGRESS_EVERY_NS = 200_000_000L
    private val OCTET_STREAM = "application/octet-stream".toMediaType()

    private fun claims(token: String?): JsonObject? = runCatching {
      val payload = token!!.removePrefix("clct_").substringBefore('.')
      JsonParser.parseString(String(Base64.getUrlDecoder().decode(payload), StandardCharsets.UTF_8)).asJsonObject
    }.getOrNull()

    /** The end user a client token names, as your server's ID for them. */
    fun authorId(token: String?): String? = claims(token)?.child("a")?.text("u")

    fun partCount(record: UploadRecord): Int = ((record.size + PART_BYTES - 1) / PART_BYTES).toInt()

    /** Fails a connection that makes no progress for 30 seconds, and waits 2 minutes for an answer. */
    fun defaultClient(): OkHttpClient = OkHttpClient.Builder()
      .connectTimeout(15, TimeUnit.SECONDS)
      .writeTimeout(30, TimeUnit.SECONDS)
      .readTimeout(120, TimeUnit.SECONDS)
      .followRedirects(false)
      .build()
  }
}

private fun JsonObject.text(key: String): String? = get(key)?.takeIf { it.isJsonPrimitive }?.asString

private fun JsonObject.number(key: String): Long? = get(key)?.takeIf { it.isJsonPrimitive && it.asJsonPrimitive.isNumber }?.asLong

private fun JsonObject.child(key: String): JsonObject? = get(key)?.takeIf { it.isJsonObject }?.asJsonObject
