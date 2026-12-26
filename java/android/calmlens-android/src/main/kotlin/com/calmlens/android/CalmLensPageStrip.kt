package com.calmlens.android

import android.content.Context
import android.graphics.Bitmap
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.util.LruCache
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.scale
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalLayoutDirection
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.dp
import java.io.File
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/**
 * A PDF's pages in a row: pick one, put them in order and leave some out. It doesn't change the PDF.
 * Without [onPagesChange], pages can only be picked:
 *
 * ```kotlin
 * CalmLensPageStrip(src = url, pages = pages, onPagesChange = { pages = it }, onSelect = { page = it })
 * ```
 *
 * @param src the PDF, on the web or the device
 * @param pages the pages to keep, in order, from 1; all of them by default
 * @param selected the page that is shown elsewhere, such as in a preview
 * @param rotate turns the pages it keeps clockwise: 0, 90, 180 or 270
 * @param label names the pages for TalkBack
 * @param onPagesChange pages were moved, left out or added back
 * @param onSelect the reader picked a page
 */
@Composable
public fun CalmLensPageStrip(
  src: String,
  modifier: Modifier = Modifier,
  pages: List<Int>? = null,
  selected: Int? = null,
  rotate: Int = 0,
  label: String? = null,
  disabled: Boolean = false,
  messages: CalmLensMessages = CalmLensMessages.pages,
  onPagesChange: ((List<Int>) -> Unit)? = null,
  onSelect: (Int) -> Unit = {},
): Unit {
  val context = LocalContext.current.applicationContext
  PageStrip(src, { openPages(context, src) }, modifier, pages, selected, rotate, label, disabled, messages, onPagesChange, onSelect)
}

/**
 * The pages of a PDF your app has open already.
 *
 * @param document the open PDF, which stays yours to close
 */
@Composable
public fun CalmLensPageStrip(
  document: ParcelFileDescriptor,
  modifier: Modifier = Modifier,
  pages: List<Int>? = null,
  selected: Int? = null,
  rotate: Int = 0,
  label: String? = null,
  disabled: Boolean = false,
  messages: CalmLensMessages = CalmLensMessages.pages,
  onPagesChange: ((List<Int>) -> Unit)? = null,
  onSelect: (Int) -> Unit = {},
): Unit = PageStrip(
  document, { PdfPages(openPdf(withContext(Dispatchers.IO) { document.dup() })) }, modifier, pages, selected, rotate, label, disabled, messages,
  onPagesChange, onSelect,
)

/** An open PDF's pages. */
internal interface OpenPages {
  val count: Int

  /** A page that is drawn already. */
  fun known(page: Int, sideways: Boolean): Bitmap?

  /** The page upright as the PDF has it, to turn on its side or not, or null when it can't be drawn. */
  suspend fun draw(page: Int, sideways: Boolean, density: Float): Bitmap?
  fun close()
}

private class PdfPages(private val pdf: OpenPdfHolder, private val file: File? = null) : OpenPages {
  override val count: Int = pdf.renderer.pageCount
  private val drawn = LruCache<Pair<Int, Boolean>, Bitmap>(100)

  override fun known(page: Int, sideways: Boolean): Bitmap? = drawn.get(page to sideways)

  override suspend fun draw(page: Int, sideways: Boolean, density: Float): Bitmap? = known(page, sideways) ?: try {
    val across = if (sideways) PageRow.SHEET_TALL else PageRow.SHEET_WIDE
    val down = if (sideways) PageRow.SHEET_WIDE else PageRow.SHEET_TALL
    pdf.draw(page) { width, height -> min(across / width, down / height) * min(density, 3f) }.also { drawn.put(page to sideways, it) }
  } catch (e: CancellationException) {
    throw e
  } catch (_: Exception) {
    null
  }

  /** Once no page is being drawn. */
  override fun close() {
    CoroutineScope(Dispatchers.IO).launch {
      pdf.mutex.withLock { pdf.close() }
      file?.delete()
    }
  }
}

