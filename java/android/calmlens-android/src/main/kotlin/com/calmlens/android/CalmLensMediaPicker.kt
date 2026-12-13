package com.calmlens.android

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.calmlens.ErrorCodes
import com.calmlens.Transport
import com.calmlens.app.CalmLensAppClient
import com.calmlens.app.HumanCheck
import com.calmlens.app.CalmLensPickerClient
import com.calmlens.app.PickedAsset
import com.calmlens.app.PickerFolder
import com.calmlens.exception.CalmLensException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Lets the reader choose one or several of a project's assets: its folders, a search across every
 * folder, and a grid of files to choose from. It returns each chosen asset's ID and CDN URL, to show
 * with [CalmLensAsset] or keep. It lists with a picker token your server creates for the project
 * (`projects.createPickerToken`), never an API key.
 *
 * With an uploader of the project, the reader can also add new files: a photo from the camera, the
 * photo picker, or the system's document picker, which holds the device's files and its cloud
 * drives. Each uploads through the uploader, and the picker chooses it once moderation allows it for
 * everyone. If your app declares the `CAMERA` permission, it must hold it for the camera to open.
 *
 * Test tags follow the SDK's UI contract: `picker.search`, `picker.crumb.<n>`, `picker.folder.<n>`,
 * `picker.asset.<id>` with `.name`, `picker.status`, `picker.retry`, `picker.load-more`,
 * `picker.count`, `picker.select`, `picker.cancel` and `picker.add.<source>`, with the uploader's
 * `uploader.file.<n>` rows for uploads it doesn't list yet.
 *
 * @param projectId the project whose assets are listed
 * @param pickerToken a picker token from your server (`projects.createPickerToken`)
 * @param pickerTokens fetches a fresh picker token from your server, when there's no [pickerToken]
 *   and once it expires
 * @param multiple whether the reader can choose several assets
 * @param maxSelected the most assets that can be chosen with [multiple]
 * @param accept the file types to list, as in an HTML `accept` attribute: `image/ *`, `video/mp4`
 * @param folder the folder shown first, `/` (the top) by default
 * @param uploaderId an uploader of the project, to let the reader add new files through it
 * @param uploadToken a token your server signed for the reader (`uploadTokens.sign`), when the
 *   uploader needs one
 * @param uploadTokens fetches a new upload token from your server for each upload, instead of
 *   [uploadToken]
 * @param sources where the reader can add files from, with an uploader; the camera shows only on
 *   devices that have one
 * @param filePicker picks the files in place of the system's pickers
 * @param onSelect called with the chosen assets when the reader presses the select button
 * @param onCancel called when the reader presses the cancel button, which shows only with it
 * @param onSelectionChange called whenever the chosen assets change
 */
