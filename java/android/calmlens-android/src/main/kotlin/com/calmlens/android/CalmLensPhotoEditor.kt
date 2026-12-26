package com.calmlens.android

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.calmlens.Transport
import com.calmlens.app.CalmLensAppClient
import com.calmlens.app.HumanCheck
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** How a photo's check went. */
public enum class EditorPhotoStatus {
  CHECKING,
  ACCEPTED,
  REFUSED,
  ;

  public companion object {
    /**
     * How the photo editor shows a photo with this moderation decision. A check that failed has no
     * decision: use [REFUSED] yourself when the asset's classification failed.
     */
    @JvmStatic
    public fun of(decision: String?): EditorPhotoStatus = when (decision) {
      "allowed", "limited" -> ACCEPTED
      "age-restricted", "blocked", "purged" -> REFUSED
      else -> CHECKING
    }
  }
}

/** A saved photo in a [CalmLensPhotoEditor]. */
public data class EditorPhoto(
  /** Your ID for the photo. Use its asset ID, so an upload is replaced by the saved photo. */
  public val id: String,
  /** Leave it out for a photo that can't be delivered. */
  public val url: String? = null,
  public val alt: String? = null,
  public val status: EditorPhotoStatus = EditorPhotoStatus.ACCEPTED,
  /** Your own note in place of the usual one for its status. */
  public val statusText: String? = null,
)

/**
 * A profile's photos: add, remove and reorder them, with each one checked as it uploads. The first
 * is the main photo.
 *
 * Test tags follow the SDK's UI contract: `photos.photo.<id>` with `.main`, `.status`, `.remove`,
 * `.earlier` and `.later`, `photos.upload.<n>` with `.status`, `.retry` and `.remove`,
 * `photos.add` and `photos.error`.
 *
 * @param photos the saved photos, in order. The first is the main photo
 * @param uploaderId the uploader new photos go through
 * @param maxPhotos how many photos there can be
 * @param label the accessible name of the list of photos
 * @param accept the file types to offer: asset types, MIME types or extensions, such as `image` or `.png`
 * @param messages the editor's own text
 * @param uploaderMessages the text for each upload's progress and outcome, such as `face-detection/too-few`
 * @param filePicker your app's picker, in place of the system's
 * @param background sends photos as background uploads ([CalmLensBackgroundUploads]), which carry on after the
 *   person leaves or closes the app. When the editor opens again it shows those still uploading, and hands
 *   [onAdd] those that finished. Your client tokens must name the end user (`author`): the editor shows a
 *   photo again only to the person who added it. Your webhook may have added a photo first, so [onAdd]
 *   must accept a repeat. Call [CalmLensBackgroundUploads.clear] when someone signs out
 * @param onAdd an upload finished and wasn't refused. Save it, then pass it in [photos]. Its decision
 *   can still be pending
 * @param onReorder saves a new order, given as the photos' IDs. An exception puts the old one back
 *   and shows its message
 */
