package com.calmlens.android

import android.content.Context
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.core.content.FileProvider
import com.calmlens.ErrorCodes
import com.calmlens.Transport
import com.calmlens.app.AppUpload
import com.calmlens.app.CalmLensAppClient
import com.calmlens.app.HumanCheck
import com.calmlens.app.UploadedAsset
import com.calmlens.exception.CalmLensException
import com.calmlens.internal.FileTypes
import com.calmlens.internal.UploadMimeTypes
import java.io.InputStream
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** A file the reader picked: its name, type and size, and how to read it (again, for retries). */
public class PickedFile(
  public val name: String,
  public val contentType: String,
  public val size: Long,
  public val open: () -> InputStream,
) {
  public companion object {
    /**
     * A file from a `content://` or `file://` URI, such as one your app's picker returned: its name,
     * type and size from the content resolver unless you give them.
     */
    @JvmStatic
    @JvmOverloads
    public fun fromUri(context: Context, uri: Uri, name: String? = null, contentType: String? = null): PickedFile {
      val resolver = context.contentResolver
      var shown = name ?: uri.lastPathSegment ?: "file"
      var size = -1L
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { cursor ->
        if (cursor.moveToFirst()) {
          if (name == null) cursor.getString(0)?.let { shown = it }
          if (!cursor.isNull(1)) size = cursor.getLong(1)
        }
      }
      if (size < 0) size = resolver.openAssetFileDescriptor(uri, "r")?.use { it.length } ?: 0L
      return PickedFile(shown, contentType ?: resolver.getType(uri) ?: "application/octet-stream", size) {
        resolver.openInputStream(uri) ?: throw java.io.FileNotFoundException(uri.toString())
      }
    }
  }
}

/** Where the reader adds files from. */
public enum class CalmLensFileSource(internal val id: String) {
  /** A photo, or a video when only videos are accepted, taken with the device's camera. */
  CAMERA("camera"),

  /** The system's photo picker. */
  PHOTOS("photos"),

  /**
   * The system's document picker: the device's files and the cloud drives installed on it, such as
   * Google Drive, Dropbox and OneDrive.
   */
  FILES("files"),
}

/** Asks the reader for files; the views use the system's own pickers by default. */
public fun interface CalmLensFilePicker {
  /** The files picked from [source], or none when the reader cancelled. */
  public suspend fun pick(source: CalmLensFileSource, multiple: Boolean, accept: List<String>): List<PickedFile>
}

/**
 * The uploader's outcome for one file. [unmetFaceRequirement] says why the photo doesn't meet the
 * uploader's face rule: `too-few`, `too-many` or `not-evaluated`, or null.
 */
public class UploadResult @JvmOverloads constructor(
  public val assetId: String,
  public val decision: String?,
  public val file: PickedFile,
  public val unmetFaceRequirement: String? = null,
)

/**
 * A file the uploader couldn't upload or have checked.
 */
public class UploadFailure(public val file: PickedFile, public val errorCode: String?, public val assetId: String?)

/**
 * Uploads files through an uploader and shows each one's progress and outcome: its moderation
 * decision when the uploader reveals decisions, else that it was submitted. Runs the uploader's
 * human check when it asks for one. Test tags follow the SDK's UI contract: `uploader.choose`,
 * `uploader.choose.<source>`, `uploader.file.<n>`, `uploader.file.<n>.status`, `.retry` and
 * `.remove`. [accept] lists the file types to offer: asset types, MIME types or extensions, such as
 * `image`, `video/mp4` or `.pdf`.
 */