private suspend fun openPages(context: Context, src: String): OpenPages {
  val url = requireNotNull(safeMediaUrl(src)) { "The URL can't be opened" }
  val uri = Uri.parse(url)
  if (uri.scheme?.lowercase() in setOf("content", "file")) {
    return PdfPages(openPdf(withContext(Dispatchers.IO) { requireNotNull(context.contentResolver.openFileDescriptor(uri, "r")) }))
  }
  val file = downloadPdf(url, context.cacheDir)
  return try {
    PdfPages(openPdf(withContext(Dispatchers.IO) { ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY) }), file)
  } catch (e: Exception) {
    file.delete()
    throw e
  }
}

@Composable
internal fun PageStrip(
  source: Any,
  open: suspend () -> OpenPages,
  modifier: Modifier,
  pages: List<Int>?,
  selected: Int?,
  rotate: Int,
  label: String?,
  disabled: Boolean,
  messages: CalmLensMessages,
  onPagesChange: ((List<Int>) -> Unit)?,
  onSelect: (Int) -> Unit,
) {
  var opened by remember(source) { mutableStateOf<OpenPages?>(null) }
  var failed by remember(source) { mutableStateOf(false) }
  // What the reader has chosen, until the app passes something else.
  var ownPages by remember(source, pages) { mutableStateOf<List<Int>?>(null) }
  var ownSelected by remember(source, selected) { mutableStateOf<Int?>(null) }
  LaunchedEffect(source) {
    try {
      opened = open()
    } catch (e: CancellationException) {
      throw e
    } catch (_: Exception) {
      failed = true
    }
  }
  DisposableEffect(opened) {
    val closing = opened
    onDispose { closing?.close() }
  }

  if (failed || opened == null && pages.isNullOrEmpty()) {
    Box(modifier.fillMaxWidth().heightIn(min = 200.dp), contentAlignment = Alignment.Center) {
      val message = if (failed) "failed" else "loading"
      Text(
        messages[message],
        Modifier.testTag("calmlens.pages.$message").semantics { liveRegion = LiveRegionMode.Polite },
        color = LocalCalmLensStyle.current.mutedColor(),
      )
    }
    return
  }
  val kept = PagePlace.kept(ownPages ?: pages, opened?.count)
  Pages(
    PageStripState(
      opened, kept, if (onPagesChange == null) emptyList() else PagePlace.left(kept, opened?.count), ownSelected ?: selected,
      Math.floorMod(rotate / 90, 4) * 90, label, disabled, messages,
      change = onPagesChange?.let { changed ->
        { next ->
          ownPages = next
          changed(next)
        }
      },
      select = {
        ownSelected = it
        onSelect(it)
      },
    ),
    modifier,
  )
}

/** What the row shows, and what its buttons do. */
private class PageStripState(
  val document: OpenPages?,
  val kept: List<PagePlace>,
  val left: List<PagePlace>,
  val selected: Int?,
  val rotate: Int,
  val label: String?,
  val disabled: Boolean,
  val messages: CalmLensMessages,
  val change: ((List<Int>) -> Unit)?,
  val select: (Int) -> Unit,
) {
  val canMove: Boolean get() = change != null && !disabled && kept.size > 1
}

private class PageButtons(val move: (from: Int, to: Int) -> Unit, val remove: (Int) -> Unit, val add: (Int) -> Unit)

/** How a finger drags a page. Places are in dp from the row's start. */
private class PageTouches(val handle: (x: Float, y: Float) -> Int?, val began: (Int, Float) -> Unit, val moved: (Float) -> Unit, val ended: (Boolean) -> Unit)

private class Held(val drag: PageDrag, val began: Float)