@Composable
public fun CalmLensMediaPicker(
  projectId: String,
  onSelect: (List<PickedAsset>) -> Unit,
  modifier: Modifier = Modifier,
  pickerToken: String? = null,
  pickerTokens: CalmLensPickerClient.TokenProvider? = null,
  multiple: Boolean = false,
  maxSelected: Int? = null,
  accept: String? = null,
  folder: String = "/",
  uploaderId: String? = null,
  uploadToken: String? = null,
  uploadTokens: CalmLensAppClient.UploadTokenProvider? = null,
  sources: List<CalmLensFileSource> = CalmLensFileSource.entries,
  baseUrl: String? = null,
  cdnBaseUrl: String = WebViewHumanCheck.DEFAULT_CDN_BASE_URL,
  messages: CalmLensMessages = CalmLensMessages.uploader,
  humanCheck: HumanCheck? = null,
  transport: Transport? = null,
  imageLoader: CalmLensImageLoader = HttpImageLoader,
  filePicker: CalmLensFilePicker? = null,
  onCancel: (() -> Unit)? = null,
  onSelectionChange: ((List<PickedAsset>) -> Unit)? = null,
) {
  val client = remember(projectId, pickerToken, pickerTokens, baseUrl, transport) {
    runCatching {
      CalmLensPickerClient.builder(projectId).token(pickerToken).tokens(pickerTokens).baseUrl(baseUrl).transport(transport).build()
    }.getOrNull()
  }
  val webCheck = remember(cdnBaseUrl) { WebViewHumanCheck(cdnBaseUrl) }
  val uploads = remember(uploaderId, uploadToken, uploadTokens, baseUrl, cdnBaseUrl, transport, humanCheck) {
    uploaderId?.let {
      val builder = CalmLensAppClient.builder(it).baseUrl(baseUrl).cdnBaseUrl(cdnBaseUrl).transport(transport)
        .humanCheck(humanCheck ?: webCheck)
      if (uploadTokens != null) builder.uploadTokens(uploadTokens) else builder.uploadToken(uploadToken)
      UploaderState(builder.build())
    }
  }
  val context = LocalContext.current
  val types = AcceptedTypes(accept?.split(",") ?: emptyList())
  // The system's pickers offer only what the device has; an app's own picker offers every source.
  val offered = if (uploads == null) emptyList() else if (filePicker == null) types.available(context, sources) else sources
  val picker = filePicker ?: rememberSystemFilePicker()
  val scope = rememberCoroutineScope()
  val state = remember(client, accept, multiple, maxSelected, uploads) {
    PickerState(client, accept, folder, multiple, maxSelected, scope, uploads)
  }
  LaunchedEffect(state) { state.load() }
  val style = LocalCalmLensStyle.current

  Column(modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
    if (uploads != null && humanCheck == null) HumanCheckHost(webCheck)
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
      OutlinedTextField(
        value = state.search,
        onValueChange = { state.searchFor(it) },
        modifier = Modifier.weight(1f).testTag("picker.search"),
        placeholder = { Text(messages["pickerSearch"]) },
        singleLine = true,
      )
      if (offered.isNotEmpty()) {
        Row(Modifier.semantics { contentDescription = messages["pickerAdd"] }) {
          for (source in offered) {
            val label = messages[sourceLabel(source)]
            TextButton(
              onClick = {
                scope.launch {
                  val files = picker.pick(source, multiple, accept?.split(",") ?: listOf("*/*"))
                  for (file in files) state.upload(file)
                }
              },
              modifier = Modifier.testTag("picker.add.${source.id}").semantics { contentDescription = label },
            ) { Text(sourceSymbol(source), Modifier.clearAndSetSemantics {}, style = MaterialTheme.typography.titleMedium) }
          }
        }
      }
    }
    Crumbs(state, messages)
    if (state.folders.isNotEmpty()) {
      Row(
        Modifier.horizontalScroll(rememberScrollState()).semantics { contentDescription = messages["pickerFolders"] },
        horizontalArrangement = Arrangement.spacedBy(8.dp),
      ) {
        state.folders.forEachIndexed { index, folder ->
          OutlinedButton(onClick = { state.open(folder.path()) }, Modifier.testTag("picker.folder.$index")) {
            Text("📁 ", Modifier.clearAndSetSemantics {})
            Text(folder.name())
          }
        }
      }
    }
    if (uploads != null) {
      for (item in uploads.items) {
        UploadRow(item, uploads, messages, scope, { result -> state.uploaded(result) }, {})
      }
    }
    val status = when {
      state.loading -> messages["pickerLoading"]
      state.errorCode != null -> state.errorCode.let { if (it != null && messages.has(it)) messages[it] else messages["pickerFailed"] }
      state.items.isEmpty() -> if (state.search.isBlank()) messages["pickerEmpty"] else messages["pickerNoMatches"]
      else -> null
    }
    LazyVerticalGrid(
      columns = GridCells.Adaptive(104.dp),
      modifier = Modifier.weight(1f).semantics { contentDescription = messages["pickerFiles"] },
      horizontalArrangement = Arrangement.spacedBy(8.dp),
      verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
      items(state.items, key = { it.id() }) { asset -> Tile(asset, state, imageLoader) }
      if (status != null) {
        item(span = { GridItemSpan(maxLineSpan) }) {
          Text(status, Modifier.fillMaxWidth().padding(16.dp).testTag("picker.status"), color = style.mutedColor())
        }
      }
      if (state.errorCode != null && !state.loading) {
        item(span = { GridItemSpan(maxLineSpan) }) {
          TextButton(onClick = { state.reload() }, Modifier.testTag("picker.retry")) { Text(messages["retry"]) }
        }
      }
      if (state.cursor != null && !state.loading && state.errorCode == null) {
        item(span = { GridItemSpan(maxLineSpan) }) {
          OutlinedButton(onClick = { state.loadMore() }, Modifier.testTag("picker.load-more")) { Text(messages["pickerLoadMore"]) }
        }
      }
    }
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      if (state.selected.isNotEmpty()) {
        Text(
          messages.format("pickerSelectedCount", "count" to state.selected.size),
          Modifier.testTag("picker.count"),
          color = style.mutedColor(),
        )
      }
      Spacer(Modifier.weight(1f))
      if (onCancel != null) {
        OutlinedButton(onClick = onCancel, Modifier.testTag("picker.cancel")) { Text(messages["pickerCancel"]) }
      }
      Button(
        onClick = { if (state.selected.isNotEmpty()) onSelect(state.selected.toList()) },
        enabled = state.selected.isNotEmpty(),
        modifier = Modifier.testTag("picker.select"),
        colors = style.buttonColors(),
      ) { Text(messages["pickerSelect"]) }
    }
  }
  LaunchedEffect(state, onSelectionChange) { state.onSelectionChange = onSelectionChange }
}