@Composable
public fun CalmLensUploader(
  uploaderId: String,
  modifier: Modifier = Modifier,
  token: String? = null,
  getToken: CalmLensAppClient.UploadTokenProvider? = null,
  tokenUrl: String? = null,
  projectId: String? = null,
  multiple: Boolean = false,
  accept: List<String> = listOf("*/*"),
  baseUrl: String? = LocalCalmLensBaseUrl.current,
  cdnBaseUrl: String = LocalCalmLensCdnBaseUrl.current,
  messages: CalmLensMessages = CalmLensMessages.uploader,
  humanCheck: HumanCheck? = null,
  transport: Transport? = LocalCalmLensTransport.current,
  filePicker: CalmLensFilePicker? = null,
  onUploaded: (UploadResult) -> Unit = {},
  onRejected: (UploadResult) -> Unit = {},
  onFailed: (UploadFailure) -> Unit = {},
  sources: List<CalmLensFileSource> = listOf(CalmLensFileSource.FILES),
) {
  val resolvedProject = projectId ?: decodeClientTokenProjectId(token)
  val webCheck = remember(cdnBaseUrl, resolvedProject) { WebViewHumanCheck(cdnBaseUrl, resolvedProject) }
  val client = remember(uploaderId, token, getToken, tokenUrl, projectId, baseUrl, cdnBaseUrl, transport, humanCheck) {
    val builder = CalmLensAppClient.builder(uploaderId)
      .projectId(projectId)
      .baseUrl(baseUrl)
      .cdnBaseUrl(cdnBaseUrl)
      .transport(transport)
      .humanCheck(humanCheck ?: webCheck)
    if (token != null) builder.token(token)
    if (getToken != null) builder.getToken(getToken)
    if (tokenUrl != null) builder.tokenUrl(tokenUrl)
    builder.build()
  }
  val context = LocalContext.current
  val types = remember(accept) { AcceptedTypes(accept) }
  val requestedSources = remember(sources) { sources.distinct() }
  val offered = remember(context, types, requestedSources, filePicker) {
    if (filePicker == null) types.available(context, requestedSources) else requestedSources
  }
  val picker = filePicker ?: rememberSystemFilePicker()
  val state = remember(client) { UploaderState(client) }
  val scope = rememberCoroutineScope()
  val currentOnUploaded by rememberUpdatedState(onUploaded)
  val currentOnRejected by rememberUpdatedState(onRejected)
  val currentOnFailed by rememberUpdatedState(onFailed)

  fun pickFrom(source: CalmLensFileSource) {
    scope.launch {
      for (file in picker.pick(source, multiple && source != CalmLensFileSource.CAMERA, accept)) {
        state.add(
          file,
          scope,
          { currentOnUploaded(it) },
          { currentOnRejected(it) },
          { currentOnFailed(it) },
        )
      }
    }
  }

  var theme by remember(client) { mutableStateOf<com.calmlens.app.UploaderTheme?>(null) }
  LaunchedEffect(client) {
    theme = withContext(Dispatchers.IO) { runCatching { client.getTheme() }.getOrNull() }
  }
  ProjectStyle(theme) {
    val style = LocalCalmLensStyle.current
    val radius = style.cornerRadius()
    Column(modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
      if (humanCheck == null) HumanCheckHost(webCheck)
      Box(
        Modifier.fillMaxWidth()
          .background(style.surfaceColor(), RoundedCornerShape(radius))
          .border(1.dp, style.borderColor(), RoundedCornerShape(radius))
          .padding(16.dp),
        contentAlignment = Alignment.Center,
      ) {
        if (requestedSources == listOf(CalmLensFileSource.FILES)) {
          Button(
            onClick = { pickFrom(CalmLensFileSource.FILES) },
            modifier = Modifier.testTag("uploader.choose"),
            colors = style.buttonColors(),
          ) { Text(if (multiple) messages["chooseFiles"] else messages["chooseFile"]) }
        } else {
          FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
            verticalArrangement = Arrangement.spacedBy(8.dp),
          ) {
            for (source in offered) {
              OutlinedButton(
                onClick = { pickFrom(source) },
                modifier = Modifier.testTag("uploader.choose.${source.id}"),
              ) {
                Icon(sourceVector(source), contentDescription = null, modifier = Modifier.size(18.dp), tint = style.accentColor())
                Spacer(Modifier.size(6.dp))
                Text(messages[sourceLabel(source)], color = style.textColor())
              }
            }
          }
        }
      }
      for (item in state.items) {
        UploadRow(
          item,
          state,
          messages,
          scope,
          { currentOnUploaded(it) },
          { currentOnRejected(it) },
          { currentOnFailed(it) },
        )
      }
    }
  }
}

