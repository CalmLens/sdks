package com.calmlens.android

import android.content.Context
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.annotation.DrawableRes
import androidx.annotation.WorkerThread
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import com.calmlens.ErrorCodes
import com.calmlens.app.HumanCheck
import com.calmlens.exception.CalmLensException
import java.util.UUID
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import okhttp3.OkHttpClient

/** Where a background upload is. */
public enum class BackgroundUploadStatus {
  /** Queued, or waiting for a network or its next try. [BackgroundUpload.errorCode] says why the last try failed. */
  WAITING,

  /** It needs a new client token and nothing could supply one. It carries on when the app next opens. */
  WAITING_FOR_TOKEN,

  /** Sending its bytes. */
  UPLOADING,

  /** CalmLens has the file: [BackgroundUpload.assetId] is set. Moderation may still be running. */
  UPLOADED,

  /** It can't be uploaded: [BackgroundUpload.errorCode] says why. */
  FAILED,

  /** The app cancelled it. Only listeners see this: a cancelled upload is forgotten. */
  CANCELLED,
}

/** An upload that carries on without the app, as it was when it was read. */
public class BackgroundUpload internal constructor(
  /** The upload's idempotency key, which names it on this device. */
  public val id: String,
  public val uploaderId: String,
  public val projectId: String?,
  public val name: String,
  public val contentType: String,
  /** The file's size in bytes. */
  public val size: Long,
  public val status: BackgroundUploadStatus,
  public val bytesSent: Long,
  /** The asset, once the file has uploaded. */
  public val assetId: String?,
  /** The API or SDK error code of the last failure, such as `upload/too-large`. */
  public val errorCode: String?,
  /** A message for logs. */
  public val errorMessage: String?,
  /** What the app stored with the upload. It stays on the device. */
  public val metadata: Map<String, String>,
  /** When it was queued, in milliseconds since the Unix epoch. */
  public val createdAt: Long,
) {
  /** Whether it has uploaded, failed or been cancelled. */
  public val isFinished: Boolean
    get() = status == BackgroundUploadStatus.UPLOADED || status == BackgroundUploadStatus.FAILED || status == BackgroundUploadStatus.CANCELLED

  override fun toString(): String = "BackgroundUpload[id=$id, status=$status, bytesSent=$bytesSent, size=$size, assetId=$assetId, errorCode=$errorCode]"
}

/**
 * A file to upload in the background.
 *
 * @param uploaderId the uploader to upload through. It must take client tokens: they are what makes a retry safe
 * @param uri a `content://` or `file://` URI. A `file://` file is read where it is, so keep it until the upload finishes
 * @param projectId the uploader's project
 * @param name the asset's name; the file's own by default
 * @param contentType the MIME type; found from the URI by default
 * @param token a client token to start with, when you already have one
 * @param tokenUrl an endpoint on your server that answers a `POST` with `{ token }`. Unlike
 *   [BackgroundUploadConfig.getToken], it works even when your app never configures the uploads
 * @param metadata your own values to find the upload by later, such as a post's ID. They stay on the device
 * @param idempotencyKey your own ID for the upload, such as the photo's, so that a repeated tap doesn't upload it twice
 * @param baseUrl the CalmLens API base URL, instead of the configuration's
 */
public class BackgroundUploadRequest @JvmOverloads constructor(
  public val uploaderId: String,
  public val uri: Uri,
  public val projectId: String? = null,
  public val name: String? = null,
  public val contentType: String? = null,
  public val token: String? = null,
  public val tokenUrl: String? = null,
  public val metadata: Map<String, String> = emptyMap(),
  public val idempotencyKey: String? = null,
  public val baseUrl: String? = null,
)

/** Supplies client tokens to background uploads. */
public fun interface BackgroundUploadTokenProvider {
  /**
   * A new client token for [upload] from your server. Called off the main thread, when an upload has no
   * token or its token expired before it started. Return null when there's none to be had now, such as
   * when nobody is signed in: the upload waits until the app next opens. A thrown error is tried again.
   * An upload whose first token named an end user (`author`) only takes tokens that name the same one,
   * and waits when another person is signed in.
   */
  @Throws(Exception::class)
  public fun getToken(upload: BackgroundUpload): String?
}