@Composable
private fun Pages(state: PageStripState, modifier: Modifier) {
  val messages = state.messages
  val kept = state.kept
  val list = rememberLazyListState()
  val density = LocalDensity.current.density
  val rightToLeft = LocalLayoutDirection.current == LayoutDirection.Rtl
  var announcement by remember { mutableStateOf("") }
  // A page to scroll to once it's in its place.
  var reveal by remember { mutableStateOf<Pair<String, Int>?>(null) }
  var held by remember { mutableStateOf<Held?>(null) }
  // Where the finger is in what is seen, from its start.
  var finger by remember { mutableFloatStateOf(0f) }
  var width by remember { mutableFloatStateOf(0f) }

  fun change(next: List<Int>, message: String) {
    // The row stays where it is, even when the page at its start is the one that goes.
    list.requestScrollToItem(list.firstVisibleItemIndex, list.firstVisibleItemScrollOffset)
    announcement = message
    state.change?.invoke(next)
  }

  fun move(from: Int, to: Int, reveals: Boolean) {
    if (state.disabled || from == to || from !in kept.indices || to !in kept.indices) return
    val next = PagePlace.moved(kept.map { it.page }, from, to)
    change(next, messages.format("moved", "page" to kept[from].page, "number" to to + 1, "total" to kept.size))
    if (reveals) reveal = PagePlace.kept(next, null)[to].id to to
  }

  val buttons = PageButtons(
    move = { from, to -> move(from, to, reveals = true) },
    remove = { index ->
      if (kept.size > 1) {
        change(kept.filterIndexed { at, _ -> at != index }.map { it.page }, messages.format("removed", "page" to kept[index].page))
      }
    },
    add = { page ->
      val (next, at) = PagePlace.added(kept.map { it.page }, page)
      change(next, messages.format("added", "page" to page))
      reveal = PagePlace.kept(next, null)[at].id to at
    },
  )
  LaunchedEffect(reveal, kept) {
    val (id, index) = reveal ?: return@LaunchedEffect
    if (kept.getOrNull(index)?.id != id) return@LaunchedEffect
    // Once the row is laid out as it is now.
    withFrameNanos {}
    reveal = null
    val layout = list.layoutInfo
    val item = layout.visibleItemsInfo.firstOrNull { it.index == index }
    if (item == null || item.offset < 0 || item.offset + item.size > layout.viewportEndOffset) list.animateScrollToItem(index)
  }

  fun scrolled(): Float = PageRow.scrolled(list.firstVisibleItemIndex, list.firstVisibleItemScrollOffset / density, kept.size)
  fun follow() {
    held?.let { held = Held(it.drag.movedTo(finger.coerceIn(0f, width) + scrolled(), it.began, kept.size), it.began) }
  }
  val touches by rememberUpdatedState(
    PageTouches(
      handle = { x, y -> if (state.canMove) PageRow.handleAt((if (rightToLeft) width - x else x) + scrolled(), y, kept.size) else null },
      began = { index, x ->
        finger = if (rightToLeft) width - x else x
        held = Held(PageDrag(index), finger + scrolled())
      },
      moved = { x ->
        finger = if (rightToLeft) width - x else x
        follow()
      },
      ended = { drops ->
        val drag = held?.drag
        held = null
        if (drops && drag != null) move(drag.from, drag.to, reveals = false)
      },
    ),
  )
  // The pages it knew are no longer the ones there are.
  LaunchedEffect(kept) { held = null }
  AutoScroll(held != null && PageDrag.speedAt(finger, width) != 0f, list, { PageDrag.speedAt(finger, width) * density }) { follow() }

  Box(
    modifier.fillMaxWidth().clipToBounds().testTag("calmlens.pages").semantics { contentDescription = state.label ?: messages["label"] }
      .pageTouches({ width = it }) { touches },
  ) {
    LazyRow(
      Modifier.fillMaxWidth().testTag("calmlens.pages.row"),
      list,
      PaddingValues(PageRow.PADDING.dp),
      horizontalArrangement = Arrangement.spacedBy(PageRow.GAP.dp),
    ) {
      itemsIndexed(kept, key = { _, place -> place.id }) { index, place ->
        PageItem(place, state, Modifier.animateItem().alpha(if (held?.drag?.from == index) 0f else 1f), corner = {
          if (state.change != null && kept.size > 1) CornerButton("remove", LocalCalmLensIcons.current.remove, place, state) { buttons.remove(index) }
        }) {
          if (state.change == null) PageNumber(place) else PageBar(place, index, state, buttons)
        }
      }
      if (state.left.isNotEmpty()) {
        item(key = "left") {
          Spacer(
            Modifier.padding(horizontal = PageRow.GAP.dp).width(1.dp).height((PageRow.SHEET + PageRow.BAR).dp)
              .background(LocalCalmLensStyle.current.borderColor()).testTag("calmlens.pages.leftOut").semantics {
                contentDescription = messages["leftOut"]
                heading()
              },
          )
        }
        itemsIndexed(state.left, key = { _, place -> "left:${place.page}" }) { _, place ->
          PageItem(place, state, Modifier.animateItem(), left = true, corner = {
            CornerButton("add", LocalCalmLensIcons.current.add, place, state) { buttons.add(place.page) }
          }) { PageNumber(place) }
        }
      }
    }
    held?.drag?.takeIf { it.from in kept.indices }?.let { drag -> DraggedPage(drag, state, scrolled(), buttons) }
    if (announcement.isNotEmpty()) Announcement(announcement)
  }
}