@Composable
internal fun UploadRow(
  item: UploadItem,
  state: UploaderState,
  messages: CalmLensMessages,
  scope: CoroutineScope,
  onUploaded: (UploadResult) -> Unit,
  onRejected: (UploadResult) -> Unit,
  onFailed: (UploadFailure) -> Unit = {},
) {
  val tag = "uploader.file.${item.key}"
  val style = LocalCalmLensStyle.current
  val radius = style.cornerRadius()
  val statusIndicator: Pair<ImageVector, Color>? = when {
    item.stage == Stage.FAILED -> CalmLensVectors.AlertCircle to style.dangerColor()
    item.stage == Stage.COMPLETE && item.unmetFaceRequirement != null -> CalmLensVectors.AlertCircle to style.dangerColor()
    item.stage != Stage.COMPLETE || !item.revealed || item.decision == null -> null
    item.decision == "blocked" || item.decision == "purged" -> CalmLensVectors.AlertCircle to style.dangerColor()
    item.decision == "age-restricted" || item.decision == "limited" -> CalmLensVectors.AlertTriangle to style.warningColor()
    else -> CalmLensVectors.CheckCircle to style.successColor()
  }
  val isRejected = item.stage == Stage.FAILED || (item.stage == Stage.COMPLETE && (item.unmetFaceRequirement != null || (item.revealed && item.isBlocked)))
  Column(
    Modifier.fillMaxWidth()
      .background(if (isRejected) style.dangerSurfaceColor() else (style.background ?: Color.Transparent), RoundedCornerShape(radius))
      .border(1.dp, if (isRejected) style.dangerBorderColor() else style.borderColor(), RoundedCornerShape(radius))
      .padding(10.dp)
      .testTag(tag),
  ) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      Column(Modifier.weight(1f)) {
        Text(item.file.name, Modifier.testTag("$tag.name"), color = style.textColor(), style = MaterialTheme.typography.bodyMedium)
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          if (statusIndicator != null) {
            Icon(statusIndicator.first, contentDescription = null, modifier = Modifier.size(14.dp), tint = statusIndicator.second)
          }
          Text(
            item.message(messages),
            Modifier.testTag("$tag.status"),
            color = if (isRejected) style.dangerColor() else style.mutedColor(),
            style = MaterialTheme.typography.bodySmall,
          )
        }
      }
      if (item.stage == Stage.FAILED) {
        TextButton(onClick = { state.retry(item, scope, onUploaded, onRejected, onFailed) }, Modifier.testTag("$tag.retry")) {
          Text(messages["retry"])
        }
      }
      val busy = item.stage == Stage.UPLOADING || item.stage == Stage.CHECKING
      val label = messages.format(if (busy) "cancel" else "remove", "name" to item.file.name)
      TextButton(
        onClick = { state.remove(item) },
        modifier = Modifier.testTag(if (busy) "$tag.cancel" else "$tag.remove").semantics { contentDescription = label },
      ) { Icon(CalmLensVectors.Close, contentDescription = null, modifier = Modifier.size(18.dp), tint = style.textColor()) }
    }
    if (item.stage == Stage.UPLOADING) {
      val progress = item.progress
      if (progress != null) {
        LinearProgressIndicator(progress = { progress }, modifier = Modifier.fillMaxWidth(), color = style.accentColor(), trackColor = style.borderColor())
      } else {
        LinearProgressIndicator(Modifier.fillMaxWidth(), color = style.accentColor(), trackColor = style.borderColor())
      }
    }
  }
}

internal enum class Stage { UPLOADING, CHECKING, COMPLETE, FAILED }