/**
 * How background uploads work in your app.
 *
 * @param getToken supplies client tokens, unless each request names a `tokenUrl`
 * @param humanCheck runs the project's human check when it has one. It needs a screen, so an upload that
 *   needs a check while the app is closed waits
 * @param notificationTitle the title of the notification Android 14 and later show while uploading. By default it's
 *   the string resource `calmlens_background_uploads_title`, which your app can define in each of its languages
 * @param notificationIcon the notification's small icon
 * @param baseUrl the CalmLens API base URL
 */
public class BackgroundUploadConfig @JvmOverloads constructor(
  public val getToken: BackgroundUploadTokenProvider? = null,
  public val humanCheck: HumanCheck? = null,
  public val notificationTitle: String? = null,
  @param:DrawableRes public val notificationIcon: Int = android.R.drawable.stat_sys_upload,
  public val baseUrl: String? = null,
)

/** Hears about background uploads. */
public fun interface BackgroundUploadListener {
  /** Called on the main thread whenever an upload is queued, progresses, finishes or is cancelled. */
  public fun onUploadChanged(upload: BackgroundUpload)
}

/**
 * Uploads that carry on when the person leaves the app, and after Android ends its process. Files are
 * read from their URI as they're sent, never held in memory. A large file goes in parts and carries on
 * from the last one, and retrying an upload doesn't create a second asset.
 *
 * On Android 14 and later an upload started while the app is on screen runs as a user-initiated data
 * transfer, with a notification. Otherwise WorkManager runs it. Neither needs a foreground service type.
 *
 * Call [configure] from your `Application.onCreate`, so that Android can finish uploads without opening
 * your app's screens. Use this from your app's main process only.
 */
public object CalmLensBackgroundUploads {
  @Volatile private var uploads: Uploads? = null

  internal fun uploads(context: Context): Uploads =
    uploads ?: synchronized(this) { uploads ?: Uploads(context.applicationContext).also { uploads = it } }

  /** Forgets everything in memory, as when the process ends. */
  internal fun reset() {
    synchronized(this) {
      uploads?.close()
      uploads = null
    }
  }

  /** Sets how uploads get their tokens and look, and carries on with any that were left unfinished. */
  @JvmStatic
  public fun configure(context: Context, config: BackgroundUploadConfig) {
    val uploads = uploads(context)
    uploads.config = config
    uploads.io.execute { uploads.resume() }
  }

  /**
   * Queues a file and returns at once, before it's sent. Call it off the main thread, while the app is
   * on screen. When the app can't keep access to a `content://` URI, this first copies the file into the
   * app's private storage; the copy is deleted when the upload finishes.
   *
   * Enqueuing an [idempotencyKey][BackgroundUploadRequest.idempotencyKey] that is waiting, uploading or uploaded
   * returns that upload. One that failed starts again.
   *
   * @throws com.calmlens.exception.CalmLensException when the file can't be read
   */
  @JvmStatic
  @WorkerThread
  public fun enqueue(context: Context, request: BackgroundUploadRequest): BackgroundUpload = uploads(context).enqueue(request)

  /** Every upload that hasn't been removed, oldest first. Finished uploads are kept for 7 days. */
  @JvmStatic
  @WorkerThread
  public fun list(context: Context): List<BackgroundUpload> = uploads(context).listed()

  /** The upload with this ID, or null. */
  @JvmStatic
  @WorkerThread
  public fun get(context: Context, id: String): BackgroundUpload? = uploads(context).store.get(id)?.takeIf { !it.photoEditor }?.toUpload()

  /** Stops an unfinished upload and forgets it. Does nothing once it has finished. */
  @JvmStatic
  @WorkerThread
  public fun cancel(context: Context, id: String) {
    uploads(context).cancel(id)
  }

  /** Tries a failed upload again. Returns false when there's no such failed upload or its file is gone. */
  @JvmStatic
  @WorkerThread
  public fun retry(context: Context, id: String): Boolean = uploads(context).retry(id)

  /** Forgets a finished upload. Its asset stays in CalmLens. */
  @JvmStatic
  @WorkerThread
  public fun remove(context: Context, id: String) {
    uploads(context).remove(id)
  }

