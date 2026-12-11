package com.calmlens.android

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.calmlens.ErrorCodes
import com.calmlens.Transport
import com.calmlens.app.AppUpload
import com.calmlens.app.CalmLensAppClient
import com.calmlens.app.HumanCheck
import com.calmlens.app.UploadedAsset
import com.calmlens.exception.CalmLensException
import java.io.InputStream
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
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

/** Asks the reader for files; the uploader uses the system's document picker by default. */
public fun interface CalmLensFilePicker {
  /** The files picked, or none when the reader cancelled. */
  public suspend fun pick(multiple: Boolean, accept: List<String>): List<PickedFile>
}

/** The uploader's outcome for one file. */
public class UploadResult(public val assetId: String, public val decision: String?, public val file: PickedFile)

/**
 * Uploads files through an uploader and shows each one's progress and outcome: its moderation
 * decision when the uploader reveals decisions, else that it was submitted. Runs the uploader's
 * human check when it asks for one. Test tags follow the SDK's UI contract: `uploader.choose`,
 * `uploader.file.<n>`, `uploader.file.<n>.status`, `.retry` and `.remove`.
 *
 * @param uploaderId the uploader
 * @param uploadToken a token your server signed for the reader (`uploadTokens.sign`), when the
 *   uploader needs one
 * @param uploadTokens fetches a new token from your server for each upload, instead of [uploadToken]
 * @param multiple whether the reader can pick several files
 * @param accept the MIME types to offer, such as `image/ *`
 * @param onUploaded called with each upload that wasn't rejected
 * @param onRejected called with each upload that was blocked or purged
 */
@Composable
public fun CalmLensUploader(
  uploaderId: String,
  modifier: Modifier = Modifier,
  uploadToken: String? = null,
  uploadTokens: CalmLensAppClient.UploadTokenProvider? = null,
  multiple: Boolean = false,
  accept: List<String> = listOf("*/*"),
  baseUrl: String? = null,
  cdnBaseUrl: String = WebViewHumanCheck.DEFAULT_CDN_BASE_URL,
  messages: CalmLensMessages = CalmLensMessages.uploader,
  humanCheck: HumanCheck? = null,
  transport: Transport? = null,
  filePicker: CalmLensFilePicker? = null,
  onUploaded: (UploadResult) -> Unit = {},
  onRejected: (UploadResult) -> Unit = {},
) {
  val webCheck = remember(cdnBaseUrl) { WebViewHumanCheck(cdnBaseUrl) }
  val client = remember(uploaderId, uploadToken, uploadTokens, baseUrl, transport, humanCheck) {
    val builder = CalmLensAppClient.builder(uploaderId).baseUrl(baseUrl).cdnBaseUrl(cdnBaseUrl).transport(transport)
      .humanCheck(humanCheck ?: webCheck)
    if (uploadTokens != null) builder.uploadTokens(uploadTokens) else builder.uploadToken(uploadToken)
    builder.build()
  }
  val picker = filePicker ?: rememberSystemFilePicker()
  val state = remember(client) { UploaderState(client) }
  val scope = rememberCoroutineScope()

  val style = LocalCalmLensStyle.current
  Column(modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
    if (humanCheck == null) HumanCheckHost(webCheck)
    Box(
      Modifier.fillMaxWidth()
        .background(style.surfaceColor(), RoundedCornerShape(style.radius))
        .border(1.dp, style.borderColor(), RoundedCornerShape(style.radius))
        .padding(16.dp),
      contentAlignment = Alignment.Center,
    ) {
      Button(
        onClick = {
          scope.launch {
            for (file in picker.pick(multiple, accept)) state.add(file, scope, onUploaded, onRejected)
          }
        },
        modifier = Modifier.testTag("uploader.choose"),
        colors = style.buttonColors(),
      ) { Text(if (multiple) messages["chooseFiles"] else messages["chooseFile"]) }
    }
    for (item in state.items) UploadRow(item, state, messages, scope, onUploaded, onRejected)
  }
}

@Composable
private fun UploadRow(
  item: UploadItem,
  state: UploaderState,
  messages: CalmLensMessages,
  scope: CoroutineScope,
  onUploaded: (UploadResult) -> Unit,
  onRejected: (UploadResult) -> Unit,
) {
  val tag = "uploader.file.${item.key}"
  val style = LocalCalmLensStyle.current
  val dot = when {
    item.stage == Stage.FAILED -> style.dangerColor()
    item.stage != Stage.COMPLETE || !item.revealed || item.decision == null -> null
    item.decision == "blocked" || item.decision == "purged" -> style.dangerColor()
    item.decision == "age-restricted" || item.decision == "limited" -> style.warningColor()
    else -> style.successColor()
  }
  Column(
    Modifier.fillMaxWidth()
      .background(style.background ?: Color.Transparent, RoundedCornerShape(style.radius))
      .border(1.dp, style.borderColor(), RoundedCornerShape(style.radius))
      .padding(10.dp)
      .testTag(tag),
  ) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      if (dot != null) Box(Modifier.size(8.dp).background(dot, CircleShape))
      Column(Modifier.weight(1f)) {
        Text(item.file.name, Modifier.testTag("$tag.name"), color = style.textColor(), style = MaterialTheme.typography.bodyMedium)
        Text(item.message(messages), Modifier.testTag("$tag.status"), color = style.mutedColor(), style = MaterialTheme.typography.bodySmall)
      }
      if (item.stage == Stage.FAILED) {
        TextButton(onClick = { state.retry(item, scope, onUploaded, onRejected) }, Modifier.testTag("$tag.retry")) {
          Text(messages["retry"])
        }
      }
      val busy = item.stage == Stage.UPLOADING || item.stage == Stage.CHECKING
      val label = messages.format(if (busy) "cancel" else "remove", "name" to item.file.name)
      TextButton(
        onClick = { state.remove(item) },
        modifier = Modifier.testTag(if (busy) "$tag.cancel" else "$tag.remove").semantics { contentDescription = label },
      ) { Text("✕") }
    }
    if (item.stage == Stage.UPLOADING) {
      LinearProgressIndicator(Modifier.fillMaxWidth(), color = style.accentColor(), trackColor = style.borderColor())
    }
  }
}

