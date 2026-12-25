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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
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
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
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
import com.calmlens.app.CalmLensPickerClient
import com.calmlens.app.HumanCheck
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
 * folder, and a grid of files to choose from. [accept] lists the file types to show, comma-separated:
 * asset types, MIME types or extensions, such as `image,video/mp4,.pdf`.
 */
@Composable
public fun CalmLensMediaPicker(
  onSelect: (List<PickedAsset>) -> Unit,
  modifier: Modifier = Modifier,
  projectId: String? = null,
  token: String? = null,
  getToken: CalmLensPickerClient.TokenProvider? = null,
  tokenUrl: String? = null,
  multiple: Boolean = false,
  maxSelected: Int? = null,
  accept: String? = null,
  folderId: String? = null,
  uploaderId: String? = null,
  sources: List<CalmLensFileSource> = CalmLensFileSource.entries,
  baseUrl: String? = LocalCalmLensBaseUrl.current,
  cdnBaseUrl: String = LocalCalmLensCdnBaseUrl.current,
  messages: CalmLensMessages = CalmLensMessages.uploader,
  humanCheck: HumanCheck? = null,
  transport: Transport? = LocalCalmLensTransport.current,
  imageLoader: CalmLensImageLoader = LocalCalmLensImageLoader.current,
  filePicker: CalmLensFilePicker? = null,
  onCancel: (() -> Unit)? = null,
  onSelectionChange: ((List<PickedAsset>) -> Unit)? = null,
) {
  val resolvedProjectId = projectId ?: decodeClientTokenProjectId(token)
  val client = remember(projectId, token, getToken, tokenUrl, baseUrl, transport) {
    runCatching {
      CalmLensPickerClient.builder()
        .projectId(projectId)
        .token(token)
        .getToken(getToken)
        .tokenUrl(tokenUrl)
        .baseUrl(baseUrl)
        .transport(transport)
        .build()
    }.getOrNull()
  }
  val webCheck = remember(cdnBaseUrl, resolvedProjectId) { WebViewHumanCheck(cdnBaseUrl, resolvedProjectId) }
  val uploads = remember(uploaderId, resolvedProjectId, token, getToken, tokenUrl, baseUrl, cdnBaseUrl, transport, humanCheck) {
    uploaderId?.let {
      val builder = CalmLensAppClient.builder(it)
        .projectId(resolvedProjectId)
        .baseUrl(baseUrl)
        .cdnBaseUrl(cdnBaseUrl)
        .transport(transport)
        .humanCheck(humanCheck ?: webCheck)
      if (token != null) builder.token(token)
      if (getToken != null) builder.getToken { getToken.get() }
      if (tokenUrl != null) builder.tokenUrl(tokenUrl)
      UploaderState(builder.build())
    }
  }
  CalmLensMediaPickerContent(
    onSelect = onSelect,
    modifier = modifier,
    resolvedProjectId = resolvedProjectId,
    client = client,
    uploads = uploads,
    webCheck = webCheck,
    multiple = multiple,
    maxSelected = maxSelected,
    accept = accept,
    folderId = folderId,
    sources = sources,
    messages = messages,
    humanCheck = humanCheck,
    imageLoader = imageLoader,
    filePicker = filePicker,
    onCancel = onCancel,
    onSelectionChange = onSelectionChange,
  )
}

@Composable
internal fun CalmLensMediaPickerContent(
  onSelect: (List<PickedAsset>) -> Unit,
  modifier: Modifier = Modifier,
  resolvedProjectId: String?,
  client: CalmLensPickerClient?,
  uploads: UploaderState?,
  webCheck: WebViewHumanCheck,
  multiple: Boolean = false,
  maxSelected: Int? = null,
  accept: String? = null,
  folderId: String? = null,
  sources: List<CalmLensFileSource> = CalmLensFileSource.entries,
  messages: CalmLensMessages = CalmLensMessages.uploader,
  humanCheck: HumanCheck? = null,
  imageLoader: CalmLensImageLoader = LocalCalmLensImageLoader.current,
  filePicker: CalmLensFilePicker? = null,
  onCancel: (() -> Unit)? = null,
  onSelectionChange: ((List<PickedAsset>) -> Unit)? = null,
) {
  val currentOnSelect by rememberUpdatedState(onSelect)
  val currentOnCancel by rememberUpdatedState(onCancel)
  val currentOnSelectionChange by rememberUpdatedState(onSelectionChange)
  val context = LocalContext.current
  val types = AcceptedTypes(accept?.split(",") ?: emptyList())
  // The system's pickers offer only what the device has; an app's own picker offers every source.
  val offered = if (uploads == null) emptyList() else if (filePicker == null) types.available(context, sources) else sources
  val picker = filePicker ?: rememberSystemFilePicker()
  val scope = rememberCoroutineScope()
  var savedFolderId by rememberSaveable(resolvedProjectId, folderId) { mutableStateOf(folderId) }
  var savedSearch by rememberSaveable(resolvedProjectId, folderId) { mutableStateOf("") }
  val state = remember(client, accept, multiple, maxSelected, uploads) {
    PickerState(
      client = client,
      accept = accept,
      initialFolderId = savedFolderId,
      initialSearch = savedSearch,
      multiple = multiple,
      maxSelected = maxSelected,
      scope = scope,
      uploads = uploads,
    )
  }
  LaunchedEffect(state.folderId, state.search) {
    savedFolderId = state.folderId
    savedSearch = state.search
  }
  LaunchedEffect(state) { state.load() }
  LaunchedEffect(state, currentOnSelectionChange) { state.onSelectionChange = { currentOnSelectionChange?.invoke(it) } }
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
            ) {
              Icon(
                sourceVector(source),
                contentDescription = null,
                modifier = Modifier.size(20.dp).clearAndSetSemantics {},
                tint = style.accentColor(),
              )
            }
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
        state.folders.forEachIndexed { index, folderItem ->
          OutlinedButton(onClick = { state.open(folderItem) }, Modifier.testTag("picker.folder.$index")) {
            Icon(
              CalmLensVectors.Folder,
              contentDescription = null,
              modifier = Modifier.size(16.dp).padding(end = 4.dp).clearAndSetSemantics {},
            )
            Text(folderItem.name())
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
          Text(
            status,
            Modifier.fillMaxWidth().padding(16.dp).testTag("picker.status"),
            color = if (state.errorCode != null && !state.loading) style.dangerColor() else style.mutedColor(),
          )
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
        OutlinedButton(onClick = { currentOnCancel?.invoke() }, Modifier.testTag("picker.cancel")) { Text(messages["pickerCancel"]) }
      }
      Button(
        onClick = { if (state.selected.isNotEmpty()) currentOnSelect(state.selected.toList()) },
        enabled = state.selected.isNotEmpty(),
        modifier = Modifier.testTag("picker.select"),
        colors = style.buttonColors(),
      ) { Text(messages["pickerSelect"]) }
    }
  }
}