/** Scrolls the row while a page is held near an edge. */
@Composable
private fun AutoScroll(nearEdge: Boolean, list: LazyListState, speed: () -> Float, scrolled: () -> Unit) {
  val currentSpeed by rememberUpdatedState(speed)
  val currentScrolled by rememberUpdatedState(scrolled)
  LaunchedEffect(nearEdge) {
    if (!nearEdge) return@LaunchedEffect
    var last = withFrameNanos { it }
    while (true) {
      val now = withFrameNanos { it }
      val distance = currentSpeed() * (now - last) / 1_000_000_000
      last = now
      if (distance == 0f) continue
      if (list.scrollBy(distance) == 0f) break
      currentScrolled()
    }
  }
}

/** Takes a finger on a handle before the row's scroll does. It belongs to the row and not to a page, which isn't there once it has scrolled away. */
private fun Modifier.pageTouches(measured: (Float) -> Unit, touches: () -> PageTouches): Modifier = pointerInput(Unit) {
  awaitEachGesture {
    val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
    measured(size.width / density)
    val from = touches().handle(down.position.x / density, down.position.y / density) ?: return@awaitEachGesture
    down.consume()
    touches().began(from, down.position.x / density)
    var drops = false
    try {
      while (true) {
        val change = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == down.id } ?: break
        // One that is taken away, such as by the system, is consumed already.
        val taken = change.isConsumed
        change.consume()
        if (!change.pressed) {
          drops = !taken
          break
        }
        touches().moved(change.position.x / density)
      }
    } finally {
      touches().ended(drops)
    }
  }
}

@Composable
private fun DraggedPage(drag: PageDrag, state: PageStripState, scrolled: Float, buttons: PageButtons) {
  val style = LocalCalmLensStyle.current
  val place = state.kept[drag.from]
  val corner = RoundedCornerShape(style.cornerRadius() * 2 / 3)
  PageItem(
    place,
    state,
    Modifier.offset((PageRow.PADDING + PageRow.start(drag.from) + drag.distance - scrolled).dp, PageRow.PADDING.dp).scale(1.03f).shadow(12.dp, corner)
      .background(MaterialTheme.colorScheme.surface, corner).background(style.surfaceColor(), corner).clearAndSetSemantics {},
  ) { PageBar(place, drag.from, state, buttons) }
  drag.marker(state.kept.size)?.let {
    Spacer(
      Modifier.offset((PageRow.PADDING + it - scrolled).dp, PageRow.PADDING.dp).size(3.dp, PageRow.SHEET.dp).background(style.accentColor(), CircleShape)
        .testTag("calmlens.pages.marker"),
    )
  }
}

@Composable
private fun PageItem(
  place: PagePlace,
  state: PageStripState,
  modifier: Modifier,
  left: Boolean = false,
  corner: @Composable () -> Unit = {},
  bar: @Composable () -> Unit,
) {
  val style = LocalCalmLensStyle.current
  val chosen = place.page == state.selected
  val shape = RoundedCornerShape(style.cornerRadius() * 2 / 3)
  Box(modifier.width(PageRow.WIDTH.dp)) {
    Column {
      Box(
        Modifier.fillMaxWidth().height(PageRow.SHEET.dp).clip(shape).background(style.textColor().copy(alpha = 0.07f))
          .border(2.dp, if (chosen) style.accentColor() else Color.Transparent, shape)
          .clickable(enabled = !state.disabled, role = Role.Button) { state.select(place.page) }
          .semantics {
            contentDescription = state.messages.format("show", "page" to place.page)
            selected = chosen
          }
          .testTag("calmlens.pages.show.${place.page}"),
        contentAlignment = Alignment.Center,
      ) { PageSheet(state.document, place.page, if (left) 0 else state.rotate, Modifier.alpha(if (left) 0.55f else 1f)) }
      Box(Modifier.fillMaxWidth().height(PageRow.BAR.dp), contentAlignment = Alignment.Center) { bar() }
    }
    Box(Modifier.align(Alignment.TopEnd)) { corner() }
  }
}