@Composable
public fun CalmLensPhotoEditor(
  photos: List<EditorPhoto>,
  uploaderId: String,
  modifier: Modifier = Modifier,
  token: String? = null,
  getToken: CalmLensAppClient.UploadTokenProvider? = null,
  tokenUrl: String? = null,
  projectId: String? = null,
  maxPhotos: Int = 6,
  label: String? = null,
  disabled: Boolean = false,
  accept: List<String> = listOf("image/*"),
  baseUrl: String? = LocalCalmLensBaseUrl.current,
  cdnBaseUrl: String = LocalCalmLensCdnBaseUrl.current,
  messages: CalmLensMessages = CalmLensMessages.photos,
  uploaderMessages: CalmLensMessages = CalmLensMessages.uploader,
  humanCheck: HumanCheck? = null,
  transport: Transport? = LocalCalmLensTransport.current,
  imageLoader: CalmLensImageLoader = LocalCalmLensImageLoader.current,
  filePicker: CalmLensFilePicker? = null,
  background: Boolean = false,
  onAdd: (suspend (UploadResult) -> Unit)? = null,
  onRemove: (suspend (EditorPhoto) -> Unit)? = null,
  onReorder: (suspend (List<String>) -> Unit)? = null,
  onError: ((Exception) -> Unit)? = null,
) {
  val resolvedProject = projectId ?: decodeClientTokenProjectId(token)
  val webCheck = remember(cdnBaseUrl, resolvedProject) { WebViewHumanCheck(cdnBaseUrl, resolvedProject) }
  val client = remember(uploaderId, token, getToken, tokenUrl, projectId, baseUrl, cdnBaseUrl, transport, humanCheck) {
    composerClient(uploaderId, token, getToken, tokenUrl, projectId, baseUrl, cdnBaseUrl, humanCheck ?: webCheck, transport)
  }
  val editor = PhotoEditorOptions(photos, maxPhotos, disabled, messages, uploaderMessages, onAdd, onRemove, onReorder, onError)
  val current by rememberUpdatedState(editor)
  val scope = rememberCoroutineScope()
  val context = LocalContext.current.applicationContext
  val kept = remember(client, background) {
    if (!background) return@remember null
    PhotoEditorUploads(
      CalmLensBackgroundUploads.uploads(context), uploaderId, token, getToken, tokenUrl, projectId, baseUrl, humanCheck ?: webCheck, transport,
    )
  }
  val state = remember(client, kept) { PhotoEditorState(client, kept, scope) { current } }
  if (kept != null) {
    DisposableEffect(state) {
      kept.open()
      onDispose {
        kept.close()
        state.close()
      }
    }
    LaunchedEffect(state) { state.restore() }
  }
  LaunchedEffect(photos) { state.settle() }

  var theme by remember(client) { mutableStateOf<com.calmlens.app.UploaderTheme?>(null) }
  LaunchedEffect(client) {
    theme = withContext(Dispatchers.IO) { runCatching { client.getTheme() }.getOrNull() }
  }
  ProjectStyle(theme) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
      if (humanCheck == null) HumanCheckHost(webCheck)
      PhotoGrid(state, editor, label ?: messages["label"], accept, filePicker, rememberDeviceImageLoader(imageLoader))
      state.error?.let { ProblemText(it, "photos.error") }
      state.moved?.let { Announcement(it) }
    }
  }
}

private class PhotoEditorOptions(
  val photos: List<EditorPhoto>,
  val maxPhotos: Int,
  val disabled: Boolean,
  val messages: CalmLensMessages,
  val uploaderMessages: CalmLensMessages,
  val onAdd: (suspend (UploadResult) -> Unit)?,
  val onRemove: (suspend (EditorPhoto) -> Unit)?,
  val onReorder: (suspend (List<String>) -> Unit)?,
  val onError: ((Exception) -> Unit)?,
)