internal class UploadItem(val key: Int, val file: PickedFile) {
  var stage by mutableStateOf(Stage.UPLOADING)
  var progress by mutableStateOf<Float?>(null)
  var decision by mutableStateOf<String?>(null)
  var revealed by mutableStateOf(false)
  var unmetFaceRequirement by mutableStateOf<String?>(null)
  val isBlocked get() = decision == "blocked" || decision == "purged"
  var errorCode by mutableStateOf<String?>(null)

  /** The asset, once uploaded. */
  var assetId by mutableStateOf<String?>(null)

  /** The media picker looked it up and doesn't list it. */
  var unlisted by mutableStateOf(false)
  var job: Job? = null

  /** The background upload that sends it, for a photo editor with `background`. */
  @Volatile var uploadId: String? = null

  /** The person took it away, perhaps before its background upload was queued. */
  @Volatile var removed = false

  /** Its asset couldn't be checked, so trying again needs a new upload. */
  @Volatile var checkFailed = false

  fun message(messages: CalmLensMessages): String = when {
    stage == Stage.UPLOADING -> messages["uploading"]
    stage == Stage.CHECKING -> messages["checking"]
    stage == Stage.FAILED -> messages.error(errorCode)
    unlisted -> messages["pickerUploadNotListed"]
    unmetFaceRequirement != null && !isBlocked -> messages["face-detection/$unmetFaceRequirement"]
    else -> if (revealed) messages[decision ?: "pending"] else messages["submitted"]
  }
}

internal class UploaderState(private val client: CalmLensAppClient, private val background: PhotoEditorUploads? = null) {
  val items = mutableStateListOf<UploadItem>()
  private var nextKey = 0

  fun add(
    file: PickedFile,
    scope: CoroutineScope,
    onUploaded: (UploadResult) -> Unit,
    onRejected: (UploadResult) -> Unit,
    onFailed: (UploadFailure) -> Unit = {},
  ) {
    val item = UploadItem(nextKey++, file)
    items.add(item)
    item.job = scope.launch { upload(item, onUploaded, onRejected, onFailed) }
  }

  fun retry(
    item: UploadItem,
    scope: CoroutineScope,
    onUploaded: (UploadResult) -> Unit,
    onRejected: (UploadResult) -> Unit,
    onFailed: (UploadFailure) -> Unit = {},
  ) {
    item.stage = Stage.UPLOADING
    item.progress = null
    item.errorCode = null
    item.job = scope.launch { upload(item, onUploaded, onRejected, onFailed) }
  }

  fun remove(item: UploadItem) {
    item.removed = true
    item.job?.cancel()
    items.remove(item)
    background?.forget(item)
  }

  /** Shows a background upload an earlier view left, and waits for it as for one just added. */
  fun restore(record: UploadRecord, file: PickedFile, scope: CoroutineScope, onUploaded: (UploadResult) -> Unit, onRejected: (UploadResult) -> Unit) {
    if (items.any { it.uploadId == record.id }) return
    val item = UploadItem(nextKey++, file).apply { uploadId = record.id }
    items.add(item)
    if (record.status == BackgroundUploadStatus.FAILED) {
      item.errorCode = record.errorCode
      item.stage = Stage.FAILED
    } else {
      item.job = scope.launch { upload(item, onUploaded, onRejected) {} }
    }
  }

  /** Stops watching the background uploads, which carry on. */
  fun close() = items.forEach { it.job?.cancel() }

  /** The media picker lists the asset now: its row gives way to the asset's tile. */
  fun listed(assetId: String) {
    items.removeAll { it.assetId == assetId }
  }

  /** The media picker doesn't list the asset, so its row says so. */
  fun unlisted(assetId: String) {
    items.firstOrNull { it.assetId == assetId }?.unlisted = true
  }