@Composable
private fun Crumbs(state: PickerState, messages: CalmLensMessages) {
  val style = LocalCalmLensStyle.current
  val crumbs = listOf(PickerFolder(state.rootFolderId ?: "", messages["pickerAllFiles"])) + state.path
  Row(
    Modifier.horizontalScroll(rememberScrollState()).semantics { contentDescription = messages["pickerPath"] },
    verticalAlignment = Alignment.CenterVertically,
  ) {
    crumbs.forEachIndexed { index, crumb ->
      if (index > 0) Text("›", color = style.mutedColor(), modifier = Modifier.padding(horizontal = 4.dp))
      val current = index == crumbs.lastIndex && state.search.isBlank()
      Text(
        crumb.name(),
        Modifier.clickable(role = Role.Button) { if (index == 0) state.openRoot() else state.open(crumb) }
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
  val shape = RoundedCornerShape(style.cornerRadius())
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
        Icon(kindVector(asset.kind()), contentDescription = null, modifier = Modifier.size(28.dp), tint = style.mutedColor())
      }
      if (chosen) {
        Box(
          Modifier.align(Alignment.TopEnd).padding(6.dp).background(style.accentColor(), RoundedCornerShape(50)).padding(4.dp),
        ) {
          Icon(CalmLensVectors.Check, contentDescription = null, modifier = Modifier.size(14.dp), tint = style.accentTextColor())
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

internal fun sourceVector(source: CalmLensFileSource) = when (source) {
  CalmLensFileSource.CAMERA -> CalmLensVectors.Camera
  CalmLensFileSource.PHOTOS -> CalmLensVectors.Photos
  CalmLensFileSource.FILES -> CalmLensVectors.Folder
}

internal fun sourceLabel(source: CalmLensFileSource) = when (source) {
  CalmLensFileSource.CAMERA -> "useCamera"
  CalmLensFileSource.PHOTOS -> "pickerPhotoLibrary"
  CalmLensFileSource.FILES -> "pickerBrowseFiles"
}

private fun kindVector(kind: String) = when (kind) {
  "image" -> CalmLensVectors.Photos
  "video" -> CalmLensVectors.Video
  "audio" -> CalmLensVectors.Audio
  "document" -> CalmLensVectors.Document
  else -> CalmLensVectors.Attach
}

/** The picker's state: the folder or search shown, its assets and folders, and the choice. */
internal class PickerState(
  private val client: CalmLensPickerClient?,
  private val accept: String?,
  initialFolderId: String?,
  initialSearch: String = "",
  private val multiple: Boolean,
  private val maxSelected: Int?,
  private val scope: CoroutineScope,
  /** Uploads the files the reader adds, when the picker has an uploader. */
  private val uploads: UploaderState? = null,
) {
  val rootFolderId: String? = initialFolderId
  var folderId by mutableStateOf(initialFolderId)
    private set
  var search by mutableStateOf(initialSearch)
    private set
  val items = mutableStateListOf<PickedAsset>()
  val folders = mutableStateListOf<PickerFolder>()
  val path = mutableStateListOf<PickerFolder>()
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
      errorCode = "client-token/missing"
      return
    }
    val query = CalmLensPickerClient.PickerQuery(folderId, search, null, accept, if (more) cursor else null, CalmLensPickerClient.PAGE_SIZE)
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

  fun open(folder: PickerFolder) {
    searchJob?.cancel()
    val existing = path.indexOfFirst { it.id() == folder.id() }
    if (existing >= 0) {
      while (path.size > existing + 1) path.removeAt(path.lastIndex)
    } else {
      path.add(folder)
    }
    folderId = folder.id()
    search = ""
    restart()
  }

  fun openRoot() {
    searchJob?.cancel()
    path.clear()
    folderId = rootFolderId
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

  fun uploaded(result: UploadResult) {
    val uploads = uploads ?: return
    val client = client ?: return
    val shown = uploads.items.firstOrNull { it.assetId == result.assetId }
    // A decision the reader sees that isn't allowed is never listed: its row already says why.
    if (shown != null && shown.revealed && shown.decision != "allowed") return
    scope.launch {
      val query = CalmLensPickerClient.PickerQuery(null, null, listOf(result.assetId), accept, null, CalmLensPickerClient.PAGE_SIZE)
      val asset = try {
        withContext(Dispatchers.IO) { client.list(query) }.items().firstOrNull { it.id() == result.assetId }
      } catch (_: CalmLensException) {
        null
      } catch (_: java.io.IOException) {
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
  }
}
