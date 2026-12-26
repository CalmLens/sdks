package com.calmlens.android

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.AtomicFile
import android.webkit.MimeTypeMap
import com.calmlens.ErrorCodes
import com.calmlens.exception.CalmLensException
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import java.io.InputStream
import java.nio.charset.StandardCharsets
import java.util.UUID

/** Everything needed to carry on with an upload in a new process. */
internal data class UploadRecord(
  val id: String,
  val uploaderId: String,
  val projectId: String?,
  val baseUrl: String,
  val uri: String,
  /** Whether [uri] is this library's own copy of the file. */
  val copied: Boolean,
  /** Whether this library took a lasting permission to read [uri]. */
  val granted: Boolean,
  val name: String,
  val contentType: String,
  val size: Long,
  val metadata: Map<String, String>,
  val tokenUrl: String?,
  /** The client token the upload started with. The API tells keys apart by token, so a retry sends the same one. */
  val token: String?,
  /** The end user the upload's first token named: no one else's token may send it. */
  val owner: String? = null,
  /** Whether a photo editor queued it, and shows it when it opens again. */
  val photoEditor: Boolean = false,
  /** The upload's idempotency key. */
  val key: String,
  val createdAt: Long,
  /** When it was queued or last retried by the app. */
  val queuedAt: Long,
  /** The asset an upload in parts started. */
  val startedAssetId: String? = null,
  val partsReceived: Int = 0,
  /** A request that creates the asset was sent whole and its outcome isn't known. */
  val startSent: Boolean = false,
  /** The final part was sent whole and its outcome isn't known. */
  val finalSent: Boolean = false,
  val restarts: Int = 0,
  val status: BackgroundUploadStatus = BackgroundUploadStatus.WAITING,
  val bytesSent: Long = 0,
  val assetId: String? = null,
  val errorCode: String? = null,
  val errorMessage: String? = null,
  val finishedAt: Long? = null,
) {
  val finished get() = status == BackgroundUploadStatus.UPLOADED || status == BackgroundUploadStatus.FAILED

  fun toUpload() = BackgroundUpload(
    id, uploaderId, projectId, name, contentType, size, status, bytesSent, assetId, errorCode, errorMessage, metadata, createdAt,
  )

  // Written field by field: an app's R8 build may rename this class's own.
  fun toJson(): JsonObject = JsonObject().apply {
    addProperty("id", id)
    addProperty("uploaderId", uploaderId)
    addProperty("projectId", projectId)
    addProperty("baseUrl", baseUrl)
    addProperty("uri", uri)
    addProperty("copied", copied)
    addProperty("granted", granted)
    addProperty("name", name)
    addProperty("contentType", contentType)
    addProperty("size", size)
    add("metadata", JsonObject().also { json -> metadata.forEach { (key, value) -> json.addProperty(key, value) } })
    addProperty("tokenUrl", tokenUrl)
    addProperty("token", token)
    addProperty("owner", owner)
    addProperty("photoEditor", photoEditor)
    addProperty("key", key)
    addProperty("createdAt", createdAt)
    addProperty("queuedAt", queuedAt)
    addProperty("startedAssetId", startedAssetId)
    addProperty("partsReceived", partsReceived)
    addProperty("startSent", startSent)
    addProperty("finalSent", finalSent)
    addProperty("restarts", restarts)
    addProperty("status", statusNames.getValue(status))
    addProperty("bytesSent", bytesSent)
    addProperty("assetId", assetId)
    addProperty("errorCode", errorCode)
    addProperty("errorMessage", errorMessage)
    addProperty("finishedAt", finishedAt)
  }

  companion object {
    private val statusNames = mapOf(
      BackgroundUploadStatus.WAITING to "waiting",
      BackgroundUploadStatus.WAITING_FOR_TOKEN to "waiting-for-token",
      BackgroundUploadStatus.UPLOADING to "uploading",
      BackgroundUploadStatus.UPLOADED to "uploaded",
      BackgroundUploadStatus.FAILED to "failed",
      BackgroundUploadStatus.CANCELLED to "cancelled",
    )

    fun fromJson(json: JsonObject): UploadRecord {
      fun text(key: String) = json.get(key)?.takeIf { it.isJsonPrimitive }?.asString
      fun number(key: String) = json.get(key)?.takeIf { it.isJsonPrimitive }?.asLong
      fun flag(key: String) = json.get(key)?.takeIf { it.isJsonPrimitive }?.asBoolean ?: false
      fun required(key: String) = text(key) ?: throw IOException("The stored upload has no $key")
      val status = statusNames.entries.firstOrNull { it.value == text("status") }?.key ?: BackgroundUploadStatus.WAITING
      return UploadRecord(
        id = required("id"),
        uploaderId = required("uploaderId"),
        projectId = text("projectId"),
        baseUrl = required("baseUrl"),
        uri = required("uri"),
        copied = flag("copied"),
        granted = flag("granted"),
        name = required("name"),
        contentType = required("contentType"),
        size = number("size") ?: throw IOException("The stored upload has no size"),
        metadata = json.getAsJsonObject("metadata")?.entrySet()?.associate { it.key to it.value.asString }.orEmpty(),
        tokenUrl = text("tokenUrl"),
        token = text("token"),
        owner = text("owner"),
        photoEditor = flag("photoEditor"),
        key = required("key"),
        createdAt = number("createdAt") ?: 0,
        queuedAt = number("queuedAt") ?: 0,
        startedAssetId = text("startedAssetId"),
        partsReceived = number("partsReceived")?.toInt() ?: 0,
        startSent = flag("startSent"),
        finalSent = flag("finalSent"),
        restarts = number("restarts")?.toInt() ?: 0,
        // The process that was sending it has ended.
        status = if (status == BackgroundUploadStatus.UPLOADING) BackgroundUploadStatus.WAITING else status,
        bytesSent = number("bytesSent") ?: 0,
        assetId = text("assetId"),
        errorCode = text("errorCode"),
        errorMessage = text("errorMessage"),
        finishedAt = number("finishedAt"),
      )
    }
  }
}