  private suspend fun upload(
    item: UploadItem,
    onUploaded: (UploadResult) -> Unit,
    onRejected: (UploadResult) -> Unit,
    onFailed: (UploadFailure) -> Unit,
  ) {
    try {
      val file = item.file
      item.progress = null
      var asset = background?.send(item) ?: withContext(Dispatchers.IO) {
        client.create(AppUpload.ofReopenable(file.name, file.contentType, file.size) { file.open() }) { sent, total ->
          item.progress = if (total > 0) (sent.toFloat() / total.toFloat()).coerceIn(0f, 1f) else null
        }
      }
      item.stage = Stage.CHECKING
      val deadline = System.currentTimeMillis() + DECISION_TIMEOUT_MS
      var waitMs = FIRST_CHECK_DELAY_MS
      while (!settled(asset) && System.currentTimeMillis() < deadline) {
        delay(waitMs)
        val id = asset.id()
        asset = item.uploadId?.let { background?.check(it) } ?: withContext(Dispatchers.IO) { client.retrieve(id) }
        waitMs *= 2
      }
      if (asset.classificationStatus() == "failed") {
        item.checkFailed = true
        item.stage = Stage.FAILED
        onFailed(UploadFailure(file, null, asset.id()))
        return
      }
      item.revealed = asset.decisionRevealed()
      item.decision = asset.decision()
      item.unmetFaceRequirement = asset.unmetFaceRequirement()
      item.assetId = asset.id()
      item.stage = Stage.COMPLETE
      val result = UploadResult(asset.id(), asset.decision(), file, asset.unmetFaceRequirement())
      if (item.isBlocked || item.unmetFaceRequirement != null) {
        background?.forget(item)
        onRejected(result)
      } else {
        onUploaded(result)
      }
    } catch (failure: CalmLensException) {
      // Such as when the app clears its background uploads.
      if (background != null && failure.code == ErrorCodes.SDK_CANCELLED) {
        items.remove(item)
        return
      }
      item.errorCode = failure.code
      item.stage = Stage.FAILED
      onFailed(UploadFailure(item.file, failure.code, item.assetId))
    } catch (failure: java.io.IOException) {
      item.errorCode = ErrorCodes.SDK_TRANSPORT_ERROR
      item.stage = Stage.FAILED
      onFailed(UploadFailure(item.file, ErrorCodes.SDK_TRANSPORT_ERROR, item.assetId))
    }
  }

  private fun settled(asset: UploadedAsset) = asset.classificationStatus() == "completed" || asset.classificationStatus() == "failed"

  private companion object {
    const val FIRST_CHECK_DELAY_MS = 1000L
    const val DECISION_TIMEOUT_MS = 120_000L
  }
}

/**
 * What a list of file types lets the reader add: asset types (`image`), MIME types (`video/mp4`) and
 * extensions (`.pdf`), matched as the API matches them ([FileTypes]).
 */
internal class AcceptedTypes(accept: List<String>) {
  /** The file types, lowercased; none accepts everything. */
  val patterns: List<String> = accept.map { it.trim().lowercase() }.filter { it.isNotEmpty() && it != "*/*" }

  private fun accepts(top: String) = patterns.isEmpty() || patterns.any { type -> FileTypes.mimeTypes(type).any { it.startsWith("$top/") } }

  val images: Boolean get() = accepts("image")
  val videos: Boolean get() = accepts("video")

  /**
   * The document picker's MIME types, with the device's own names for them, which the picker compares
   * exactly. A type CalmLens doesn't know, such as `.zip`, opens it to everything.
   */
  val documentTypes: Array<String>
    get() {
      val types = patterns.map { FileTypes.mimeTypes(it) }
      if (types.isEmpty() || types.any { it.isEmpty() }) return arrayOf("*/*")
      val names = types.flatten()
      val covered = names.filter { it.endsWith("/*") }.map { it.dropLast(1) }
      val deviceNames = UploadMimeTypes.FILE_EXTENSIONS.filterValues { mime -> patterns.any { FileTypes.matches(it, mime) } }.keys
        .mapNotNull { MimeTypeMap.getSingleton().getMimeTypeFromExtension(it.drop(1)) }
        .filter { name -> covered.none(name::startsWith) }
      return (names + deviceNames).distinct().toTypedArray()
    }