@Composable
private fun Crumbs(state: PickerState, messages: CalmLensMessages) {
  val style = LocalCalmLensStyle.current
  val crumbs = listOf(PickerFolder("/", messages["pickerAllFiles"])) + state.path
  Row(
    Modifier.horizontalScroll(rememberScrollState()).semantics { contentDescription = messages["pickerPath"] },
    verticalAlignment = Alignment.CenterVertically,
  ) {
    crumbs.forEachIndexed { index, crumb ->
      if (index > 0) Text("›", color = style.mutedColor(), modifier = Modifier.padding(horizontal = 4.dp))
      val current = index == crumbs.lastIndex && state.search.isBlank()
      Text(
        crumb.name(),
        Modifier.clickable(role = Role.Button) { state.open(crumb.path()) }
          .semantics { selected = current }
          .padding(vertical = 6.dp)
          .testTag("picker.crumb.$index"),
        color = if (current) style.textColor() else style.accentColor(),
        fontWeight = if (current) FontWeight.SemiBold else FontWeight.Normal,
      )
    }
  }
}

@Composable
private fun Tile(asset: PickedAsset, state: PickerState, imageLoader: CalmLensImageLoader) {
  val style = LocalCalmLensStyle.current
  val chosen = state.isSelected(asset)
  val shape = RoundedCornerShape(style.radius)
  Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
    Box(
      Modifier.fillMaxWidth().aspectRatio(1f).clip(shape).background(style.surfaceColor())
        .border(if (chosen) 3.dp else 1.dp, if (chosen) style.accentColor() else style.borderColor(), shape)
        .clickable(role = Role.Button) { state.toggle(asset) }
        .clearAndSetSemantics {
          selected = chosen
          contentDescription = asset.altText() ?: asset.name()
          role = Role.Button
          onClick { state.toggle(asset); true }
          testTag = "picker.asset.${asset.id()}"
        },
      contentAlignment = Alignment.Center,
    ) {
      val preview = asset.previewUrl()
      if (preview != null) {
        RemoteImage(preview, null, imageLoader, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
      } else {
        Text(kindSymbol(asset.kind()), style = MaterialTheme.typography.headlineMedium, color = style.mutedColor())
      }
      if (chosen) {
        Box(Modifier.align(Alignment.TopEnd).padding(6.dp).background(style.accentColor(), RoundedCornerShape(50)).padding(horizontal = 6.dp)) {
          Text("✓", color = style.accentTextColor())
        }
      }
    }
    Text(
      asset.name(),
      Modifier.testTag("picker.asset.${asset.id()}.name"),
      maxLines = 1,
      overflow = TextOverflow.MiddleEllipsis,
      style = MaterialTheme.typography.bodySmall,
      color = style.textColor(),
    )
  }
}

private fun sourceSymbol(source: CalmLensFileSource) = when (source) {
  CalmLensFileSource.CAMERA -> "📷"
  CalmLensFileSource.PHOTOS -> "🖼"
  CalmLensFileSource.FILES -> "📁"
}

private fun sourceLabel(source: CalmLensFileSource) = when (source) {
  CalmLensFileSource.CAMERA -> "useCamera"
  CalmLensFileSource.PHOTOS -> "pickerPhotoLibrary"
  CalmLensFileSource.FILES -> "pickerBrowseFiles"
}

private fun kindSymbol(kind: String) = when (kind) {
  "image" -> "🖼"
  "video" -> "🎞"
  "audio" -> "🎵"
  "document" -> "📄"
  else -> "📎"
}