  /**
   * Cancels every unfinished upload and forgets the rest, those of [CalmLensPhotoEditor] too. Call it when
   * someone signs out, so that the next person's app doesn't have their files.
   */
  @JvmStatic
  @WorkerThread
  public fun clear(context: Context) {
    uploads(context).clear()
  }

  /** Carries on with unfinished uploads now, such as after the person signs in. */
  @JvmStatic
  @WorkerThread
  public fun resume(context: Context) {
    uploads(context).resume()
  }

  /** Adds a listener. Close what this returns to stop listening. */
  @JvmStatic
  public fun addListener(context: Context, listener: BackgroundUploadListener): AutoCloseable {
    val listeners = uploads(context).listeners
    // Its own object, so adding the same listener twice gives two registrations.
    val added = BackgroundUploadListener { listener.onUploadChanged(it) }
    listeners.add(added)
    return AutoCloseable { listeners.remove(added) }
  }
}

/** The app's background uploads, oldest first, kept up to date while it's shown. */
@Composable
public fun rememberBackgroundUploads(): State<List<BackgroundUpload>> {
  val context = LocalContext.current.applicationContext
  val state = remember { mutableStateOf<List<BackgroundUpload>>(emptyList()) }
  DisposableEffect(context) {
    val main = Handler(Looper.getMainLooper())
    val uploads = CalmLensBackgroundUploads.uploads(context)
    val refresh = {
      uploads.io.execute {
        val all = uploads.listed()
        main.post { state.value = all }
      }
    }
    val registration = CalmLensBackgroundUploads.addListener(context) { refresh() }
    refresh()
    onDispose { registration.close() }
  }
  return state
}

/** The process's background uploads: what's stored, what's running and who's listening. */
internal class Uploads(val context: Context, client: OkHttpClient = UploadEngine.defaultClient(), retryDelayMs: Long = 1_000) {
  @Volatile var config = BackgroundUploadConfig()
  val listeners = CopyOnWriteArraySet<BackgroundUploadListener>()

  /** Hear about the photo editors' uploads, which the app gets from the editor instead. */
  val editorListeners = CopyOnWriteArraySet<BackgroundUploadListener>()
  val io: ExecutorService = Executors.newSingleThreadExecutor { Thread(it, "calmlens-uploads").apply { isDaemon = true } }
  private val main = Handler(Looper.getMainLooper())
  val store = UploadStore(UploadStore.directory(context), ::notify)
  val source = UploadSource(context, UploadStore.directory(context))

  /** The photo editors on screen, whose tokens and human check their own uploads use. */
  val editors = CopyOnWriteArrayList<PhotoEditorUploads>()

  // A photo editor's copy is kept to show it by, until the editor has handed the photo over.
  val engine = UploadEngine(store, source, { if (!it.photoEditor) release(it) }, client, retryDelayMs) { record ->
    editors.filter { it.has(record) }.lastOrNull()?.config ?: config
  }
  val runner = UploadRunner(store, engine)
  val scheduler = UploadScheduler(context)

  private fun notify(record: UploadRecord) {
    val hearing = if (record.photoEditor) editorListeners else listeners
    if (hearing.isEmpty()) return
    val upload = record.toUpload()
    main.post { hearing.forEach { it.onUploadChanged(upload) } }
  }

  /** The uploads the app queued itself. */
  fun listed(): List<BackgroundUpload> = store.all().filter { !it.photoEditor }.map { it.toUpload() }

  @Synchronized fun clear() = store.all().forEach { forget(it.id) }