  /** The photo picker's filter, or null when it holds nothing these types accept. */
  val visualMedia: ActivityResultContracts.PickVisualMedia.VisualMediaType?
    get() = when {
      images && videos -> ActivityResultContracts.PickVisualMedia.ImageAndVideo
      images -> ActivityResultContracts.PickVisualMedia.ImageOnly
      videos -> ActivityResultContracts.PickVisualMedia.VideoOnly
      else -> null
    }

  /** The sources among [sources] that can add one of these types on this device. */
  fun available(context: Context, sources: List<CalmLensFileSource>): List<CalmLensFileSource> = sources.filter {
    when (it) {
      CalmLensFileSource.FILES -> true
      CalmLensFileSource.PHOTOS -> visualMedia != null
      CalmLensFileSource.CAMERA -> (images || videos) && context.packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)
    }
  }
}

/**
 * The system's pickers: the document picker, the photo picker and the camera, whose photo or video
 * is written to a file this library shares through [CalmLensFileProvider].
 */
@Composable
internal fun rememberSystemFilePicker(): CalmLensFilePicker {
  val context = LocalContext.current
  var waiting by remember { mutableStateOf<CompletableDeferred<List<Uri>>?>(null) }
  var captureUriString by rememberSaveable { mutableStateOf<String?>(null) }

  val single = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
    waiting?.complete(listOfNotNull(uri))
  }
  val several = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
    waiting?.complete(uris)
  }
  val onePhoto = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
    waiting?.complete(listOfNotNull(uri))
  }
  val photos = rememberLauncherForActivityResult(ActivityResultContracts.PickMultipleVisualMedia()) { uris ->
    waiting?.complete(uris)
  }
  val photo = rememberLauncherForActivityResult(ActivityResultContracts.TakePicture()) { taken ->
    val captured = captureUriString?.let(Uri::parse)
    captureUriString = null
    waiting?.complete(if (taken) listOfNotNull(captured) else emptyList())
  }
  val video = rememberLauncherForActivityResult(ActivityResultContracts.CaptureVideo()) { taken ->
    val captured = captureUriString?.let(Uri::parse)
    captureUriString = null
    waiting?.complete(if (taken) listOfNotNull(captured) else emptyList())
  }
  return remember(context) {
    CalmLensFilePicker { source, multiple, accept ->
      val types = AcceptedTypes(accept)
      val result = CompletableDeferred<List<Uri>>()
      waiting = result
      var names: (Uri) -> String? = { null }
      when (source) {
        CalmLensFileSource.FILES -> if (multiple) several.launch(types.documentTypes) else single.launch(types.documentTypes)
        CalmLensFileSource.PHOTOS -> {
          val request = PickVisualMediaRequest(types.visualMedia ?: ActivityResultContracts.PickVisualMedia.ImageOnly)
          if (multiple) photos.launch(request) else onePhoto.launch(request)
        }
        CalmLensFileSource.CAMERA -> {
          val isPhoto = types.images
          val name = "${if (isPhoto) "Photo" else "Video"} ${System.currentTimeMillis() / 1000}.${if (isPhoto) "jpg" else "mp4"}"
          val uri = cameraFile(context, name)
          captureUriString = uri.toString()
          names = { name }
          if (isPhoto) photo.launch(uri) else video.launch(uri)
        }
      }
      result.await().map { PickedFile.fromUri(context, it, name = names(it)) }
    }
  }
}

/** A new file in the library's shared cache folder, for the camera to write to. */
private fun cameraFile(context: Context, name: String): Uri {
  val folder = java.io.File(context.cacheDir, "calmlens-camera").apply { mkdirs() }
  val file = java.io.File(folder, name)
  return FileProvider.getUriForFile(context, "${context.packageName}.calmlens.files", file)
}