/** The uploads, in memory and as one file each in the app's private storage, left out of backups. */
internal class UploadStore(private val directory: File, private val onChange: (UploadRecord) -> Unit = {}) {
  private val records: LinkedHashMap<String, UploadRecord> by lazy(LazyThreadSafetyMode.NONE) { load() }

  private fun load(): LinkedHashMap<String, UploadRecord> {
    val names = directory.list().orEmpty().filter { it.endsWith(".json") || it.endsWith(".json.new") || it.endsWith(".json.bak") }
    val loaded = names.map { it.substringBefore(".json") }.distinct().mapNotNull { name ->
      val stored = AtomicFile(File(directory, "$name.json"))
      val record = runCatching {
        UploadRecord.fromJson(JsonParser.parseString(String(stored.readFully(), StandardCharsets.UTF_8)).asJsonObject)
      }.getOrNull()
      if (record == null) stored.delete()
      record
    }
    return loaded.sortedBy { it.createdAt }.associateByTo(LinkedHashMap()) { it.id }
  }

  private fun file(id: String) = AtomicFile(File(directory, fileName(id) + ".json"))

  private fun save(record: UploadRecord) {
    directory.mkdirs()
    val stored = file(record.id)
    val out = stored.startWrite()
    try {
      out.write(record.toJson().toString().toByteArray(StandardCharsets.UTF_8))
      stored.finishWrite(out)
    } catch (failure: IOException) {
      stored.failWrite(out)
      throw failure
    }
  }

  @Synchronized fun all(): List<UploadRecord> = records.values.toList()

  @Synchronized fun get(id: String): UploadRecord? = records[id]

  fun unfinishedBytes(): Long = all().filter { !it.finished }.sumOf { (it.size - it.bytesSent).coerceAtLeast(0) }

  fun put(record: UploadRecord) {
    synchronized(this) {
      save(record)
      records[record.id] = record
    }
    onChange(record)
  }

  /**
   * Changes an upload, on disk too unless it's only progress. Returns null when it's no longer there,
   * as after the app cancelled it.
   */
  fun update(id: String, persist: Boolean = true, change: (UploadRecord) -> UploadRecord): UploadRecord? {
    val updated = synchronized(this) {
      val current = records[id] ?: return null
      val next = change(current)
      if (next == current) return current
      if (persist) save(next)
      records[id] = next
      next
    }
    onChange(updated)
    return updated
  }

  @Synchronized fun delete(id: String): Boolean {
    if (records.remove(id) == null) return false
    file(id).delete()
    return true
  }

  companion object {
    const val KEEP_FINISHED_MS = 7 * 86_400_000L

    /** A name for an upload's files: an app's own ID may not be fit for one. */
    fun fileName(id: String): String = UUID.nameUUIDFromBytes(id.toByteArray(StandardCharsets.UTF_8)).toString()

    fun directory(context: Context) = File(context.noBackupFilesDir, "calmlens-uploads")
  }
}