/** One page, drawn once it's near what is seen. */
@Composable
private fun PageSheet(document: OpenPages?, page: Int, rotate: Int, modifier: Modifier) {
  val density = LocalDensity.current.density
  val sideways = rotate % 180 != 0
  var image by remember(document, page, sideways) { mutableStateOf(document?.known(page, sideways)) }
  LaunchedEffect(document, page, sideways) { if (image == null) image = document?.draw(page, sideways, density) }
  val drawn = image
  val shape = RoundedCornerShape(2.dp)
  val sheet = modifier.rotate(rotate.toFloat()).shadow(1.dp, shape).background(Color.White, shape).border(1.dp, Color.Black.copy(alpha = 0.12f), shape)
  // Until it's drawn, about the shape most pages are. One that can't be drawn still has its number.
  if (drawn == null) {
    Spacer(sheet.size(if (sideways) 144.dp else 102.dp, if (sideways) 102.dp else 144.dp))
  } else {
    val fit = min((if (sideways) PageRow.SHEET_TALL else PageRow.SHEET_WIDE) / drawn.width, (if (sideways) PageRow.SHEET_WIDE else PageRow.SHEET_TALL) / drawn.height)
    Image(drawn.asImageBitmap(), null, sheet.size((drawn.width * fit).dp, (drawn.height * fit).dp).clip(shape))
  }
}

@Composable
private fun PageNumber(place: PagePlace) {
  Text(
    "${place.page}",
    Modifier.clearAndSetSemantics {},
    color = LocalCalmLensStyle.current.textColor(),
    maxLines = 1,
    style = MaterialTheme.typography.bodyMedium,
  )
}

@Composable
private fun PageBar(place: PagePlace, index: Int, state: PageStripState, buttons: PageButtons) {
  val style = LocalCalmLensStyle.current
  val icons = LocalCalmLensIcons.current
  @Composable
  fun Step(message: String, icon: CalmLensIcon, to: Int) {
    val enabled = to in state.kept.indices && !state.disabled
    Box(
      Modifier.width(PageRow.STEP.dp).fillMaxHeight().clip(RoundedCornerShape(style.cornerRadius() * 2 / 3))
        .clickable(enabled = enabled, role = Role.Button) { buttons.move(index, to) }
        .semantics { contentDescription = state.messages.format(message, "page" to place.page) }
        .testTag("calmlens.pages.$message.${place.page}").alpha(if (enabled) 1f else 0.35f),
      contentAlignment = Alignment.Center,
    ) { IconView(icon, Modifier.size(20.dp), tint = style.textColor()) }
  }
  Row(Modifier.fillMaxSize(), verticalAlignment = Alignment.CenterVertically) {
    Step("earlier", icons.previousPage, index - 1)
    Row(Modifier.weight(1f), Arrangement.spacedBy(4.dp, Alignment.CenterHorizontally), Alignment.CenterVertically) {
      if (state.canMove) IconView(icons.grip, Modifier.size(14.dp), tint = style.mutedColor())
      PageNumber(place)
    }
    Step("later", icons.nextPage, index + 1)
  }
}

/** A round button on the page's corner. What takes a finger is larger than what is seen. */
@Composable
private fun CornerButton(message: String, icon: CalmLensIcon, place: PagePlace, state: PageStripState, onClick: () -> Unit) {
  val style = LocalCalmLensStyle.current
  Box(
    Modifier.size(48.dp).clip(CircleShape).clickable(enabled = !state.disabled, role = Role.Button, onClick = onClick)
      .semantics { contentDescription = state.messages.format(message, "page" to place.page) }
      .testTag("calmlens.pages.$message.${place.page}").alpha(if (state.disabled) 0.35f else 1f),
    contentAlignment = Alignment.Center,
  ) {
    Box(
      Modifier.size(30.dp).shadow(1.dp, CircleShape).background(MaterialTheme.colorScheme.surface, CircleShape)
        .background(style.surfaceColor(), CircleShape).border(1.dp, style.borderColor(), CircleShape),
      contentAlignment = Alignment.Center,
    ) { IconView(icon, Modifier.size(16.dp), tint = style.textColor()) }
  }
}