private class PhotoEditorState(
  client: CalmLensAppClient,
  private val background: PhotoEditorUploads?,
  private val scope: CoroutineScope,
  private val editor: () -> PhotoEditorOptions,
) {
  /** The order on screen while a move is being saved, and the photos it reorders. */
  private class Order(val base: List<EditorPhoto>, val ids: List<String>)

  private val uploads = UploaderState(client, background)
  private var order by mutableStateOf<Order?>(null)

  /** The photos there were when each upload was saved: it shows until they change. */
  private val saved = mutableStateMapOf<Int, List<EditorPhoto>>()
  val removing = mutableStateMapOf<String, Unit>()
  var error by mutableStateOf<String?>(null)
    private set

  /** What the last move did, for TalkBack. */
  var moved by mutableStateOf<String?>(null)
    private set

  /** The saved photos, in the order on screen. */
  fun photos(options: PhotoEditorOptions): List<EditorPhoto> {
    val order = order?.takeIf { it.base == options.photos } ?: return options.photos
    return order.ids.mapNotNull { id -> options.photos.firstOrNull { it.id == id } }
  }

  /** The uploads `photos` doesn't have yet. */
  fun pending(options: PhotoEditorOptions): List<UploadItem> = uploads.items.filter { item ->
    val base = saved[item.key]
    (base == null || base == options.photos) && options.photos.none { it.id == item.assetId }
  }

  fun free(options: PhotoEditorOptions): Int = maxOf(0, options.maxPhotos - options.photos.size - pending(options).size)

  /** Lets go of what `photos` has now. */
  fun settle() {
    val options = editor()
    val shown = pending(options)
    uploads.items.filter { it !in shown }.forEach(::remove)
    if (order?.base != options.photos) order = null
  }

  fun remove(item: UploadItem) {
    saved.remove(item.key)
    uploads.remove(item)
  }

  /** Shows the photos this person added that were still uploading, or finished, while the editor was closed. */
  suspend fun restore() {
    if (background == null) return
    for (record in background.stored()) {
      uploads.restore(record, background.file(record), scope, { result -> uploads.items.firstOrNull { it.assetId == result.assetId }?.let { save(it, result) } }, {})
    }
    settle()
  }

  fun close() = uploads.close()

  fun retry(item: UploadItem) = uploads.retry(item, scope, { save(item, it) }, {})

  private fun fail(failure: Exception, fallback: String) {
    val options = editor()
    error = failureText(failure, options.messages, options.messages[fallback])
    options.onError?.invoke(failure)
  }

  fun add(files: List<PickedFile>) {
    val options = editor()
    if (options.disabled || files.isEmpty()) return
    val free = free(options)
    error = if (files.size > free) options.uploaderMessages.format("file/too-many", "limit" to free) else null
    for (file in files.take(free)) {
      var item: UploadItem? = null
      uploads.add(file, scope, { result -> (item ?: uploads.items.first { it.assetId == result.assetId }).let { save(it, result) } }, {})
      item = uploads.items.last()
    }
  }

  private fun save(item: UploadItem, result: UploadResult) {
    scope.launch {
      try {
        editor().onAdd?.invoke(result)
        saved[item.key] = editor().photos
        background?.forget(item)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        remove(item)
        fail(e, "saveFailed")
      }
    }
  }

  fun remove(photo: EditorPhoto) {
    if (photo.id in removing) return
    removing[photo.id] = Unit
    error = null
    scope.launch {
      try {
        editor().onRemove?.invoke(photo)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        fail(e, "removeFailed")
      } finally {
        removing.remove(photo.id)
      }
    }
  }

  fun move(id: String, target: Int) {
    val options = editor()
    val before = photos(options).map { it.id }
    val from = before.indexOf(id)
    if (from < 0 || target !in before.indices || target == from) return
    val ids = (before - id).toMutableList().apply { add(target, id) }
    order = Order(options.photos, ids)
    error = null
    moved = options.messages.format("moved", "number" to target + 1, "total" to ids.size)
    scope.launch {
      try {
        options.onReorder?.invoke(ids)
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        if (order?.ids == ids) order = null
        moved = null
        fail(e, "moveFailed")
      }
    }
  }
}

@Composable
private fun PhotoGrid(
  state: PhotoEditorState,
  editor: PhotoEditorOptions,
  label: String,
  accept: List<String>,
  filePicker: CalmLensFilePicker?,
  imageLoader: CalmLensImageLoader,
) {
  val photos = state.photos(editor)
  val pending = state.pending(editor)
  val free = state.free(editor)
  val total = photos.size + pending.size + free
  // Where each saved photo is, to find the one another is dropped on.
  val places = remember { mutableMapOf<Int, Rect>() }
  // Fewer photos to a row with larger text, so a photo's note doesn't cover its buttons.
  val columns = if (LocalDensity.current.fontScale >= 1.5f) 2 else 3
  Column(Modifier.semantics { contentDescription = label }, verticalArrangement = Arrangement.spacedBy(GAP)) {
    for (start in 0 until total step columns) {
      Row(horizontalArrangement = Arrangement.spacedBy(GAP)) {
        for (index in start until start + columns) {
          Box(Modifier.weight(1f)) {
            val upload = pending.getOrNull(index - photos.size)
            when {
              index < photos.size -> androidx.compose.runtime.key(photos[index].id) {
                SavedPhoto(photos[index], index, photos.size, state, editor, places, imageLoader)
              }
              upload != null -> androidx.compose.runtime.key(upload.key) { UploadingPhoto(upload, state, editor) }
              index == total - free && free > 0 -> AddPhoto(first = index == 0, editor, accept, filePicker, state::add)
              index < total -> Box(Modifier.fillMaxWidth().aspectRatio(PORTRAIT).dashedBorder())
            }
          }
        }
      }
    }
  }
}

@Composable
private fun Modifier.dashedBorder(): Modifier {
  val style = LocalCalmLensStyle.current
  val color = style.borderColor()
  val radius = style.cornerRadius()
  return drawBehind {
    drawRoundRect(
      color,
      cornerRadius = CornerRadius(radius.toPx()),
      style = Stroke(1.dp.toPx(), pathEffect = PathEffect.dashPathEffect(floatArrayOf(6.dp.toPx(), 4.dp.toPx()))),
    )
  }
}