  /** One at a time, so that two calls with the same key make one upload. */
  @Synchronized fun enqueue(request: BackgroundUploadRequest, photo: PickedFile? = null): BackgroundUpload {
    if (request.uploaderId.isBlank()) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "uploaderId is required")
    val id = request.idempotencyKey ?: UUID.randomUUID().toString()
    if (!ID.matches(id)) throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "An idempotency key is 1 to 240 printable ASCII characters")
    val earlier = store.get(id)
    if (earlier != null && earlier.status != BackgroundUploadStatus.FAILED) return earlier.toUpload()
    // Its copy of the file has the same name as the new one's.
    if (earlier != null) release(earlier)
    // A photo editor's file is always copied, so the picture is there when the editor opens again.
    val file = if (photo == null) source.prepare(id, request) else source.copy(id, photo)
    val now = System.currentTimeMillis()
    var record = UploadRecord(
      id = id,
      uploaderId = request.uploaderId,
      projectId = request.projectId?.ifBlank { null },
      baseUrl = (request.baseUrl ?: config.baseUrl ?: UploadEngine.DEFAULT_BASE_URL).trimEnd('/'),
      uri = file.uri,
      copied = file.copied,
      // The last upload of a file gives up the permission an earlier one took to read it.
      granted = file.granted || store.all().any { it.granted && it.uri == file.uri },
      name = file.name,
      contentType = file.contentType,
      size = file.size,
      metadata = request.metadata.toMap(),
      tokenUrl = request.tokenUrl?.ifBlank { null },
      token = request.token?.ifBlank { null },
      owner = UploadEngine.authorId(request.token),
      photoEditor = photo != null,
      key = id,
      createdAt = now,
      queuedAt = now,
    )
    if (earlier != null && (earlier.startSent || earlier.finalSent)) {
      // The file may be stored under that token and key: only they can say.
      record = record.copy(
        token = earlier.token, owner = earlier.owner, key = earlier.key, startSent = earlier.startSent, finalSent = earlier.finalSent,
        startedAssetId = earlier.startedAssetId, partsReceived = earlier.partsReceived,
        // A changed file fails as it does on any retry, rather than mixing with the parts already sent.
        size = if (earlier.startedAssetId != null) earlier.size else record.size,
      )
    }
    store.put(record)
    start(id, replace = true)
    return record.toUpload()
  }

  /** Has the run in progress take [id], or schedules one. */
  private fun start(id: String?, replace: Boolean) {
    if (!runner.wake(id)) scheduler.schedule(store.unfinishedBytes(), replace)
  }

  /** Lets go of a finished or cancelled upload's file, unless another upload reads the same one. */
  private fun release(record: UploadRecord) {
    if (store.all().none { it.id != record.id && it.granted && it.uri == record.uri && it.status != BackgroundUploadStatus.UPLOADED })
      source.release(record)
  }

  fun resume() {
    val oldest = System.currentTimeMillis() - UploadStore.KEEP_FINISHED_MS
    for (record in store.all()) if ((record.finishedAt ?: Long.MAX_VALUE) < oldest) remove(record.id)
    for (record in store.all())
      if (record.status == BackgroundUploadStatus.WAITING_FOR_TOKEN) store.update(record.id) { it.copy(status = BackgroundUploadStatus.WAITING) }
    if (store.all().any { !it.finished }) start(null, replace = false)
  }

  fun cancel(id: String) {
    val record = store.get(id) ?: return
    if (record.finished || !store.delete(id)) return
    engine.abort(id)
    release(record)
    notify(record.copy(status = BackgroundUploadStatus.CANCELLED))
    if (store.all().all { it.finished } && !runner.running) scheduler.cancel()
  }

  fun retry(id: String): Boolean {
    val record = store.get(id) ?: return false
    if (record.status != BackgroundUploadStatus.FAILED || !source.exists(record)) return false
    // What was sent, and with which key, is kept: an upload that may have arrived must not become two.
    store.update(id) {
      it.copy(status = BackgroundUploadStatus.WAITING, errorCode = null, errorMessage = null, finishedAt = null, queuedAt = System.currentTimeMillis(), restarts = 0)
    }
    start(id, replace = true)
    return true
  }

  fun remove(id: String) {
    val record = store.get(id) ?: return
    if (record.finished && store.delete(id)) release(record)
  }

  /** Cancels an upload, or removes it when it has finished. */
  fun forget(id: String) {
    cancel(id)
    remove(id)
  }

  fun close() {
    runner.stop()
    io.shutdownNow()
  }

  private companion object {
    val ID = Regex("[\\x21-\\x7e]([\\x20-\\x7e]{0,238}[\\x21-\\x7e])?")
  }
}