/** A page's place in the strip. One can be kept twice. */
internal data class PagePlace(val page: Int, val times: Int = 0) {
  val id: String get() = "$page:$times"

  companion object {
    /** The pages kept, each with an ID of its own: all there are, unless the app chose. */
    fun kept(pages: List<Int>?, count: Int?): List<PagePlace> {
      val seen = mutableMapOf<Int, Int>()
      return (pages ?: (1..(count ?: 0)).toList()).filter { it >= 1 && (count == null || it <= count) }.map { page ->
        val times = seen.getOrDefault(page, 0)
        seen[page] = times + 1
        PagePlace(page, times)
      }
    }

    fun left(kept: List<PagePlace>, count: Int?): List<PagePlace> {
      val used = kept.map { it.page }.toSet()
      return (1..(count ?: 0)).filter { it !in used }.map { PagePlace(it) }
    }

    fun moved(pages: List<Int>, from: Int, to: Int): List<Int> = pages.toMutableList().apply { add(to, removeAt(from)) }

    /** Back where it was, before the next page that is kept. */
    fun added(pages: List<Int>, page: Int): Pair<List<Int>, Int> {
      val at = pages.indexOfFirst { it > page }.let { if (it == -1) pages.size else it }
      return pages.toMutableList().apply { add(at, page) } to at
    }
  }
}

/** Where the row's pages are, in dp from its start. */
internal object PageRow {
  const val WIDTH = 128f
  const val GAP = 12f
  const val PADDING = 8f
  const val SHEET = 160f
  const val BAR = 48f
  const val STEP = 40f

  /** The most a page is drawn at. */
  const val SHEET_WIDE = 112f
  const val SHEET_TALL = 144f

  fun start(index: Int): Float = index * (WIDTH + GAP)

  /** How far the row has scrolled, from the first item seen. The line before those left out is narrower. */
  fun scrolled(first: Int, offset: Float, kept: Int): Float =
    (if (first <= kept) start(first) else start(first - 1) + 1 + 3 * GAP) + offset

  /** The page whose handle is at a point of the row, with its padding. */
  fun handleAt(x: Float, y: Float, count: Int): Int? {
    val across = x - PADDING
    val down = y - PADDING - SHEET
    if (across < 0 || down < 0 || down > BAR) return null
    val index = (across / (WIDTH + GAP)).toInt()
    val inside = across - start(index)
    return index.takeIf { it < count && inside >= STEP && inside <= WIDTH - STEP }
  }
}

/**
 * A page that is being dragged. The order changes once, when it's let go.
 *
 * @property to where it will go
 * @property distance how far it has gone from its place
 */
internal data class PageDrag(val from: Int, val to: Int = from, val distance: Float = 0f) {
  /** Follows a finger at [x], from the row's start with its padding. */
  fun movedTo(x: Float, began: Float, count: Int): PageDrag = copy(
    to = (0 until count).count { it != from && x - PageRow.PADDING > PageRow.start(it) + PageRow.WIDTH / 2 },
    distance = x - began,
  )

  /** The line beside the page it will go next to. */
  fun marker(count: Int): Float? {
    if (to == from) return null
    val next = if (to < from) to else to + 1
    return (if (next < count) PageRow.start(next) - 6 else PageRow.start(count - 1) + PageRow.WIDTH + 6) - 1.5f
  }

  companion object {
    /** How fast the row scrolls with a finger near an edge of what is seen, in dp a second. */
    fun speedAt(x: Float, width: Float): Float {
      val edge = min(56f, width / 3)
      if (edge <= 0) return 0f
      val past = if (x < edge) x - edge else if (x > width - edge) x - width + edge else 0f
      return (past / edge).coerceIn(-1f, 1f) * 900
    }
  }
}