@Composable
private fun PhotoTile(refused: Boolean, modifier: Modifier = Modifier, content: @Composable androidx.compose.foundation.layout.BoxScope.() -> Unit) {
  val style = LocalCalmLensStyle.current
  val shape = RoundedCornerShape(style.cornerRadius())
  Box(
    modifier.fillMaxWidth().aspectRatio(PORTRAIT).clip(shape).background(style.surfaceColor())
      .border(1.dp, if (refused) style.dangerBorderColor() else style.borderColor(), shape),
    content = content,
  )
}

@Composable
private fun SavedPhoto(
  photo: EditorPhoto,
  index: Int,
  total: Int,
  state: PhotoEditorState,
  editor: PhotoEditorOptions,
  places: MutableMap<Int, Rect>,
  imageLoader: CalmLensImageLoader,
) {
  val style = LocalCalmLensStyle.current
  val messages = editor.messages
  val tag = "photos.photo.${photo.id}"
  val number = "number" to index + 1
  val canMove = editor.onReorder != null && total > 1
  val currentIndex by rememberUpdatedState(index)
  val currentTotal by rememberUpdatedState(total)
  var dragged by remember { mutableStateOf<Offset?>(null) }
  val note = photo.statusText ?: if (photo.status == EditorPhotoStatus.ACCEPTED) null else messages[photo.status.name.lowercase()]
  val url = safeMediaUrl(photo.url)

  val drag = if (!canMove || editor.disabled) Modifier else Modifier.pointerInput(photo.id) {
    detectDragGesturesAfterLongPress(
      onDragStart = { dragged = Offset.Zero },
      onDrag = { change, amount ->
        change.consume()
        dragged = (dragged ?: Offset.Zero) + amount
      },
      onDragCancel = { dragged = null },
      onDragEnd = {
        val dropped = places[currentIndex]?.center?.plus(dragged ?: Offset.Zero)
        dragged = null
        val target = (0 until currentTotal).firstOrNull { dropped != null && places[it]?.contains(dropped) == true }
        if (target != null) state.move(photo.id, target)
      },
    )
  }
  PhotoTile(
    refused = photo.status == EditorPhotoStatus.REFUSED,
    modifier = Modifier
      .onGloballyPositioned { places[index] = it.boundsInRoot() }
      .graphicsLayer {
        translationX = dragged?.x ?: 0f
        translationY = dragged?.y ?: 0f
        shadowElevation = if (dragged == null) 0f else 8.dp.toPx()
      }
      .then(drag),
  ) {
    Box(
      Modifier.fillMaxSize().testTag(tag).semantics {
        contentDescription = photo.alt ?: messages.format("photo", number)
        role = Role.Image
      },
      contentAlignment = Alignment.Center,
    ) {
      if (url == null) {
        Icon(CalmLensVectors.Photos, contentDescription = null, modifier = Modifier.size(28.dp), tint = style.mutedColor())
      } else {
        RemoteImage(url, null, imageLoader, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
      }
    }
    if (editor.onRemove != null) {
      TileButton(
        CalmLensVectors.Close,
        messages.format("remove", number),
        "$tag.remove",
        enabled = !editor.disabled && photo.id !in state.removing,
        modifier = Modifier.align(Alignment.TopEnd),
      ) { state.remove(photo) }
    }
    Column(Modifier.align(Alignment.BottomCenter)) {
      if (canMove) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
          TileButton(CalmLensVectors.Earlier, messages.format("earlier", number), "$tag.earlier", !editor.disabled && index > 0) {
            state.move(photo.id, index - 1)
          }
          TileButton(CalmLensVectors.Later, messages.format("later", number), "$tag.later", !editor.disabled && index < total - 1) {
            state.move(photo.id, index + 1)
          }
        }
      }
      if (index == 0) TileNote { Text(messages["main"], Modifier.testTag("$tag.main"), textAlign = TextAlign.Center) }
      if (note != null) TileNote { Text(note, Modifier.testTag("$tag.status"), textAlign = TextAlign.Center) }
    }
  }
}

