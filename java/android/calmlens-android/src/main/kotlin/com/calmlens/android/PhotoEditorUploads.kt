package com.calmlens.android

import android.net.Uri
import com.calmlens.ErrorCodes
import com.calmlens.Transport
import com.calmlens.UrlConnectionTransport
import com.calmlens.app.CalmLensAppClient
import com.calmlens.app.HumanCheck
import com.calmlens.app.UploadedAsset
import com.calmlens.exception.CalmLensException
import java.io.File
import java.util.UUID
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext

/**
 * Sends a photo editor's photos as background uploads, which carry on without it. Each belongs to the
 * end user its client token names (`author`), so an editor only finds the photos of the person whose
 * tokens it gets.
 */
internal class PhotoEditorUploads(
  private val uploads: Uploads,
  private val uploaderId: String,
  private val token: String?,
  private val getToken: CalmLensAppClient.UploadTokenProvider?,
  private val tokenUrl: String?,
  private val projectId: String?,
  baseUrl: String?,
  humanCheck: HumanCheck,
  private val transport: Transport?,
) {
  private val baseUrl = (baseUrl?.ifBlank { null } ?: UploadEngine.DEFAULT_BASE_URL).trimEnd('/')

  /** What this editor supplies for its uploads while it's open. A token that expired isn't a new one. */
  val config = BackgroundUploadConfig(
    getToken = { upload -> newToken()?.takeIf { it != uploads.store.get(upload.id)?.token } },
    humanCheck = humanCheck,
    baseUrl = this.baseUrl,
  )

  fun has(record: UploadRecord) = record.photoEditor && record.uploaderId == uploaderId && record.baseUrl == baseUrl

  fun open() {
    uploads.editors += this
    uploads.io.execute { uploads.resume() }
  }

  fun close() {
    uploads.editors -= this
  }

  /** A client token, found as [CalmLensAppClient] finds it; null for an uploader that takes none. */
  private fun newToken(): String? {
    val fresh = try {
      when {
        getToken != null -> getToken.get().orEmpty()
        !tokenUrl.isNullOrBlank() -> fetchClientTokenFromUrl(transport, tokenUrl, projectId ?: decodeClientTokenProjectId(token))
        else -> token ?: return null
      }
    } catch (failure: CalmLensException) {
      throw failure
    } catch (failure: Exception) {
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_CONFIG, "The upload token couldn't be fetched", failure)
    }
    if (fresh.isBlank()) throw CalmLensException.of(ErrorCodes.SDK_INVALID_CONFIG, "The upload token provider returned no token")
    return fresh
  }

  /**
   * The uploads earlier editors left, of the person this one gets tokens for. Tries until a token can be
   * fetched, which says who that is.
   */
  suspend fun stored(): List<UploadRecord> = withContext(Dispatchers.IO) {
    var waitMs = 2_000L
    while (uploads.store.all().any { has(it) && it.owner != null }) {
      val token = runCatching { newToken() }
      if (token.isSuccess) {
        val person = UploadEngine.authorId(token.getOrNull()) ?: break
        return@withContext uploads.store.all().filter { has(it) && it.owner == person }
      }
      delay(waitMs)
      waitMs = minOf(waitMs * 2, 30_000)
    }
    emptyList()
  }

  fun file(record: UploadRecord) = PickedFile(record.name, record.contentType, record.size) { File(Uri.parse(record.uri).path.orEmpty()).inputStream() }

  /**
   * Sends the item's photo, or carries on with the upload it has, and returns its asset. Null when the
   * uploader takes no client token: without one a retry could make a second asset.
   */
  suspend fun send(item: UploadItem): UploadedAsset? {
    val id = withContext(Dispatchers.IO) {
      val current = item.uploadId?.let { uploads.store.get(it) }
      when {
        current == null -> queue(item)
        current.status == BackgroundUploadStatus.FAILED && uploads.retry(current.id) -> current.id
        current.status == BackgroundUploadStatus.FAILED || item.checkFailed -> queue(item, current).also { uploads.forget(current.id) }
        else -> current.id
      }
    } ?: return null
    item.checkFailed = false
    val done = CompletableDeferred<Unit>()
    val listener = BackgroundUploadListener { upload ->
      if (upload.id != id) return@BackgroundUploadListener
      if (upload.isFinished) done.complete(Unit)
      else if (upload.size > 0) item.progress = (upload.bytesSent.toFloat() / upload.size).coerceIn(0f, 1f)
    }
    uploads.editorListeners += listener
    try {
      if (uploads.store.get(id)?.finished == false) done.await()
    } finally {
      uploads.editorListeners -= listener
    }
    val ended = uploads.store.get(id)
    if (ended?.status == BackgroundUploadStatus.FAILED)
      throw CalmLensException.of(ended.errorCode ?: ErrorCodes.SDK_TRANSPORT_ERROR, ended.errorMessage ?: "The upload failed")
    return check(id)
  }

  /** Copies the photo, from the copy [earlier] has if any, and queues it. Goes on if the editor closes meanwhile. */
  private suspend fun queue(item: UploadItem, earlier: UploadRecord? = null): String? = withContext(NonCancellable) {
    // Fetched now: it says whose photo this is, and the app may be closed when the upload starts.
    val token = newToken() ?: return@withContext null
    val id = UUID.randomUUID().toString()
    item.uploadId = id
    try {
      uploads.enqueue(
        BackgroundUploadRequest(uploaderId, Uri.EMPTY, projectId = projectId, token = token, tokenUrl = tokenUrl, idempotencyKey = id, baseUrl = baseUrl),
        earlier?.takeIf(uploads.source::exists)?.let(::file) ?: item.file,
      )
    } catch (failure: Exception) {
      item.uploadId = earlier?.id
      throw failure
    }
    if (item.removed) uploads.forget(id)
    id
  }

  /** The asset as it is now, read with the token its upload started with. */
  suspend fun check(id: String): UploadedAsset = withContext(Dispatchers.IO) {
    val record = uploads.store.get(id)
    val assetId = record?.assetId ?: throw CalmLensException.of(ErrorCodes.SDK_CANCELLED, "The upload was cancelled")
    val sender = transport ?: UrlConnectionTransport()
    val client = CalmLensAppClient.builder(uploaderId).baseUrl(baseUrl).transport { request ->
      sender.send(
        Transport.Request(request.method(), request.uri(), request.headers() + ("Authorization" to "Bearer ${record.token}"), request.body(), request.timeout()),
      )
    }.build()
    try {
      client.retrieve(assetId)
    } catch (failure: CalmLensException) {
      if (failure.code != "client-token/expired") throw failure
      // A day after it started, the app can't read the decision any more: the server has it.
      UploadedAsset(assetId, record.name, uploaderId, record.createdAt, "completed", null, "completed", null, null, false)
    }
  }

  /** Cancels the item's upload, or forgets one that finished. */
  fun forget(item: UploadItem) {
    val id = item.uploadId ?: return
    uploads.io.execute { uploads.forget(id) }
  }
}