internal enum class Stage { UPLOADING, CHECKING, COMPLETE, FAILED }

internal class UploadItem(val key: Int, val file: PickedFile) {
  var stage by mutableStateOf(Stage.UPLOADING)
  var decision by mutableStateOf<String?>(null)
  var revealed by mutableStateOf(false)
  var errorCode by mutableStateOf<String?>(null)
  var job: Job? = null

  fun message(messages: CalmLensMessages): String = when (stage) {
    Stage.UPLOADING -> messages["uploading"]
    Stage.CHECKING -> messages["checking"]
    Stage.FAILED -> messages.error(errorCode)
    Stage.COMPLETE -> if (revealed) messages[decision ?: "pending"] else messages["submitted"]
  }
}

internal class UploaderState(private val client: CalmLensAppClient) {
  val items = mutableStateListOf<UploadItem>()
  private var nextKey = 0

  fun add(file: PickedFile, scope: CoroutineScope, onUploaded: (UploadResult) -> Unit, onRejected: (UploadResult) -> Unit) {
    val item = UploadItem(nextKey++, file)
    items.add(item)
    item.job = scope.launch { upload(item, onUploaded, onRejected) }
  }

  fun retry(item: UploadItem, scope: CoroutineScope, onUploaded: (UploadResult) -> Unit, onRejected: (UploadResult) -> Unit) {
    item.stage = Stage.UPLOADING
    item.errorCode = null
    item.job = scope.launch { upload(item, onUploaded, onRejected) }
  }

  fun remove(item: UploadItem) {
    item.job?.cancel()
    items.remove(item)
  }

  private suspend fun upload(item: UploadItem, onUploaded: (UploadResult) -> Unit, onRejected: (UploadResult) -> Unit) {
    try {
      val file = item.file
      var asset = withContext(Dispatchers.IO) {
        client.create(AppUpload.ofReopenable(file.name, file.contentType, file.size) { file.open() })
      }
      item.stage = Stage.CHECKING
      val deadline = System.currentTimeMillis() + DECISION_TIMEOUT_MS
      var delay = FIRST_CHECK_DELAY_MS
      while (!settled(asset) && System.currentTimeMillis() < deadline) {
        val id = asset.id()
        asset = withContext(Dispatchers.IO) {
          Thread.sleep(delay)
          client.retrieve(id)
        }
        delay *= 2
      }
      if (asset.classificationStatus() == "failed") {
        item.stage = Stage.FAILED
        return
      }
      item.revealed = asset.decisionRevealed()
      item.decision = asset.decision()
      item.stage = Stage.COMPLETE
      val result = UploadResult(asset.id(), asset.decision(), file)
      if (asset.decision() == "blocked" || asset.decision() == "purged") onRejected(result) else onUploaded(result)
    } catch (failure: CalmLensException) {
      item.errorCode = failure.code
      item.stage = Stage.FAILED
    } catch (failure: java.io.IOException) {
      item.errorCode = ErrorCodes.SDK_TRANSPORT_ERROR
      item.stage = Stage.FAILED
    }
  }

  private fun settled(asset: UploadedAsset) = asset.classificationStatus() == "completed" || asset.classificationStatus() == "failed"

  private companion object {
    const val FIRST_CHECK_DELAY_MS = 1000L
    const val DECISION_TIMEOUT_MS = 120_000L
  }
}

/** The system's document picker. */
@Composable
private fun rememberSystemFilePicker(): CalmLensFilePicker {
  val context = LocalContext.current
  var waiting by remember { mutableStateOf<CompletableDeferred<List<Uri>>?>(null) }
  val single = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
    waiting?.complete(listOfNotNull(uri))
  }
  val several = rememberLauncherForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
    waiting?.complete(uris)
  }
  return remember(context) {
    CalmLensFilePicker { multiple, accept ->
      val result = CompletableDeferred<List<Uri>>()
      waiting = result
      if (multiple) several.launch(accept.toTypedArray()) else single.launch(accept.toTypedArray())
      result.await().map { PickedFile.fromUri(context, it) }
    }
  }
}