@Composable
private fun UploadingPhoto(item: UploadItem, state: PhotoEditorState, editor: PhotoEditorOptions) {
  val tag = "photos.upload.${item.key}"
  val busy = item.stage == Stage.UPLOADING || item.stage == Stage.CHECKING
  val refused = item.stage == Stage.FAILED || (item.stage == Stage.COMPLETE && (item.isBlocked || item.unmetFaceRequirement != null))
  val picture by produceState<ImageBitmap?>(null, item) { value = pictureOf { item.file.open() } }
  PhotoTile(refused, Modifier.testTag(tag)) {
    picture?.let { Image(it, item.file.name, Modifier.fillMaxSize(), contentScale = ContentScale.Crop) }
    if (busy) {
      Box(Modifier.align(Alignment.TopStart).padding(6.dp).size(28.dp).background(MaterialTheme.colorScheme.surface, CircleShape)) {
        CircularProgressIndicator(Modifier.align(Alignment.Center).size(16.dp), strokeWidth = 2.dp)
      }
    }
    TileButton(
      CalmLensVectors.Close,
      editor.uploaderMessages.format(if (busy) "cancel" else "remove", "name" to item.file.name),
      "$tag.remove",
      enabled = true,
      modifier = Modifier.align(Alignment.TopEnd),
    ) { state.remove(item) }
    Box(Modifier.align(Alignment.BottomCenter)) {
      TileNote {
        Text(
          if (refused || busy) item.message(editor.uploaderMessages) else editor.messages["checking"],
          Modifier.testTag("$tag.status").semantics { liveRegion = LiveRegionMode.Polite },
          textAlign = TextAlign.Center,
        )
        if (item.stage == Stage.FAILED && item.errorCode?.startsWith("file/") != true) {
          TextButton(onClick = { state.retry(item) }, modifier = Modifier.testTag("$tag.retry")) { Text(editor.messages["retry"]) }
        }
      }
    }
  }
}

@Composable
private fun AddPhoto(
  first: Boolean,
  editor: PhotoEditorOptions,
  accept: List<String>,
  filePicker: CalmLensFilePicker?,
  onPicked: (List<PickedFile>) -> Unit,
) {
  val style = LocalCalmLensStyle.current
  SourceMenu(
    accept,
    multiple = true,
    filePicker = filePicker,
    onPicked = onPicked,
    onFailed = {},
    sources = if (filePicker == null) CalmLensFileSource.entries else listOf(CalmLensFileSource.PHOTOS),
    labels = editor.uploaderMessages,
  ) { open ->
    val color = if (editor.disabled) style.mutedColor() else style.accentColor()
    Column(
      Modifier.fillMaxWidth().aspectRatio(PORTRAIT).clip(RoundedCornerShape(style.cornerRadius())).background(style.surfaceColor())
        .dashedBorder().testTag("photos.add").clickable(enabled = !editor.disabled, role = Role.Button, onClick = open).padding(6.dp),
      horizontalAlignment = Alignment.CenterHorizontally,
      verticalArrangement = Arrangement.spacedBy(6.dp, Alignment.CenterVertically),
    ) {
      Icon(CalmLensVectors.Plus, contentDescription = null, modifier = Modifier.size(24.dp), tint = color)
      Text(
        editor.messages[if (first) "addMain" else "add"],
        color = color,
        style = MaterialTheme.typography.labelMedium,
        textAlign = TextAlign.Center,
      )
    }
  }
}

@Composable
private fun TileButton(
  icon: ImageVector,
  label: String,
  tag: String,
  enabled: Boolean,
  modifier: Modifier = Modifier,
  onClick: () -> Unit,
) {
  IconButton(onClick, modifier.size(40.dp).testTag(tag).semantics { contentDescription = label }, enabled) {
    Box(Modifier.size(28.dp).background(MaterialTheme.colorScheme.surface, CircleShape), contentAlignment = Alignment.Center) {
      Icon(
        icon,
        contentDescription = null,
        modifier = Modifier.size(16.dp),
        tint = if (enabled) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.outlineVariant,
      )
    }
  }
}

/** A strip along a photo's foot, on a solid fill so its text reads over any photo. */
@Composable
private fun TileNote(content: @Composable () -> Unit) {
  Surface(Modifier.fillMaxWidth(), color = MaterialTheme.colorScheme.surface, contentColor = MaterialTheme.colorScheme.onSurface) {
    androidx.compose.material3.ProvideTextStyle(MaterialTheme.typography.labelSmall) {
      Column(Modifier.padding(6.dp), horizontalAlignment = Alignment.CenterHorizontally) { content() }
    }
  }
}

private const val PORTRAIT = 3f / 4f
private val GAP = 10.dp