/** The picker's state: the folder or search shown, its assets and folders, and the choice. */
internal class PickerState(
  private val client: CalmLensPickerClient?,
  private val accept: String?,
  folder: String,
  private val multiple: Boolean,
  private val maxSelected: Int?,
  private val scope: CoroutineScope,
  /** Uploads the files the reader adds, when the picker has an uploader. */
  private val uploads: UploaderState? = null,
) {
  var folder by mutableStateOf(normalise(folder))
    private set
  var search by mutableStateOf("")
    private set
  val items = mutableStateListOf<PickedAsset>()
  val folders = mutableStateListOf<PickerFolder>()
  var cursor by mutableStateOf<String?>(null)
    private set
  var loading by mutableStateOf(false)
    private set
  var errorCode by mutableStateOf<String?>(null)
    private set
  val selected = mutableStateListOf<PickedAsset>()
  var onSelectionChange: ((List<PickedAsset>) -> Unit)? = null
  private var job: Job? = null
  private var searchJob: Job? = null

  /** The folders from the top down to the one shown, for the path. */
  val path: List<PickerFolder>
    get() {
      val parts = folder.split("/").filter { it.isNotEmpty() }
      return parts.indices.map { PickerFolder("/" + parts.subList(0, it + 1).joinToString("/"), parts[it]) }
    }

  suspend fun load(more: Boolean = false) {
    loading = true
    errorCode = null
    if (!more) {
      items.clear()
      folders.clear()
      cursor = null
    }
    if (client == null) {
      loading = false
      errorCode = "picker/token-missing"
      return
    }
    val query = CalmLensPickerClient.PickerQuery(folder, search, null, accept, if (more) cursor else null, CalmLensPickerClient.PAGE_SIZE)
    try {
      val page = withContext(Dispatchers.IO) { client.list(query) }
      val known = items.map { it.id() }.toSet()
      items.addAll(page.items().filter { it.id() !in known })
      if (!more && search.isBlank()) folders.addAll(page.folders())
      cursor = page.nextCursor()
    } catch (failure: CalmLensException) {
      errorCode = failure.code
    } catch (failure: java.io.IOException) {
      errorCode = ErrorCodes.SDK_TRANSPORT_ERROR
    }
    loading = false
  }

  private fun restart(more: Boolean = false) {
    job?.cancel()
    job = scope.launch { load(more) }
  }

  fun reload() = restart()

  fun loadMore() = restart(more = true)

  fun open(path: String) {
    searchJob?.cancel()
    folder = normalise(path)
    search = ""
    restart()
  }

  /** Searches every folder for [text] once the reader stops typing. */
  fun searchFor(text: String) {
    search = text
    searchJob?.cancel()
    searchJob = scope.launch {
      delay(SEARCH_DELAY_MS)
      restart()
    }
  }

  /** Uploads a file the reader added. */
  fun upload(file: PickedFile) {
    uploads?.add(file, scope, { uploaded(it) }, {})
  }

  /**
   * Offers an upload once the picker lists it, chosen as if the reader tapped it; an upload it
   * doesn't list, because moderation hasn't allowed it for everyone or it's outside the picker's
   * folder or types, keeps its row, which says so.
   */
  fun uploaded(result: UploadResult) {
    val uploads = uploads ?: return
    val client = client ?: return
    val shown = uploads.items.firstOrNull { it.assetId == result.assetId }
    // A decision the reader sees that isn't allowed is never listed: its row already says why.
    if (shown != null && shown.revealed && shown.decision != "allowed") return
    scope.launch {
      val query = CalmLensPickerClient.PickerQuery("/", null, listOf(result.assetId), accept, null, CalmLensPickerClient.PAGE_SIZE)
      val asset = try {
        withContext(Dispatchers.IO) { client.list(query) }.items().firstOrNull { it.id() == result.assetId }
      } catch (failure: CalmLensException) {
        null
      } catch (failure: java.io.IOException) {
        null
      }
      if (asset == null) {
        uploads.unlisted(result.assetId)
        return@launch
      }
      if (items.none { it.id() == asset.id() }) items.add(0, asset)
      uploads.listed(asset.id())
      if (!isSelected(asset)) toggle(asset)
    }
  }

  fun isSelected(asset: PickedAsset) = selected.any { it.id() == asset.id() }

  fun toggle(asset: PickedAsset) {
    when {
      isSelected(asset) -> selected.removeAll { it.id() == asset.id() }
      !multiple -> {
        selected.clear()
        selected.add(asset)
      }
      maxSelected == null || selected.size < maxSelected -> selected.add(asset)
      else -> return
    }
    onSelectionChange?.invoke(selected.toList())
  }

  private companion object {
    const val SEARCH_DELAY_MS = 250L

    fun normalise(folder: String) = "/" + folder.split("/").filter { it.isNotEmpty() }.joinToString("/")
  }
}