/** The file couldn't be read: sending it again won't help. */
internal class SourceException(message: String, cause: Throwable? = null) : IOException(message, cause)

/** Reads uploads' files, and keeps them readable in later processes. */
internal class UploadSource(private val context: Context, directory: File) {
  class Prepared(
    val uri: String,
    val copied: Boolean,
    val granted: Boolean,
    val name: String,
    val contentType: String,
    val size: Long,
  )

  private val copies = File(directory, "files")
  private val resolver: ContentResolver get() = context.contentResolver

  /** Finds out about the file, and makes sure a later process can read it. */
  fun prepare(id: String, request: BackgroundUploadRequest): Prepared {
    val uri = request.uri
    if (uri.scheme != ContentResolver.SCHEME_CONTENT && uri.scheme != ContentResolver.SCHEME_FILE)
      throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "A background upload needs a content:// or file:// URI")
    return reading {
      val type = request.contentType ?: resolver.getType(uri) ?: typeFromName(request.name ?: uri.lastPathSegment)
      if (uri.scheme == ContentResolver.SCHEME_FILE) {
        val file = File(uri.path.orEmpty())
        if (!file.isFile || !file.canRead()) throw FileNotFoundException(uri.toString())
        return@reading Prepared(uri.toString(), copied = false, granted = false, request.name ?: file.name, type, file.length())
      }
      val picked = PickedFile.fromUri(context, uri, request.name, type)
      val held = resolver.persistedUriPermissions.any { it.uri == uri && it.isReadPermission }
      if (picked.size > 0) {
        if (held) return@reading Prepared(uri.toString(), copied = false, granted = false, picked.name, type, picked.size)
        try {
          resolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
          return@reading Prepared(uri.toString(), copied = false, granted = true, picked.name, type, picked.size)
        } catch (_: SecurityException) {
          // The picker's permission ends with the process, so the file is copied.
        }
      }
      copied(id, picked)
    }
  }

  /** Copies a picked file, whatever it's read from. */
  fun copy(id: String, picked: PickedFile): Prepared = reading { copied(id, picked) }

  private fun copied(id: String, picked: PickedFile): Prepared {
    copies.mkdirs()
    val copy = File(copies, UploadStore.fileName(id))
    try {
      val size = picked.open().use { input -> copy.outputStream().use { input.copyTo(it, BUFFER_BYTES) } }
      return Prepared(Uri.fromFile(copy).toString(), copied = true, granted = false, picked.name, picked.contentType, size)
    } catch (failure: Exception) {
      copy.delete()
      throw failure
    }
  }

  private fun reading(read: () -> Prepared): Prepared = try {
    read()
  } catch (failure: IOException) {
    throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "The file couldn't be read: ${failure.message}", failure)
  } catch (failure: SecurityException) {
    throw CalmLensException.of(ErrorCodes.SDK_INVALID_ARGUMENT, "The app can't read this file", failure)
  }

  private fun typeFromName(name: String?): String =
    MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.orEmpty().substringAfterLast('.', "").lowercase()) ?: "application/octet-stream"

  /** A stream over the file from [offset]. */
  fun open(record: UploadRecord, offset: Long): InputStream {
    try {
      val uri = Uri.parse(record.uri)
      val length = if (uri.scheme == ContentResolver.SCHEME_FILE) File(uri.path.orEmpty()).length() else record.size
      if (length != record.size) throw SourceException("The file changed after it was queued")
      val input = resolver.openInputStream(uri) ?: throw FileNotFoundException(record.uri)
      try {
        var left = offset
        while (left > 0) {
          val skipped = input.skip(left)
          if (skipped > 0) left -= skipped
          else if (input.read() < 0) throw SourceException("The file is shorter than when it was queued")
          else left--
        }
        return input
      } catch (failure: Throwable) {
        input.close()
        throw failure
      }
    } catch (failure: SourceException) {
      throw failure
    } catch (failure: Exception) {
      throw SourceException("The file couldn't be read: ${failure.message}", failure)
    }
  }

  fun exists(record: UploadRecord): Boolean = runCatching { open(record, 0).close() }.isSuccess

  /** Lets go of the file: deletes this library's copy, or gives up its permission to read it. */
  fun release(record: UploadRecord) {
    val uri = Uri.parse(record.uri)
    if (record.copied) File(uri.path.orEmpty()).delete()
    if (record.granted) runCatching { resolver.releasePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION) }
  }

  companion object {
    const val BUFFER_BYTES = 64 * 1024
  }
}
