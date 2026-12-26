package com.calmlens.android

import android.graphics.Bitmap
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.compose.foundation.Image
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectTransformGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext

/** Selectable, scrolling plain text. */
@Composable
public fun CalmLensText(text: String, modifier: Modifier = Modifier): Unit {
  SelectionContainer(modifier.heightIn(max = 440.dp).verticalScroll(rememberScrollState()).padding(12.dp)) {
    Text(text, color = LocalCalmLensStyle.current.textColor())
  }
}

internal data class ExtractedSheet(val name: String, val rows: MutableList<Pair<String, Map<String, String>>> = mutableListOf(),
  val notes: MutableList<String> = mutableListOf())

internal fun readSheets(text: String): List<ExtractedSheet> {
  val sheets = mutableListOf<ExtractedSheet>()
  val separator = Regex(" \\| (?=[A-Z]{1,3}(?: \\(hidden\\))?=)")
  for (line in text.lineSequence().filter { it.isNotEmpty() }) {
    if (line.startsWith("# Sheet ")) {
      sheets.add(ExtractedSheet(line.removePrefix("# Sheet ").removeSurrounding("\"")))
      continue
    }
    if (sheets.isEmpty()) sheets.add(ExtractedSheet("1"))
    if (line.startsWith("Row ") && ": " in line) {
      val cells = line.substringAfter(": ").split(separator).associate { it.substringBefore("=") to it.substringAfter("=") }
      sheets.last().rows.add(line.substringBefore(": ").removePrefix("Row ") to cells)
    } else sheets.last().notes.add(line)
  }
  return sheets
}

/** The sheets, rows and notes from a spreadsheet's extracted text. */
@Composable
public fun CalmLensSpreadsheet(
  text: String,
  modifier: Modifier = Modifier,
  pageSize: Int = 100,
  messages: CalmLensMessages = CalmLensMessages.viewer,
): Unit {
  val sheets = remember(text) { readSheets(text) }
  var index by remember(text) { mutableIntStateOf(0) }
  val sheet = sheets.getOrNull(index) ?: return
  val columns = remember(sheet) { sheet.rows.flatMap { it.second.keys }.distinct()
    .sortedWith(compareBy({ it.substringBefore(" ").length }, { it })) }
  val size = pageSize.coerceAtLeast(1)
  var start by remember(text, index, size) { mutableIntStateOf(0) }
  val previousLabel = messages["previousRows"]
  val nextLabel = messages["nextRows"]
  Column(modifier.heightIn(max = 440.dp)) {
    if (sheets.size > 1) Row(Modifier.horizontalScroll(rememberScrollState())) {
      sheets.forEachIndexed { i, item ->
        TextButton(onClick = { index = i }, enabled = i != index) { Text(item.name) }
      }
    }
    SelectionContainer(Modifier.weight(1f, fill = false)) {
      Column(Modifier.horizontalScroll(rememberScrollState()).verticalScroll(rememberScrollState())) {
        Row {
          Text("#", Modifier.width(60.dp))
          columns.forEach { Text(it, Modifier.width(140.dp)) }
        }
        for ((number, cells) in sheet.rows.drop(start).take(size)) Row {
          Text(number, Modifier.width(60.dp))
          columns.forEach { Text(cells[it].orEmpty(), Modifier.width(140.dp).padding(4.dp)) }
        }
        sheet.notes.forEach { Text(it) }
      }
    }
    if (sheet.rows.size > size) Row {
      TextButton(onClick = { start -= size }, enabled = start > 0) { Text(previousLabel) }
      TextButton(onClick = { start += size }, enabled = start + size < sheet.rows.size) { Text(nextLabel) }
    }
  }
}

internal class OpenPdfHolder(val fd: ParcelFileDescriptor, val renderer: PdfRenderer) {
  val mutex = Mutex()

  fun close() {
    runCatching { renderer.close() }
    runCatching { fd.close() }
  }

  /** A page, from 1, drawn on white at the scale its size asks for. */
  suspend fun draw(page: Int, scale: (width: Int, height: Int) -> Float): Bitmap = mutex.withLock {
    withContext(Dispatchers.IO) {
      renderer.openPage(page - 1).use { current ->
        val size = scale(current.width, current.height)
        val bitmap = Bitmap.createBitmap(
          (current.width * size).toInt().coerceAtLeast(1),
          (current.height * size).toInt().coerceAtLeast(1),
          Bitmap.Config.ARGB_8888,
        )
        bitmap.eraseColor(android.graphics.Color.WHITE)
        current.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
        bitmap
      }
    }
  }
}

/** Opens a PDF, and closes [fd] with it. */
internal suspend fun openPdf(fd: ParcelFileDescriptor): OpenPdfHolder = withContext(Dispatchers.IO) {
  try {
    OpenPdfHolder(fd, PdfRenderer(fd))
  } catch (e: Exception) {
    runCatching { fd.close() }
    throw e
  }
}

/** Downloads a PDF to a temporary file, as only a file can be opened. */
internal suspend fun downloadPdf(url: String, cache: File): File = withContext(Dispatchers.IO) {
  val target = File.createTempFile("calmlens", ".pdf", cache)
  try {
    val request = URL(url).openConnection() as HttpURLConnection
    try {
      request.connectTimeout = 15000
      request.readTimeout = 30000
      request.inputStream.use { input -> target.outputStream().use { input.copyTo(it) } }
    } finally { request.disconnect() }
    ensureActive()
    target
  } catch (e: Exception) {
    target.delete()
    throw e
  }
}

/** Downloads once per URL, keeps [PdfRenderer] open across page flips, and supports pinch-zoom and pan. */
@Composable
public fun CalmLensDocument(
  url: String,
  modifier: Modifier = Modifier,
  initialPage: Int = 1,
  messages: CalmLensMessages = CalmLensMessages.viewer,
): Unit {
  val cache = LocalContext.current.cacheDir
  var file by remember(url) { mutableStateOf<File?>(null) }
  var holder by remember(url) { mutableStateOf<OpenPdfHolder?>(null) }
  var failed by remember(url) { mutableStateOf(false) }
  var page by remember(url, initialPage) { mutableIntStateOf(initialPage.coerceAtLeast(1)) }
  var count by remember(url) { mutableIntStateOf(0) }
  var image by remember(url, page) { mutableStateOf<Bitmap?>(null) }
  var scale by remember(url, page) { mutableFloatStateOf(1f) }
  var offset by remember(url, page) { mutableStateOf(Offset.Zero) }

  DisposableEffect(url) {
    onDispose {
      holder?.close()
      holder = null
      file?.delete()
    }
  }

  LaunchedEffect(url) {
    try {
      file = downloadPdf(url, cache)
    } catch (e: Exception) {
      if (e is kotlinx.coroutines.CancellationException) throw e
      failed = true
    }
  }

  LaunchedEffect(file) {
    val source = file ?: return@LaunchedEffect
    try {
      val opened = openPdf(withContext(Dispatchers.IO) { ParcelFileDescriptor.open(source, ParcelFileDescriptor.MODE_READ_ONLY) })
      holder?.close()
      holder = opened
      count = opened.renderer.pageCount
      page = page.coerceIn(1, count.coerceAtLeast(1))
    } catch (e: Exception) {
      if (e is kotlinx.coroutines.CancellationException) throw e
      failed = true
    }
  }

  LaunchedEffect(holder, page) {
    val opened = holder ?: return@LaunchedEffect
    try {
      image = opened.draw(page.coerceIn(1, opened.renderer.pageCount)) { width, height -> 1800f / maxOf(width, height) }
    } catch (e: Exception) {
      if (e is kotlinx.coroutines.CancellationException) throw e
      failed = true
    }
  }

  val previousLabel = messages["previousPage"]
  val nextLabel = messages["nextPage"]
  val pageLabel = messages.format("pageStatus", "page" to page, "count" to maxOf(1, count))

  Column(modifier) {
    val bitmap = image
    when {
      failed -> Text(messages["documentFailed"])
      bitmap == null -> CircularProgressIndicator()
      else -> Box(
        Modifier
          .fillMaxWidth()
          .heightIn(max = 460.dp)
          .clipToBounds()
          .pointerInput(url, page) {
            detectTransformGestures { _, pan, zoom, _ ->
              val nextScale = (scale * zoom).coerceIn(1f, 4f)
              scale = nextScale
              offset = if (nextScale > 1f) offset + pan else Offset.Zero
            }
          }
          .pointerInput(url, page) {
            detectTapGestures(onDoubleTap = {
              if (scale > 1f) {
                scale = 1f
                offset = Offset.Zero
              } else {
                scale = 2f
              }
            })
          },
      ) {
        Image(
          bitmap.asImageBitmap(),
          pageLabel,
          Modifier
            .fillMaxWidth()
            .graphicsLayer {
              scaleX = scale
              scaleY = scale
              translationX = offset.x
              translationY = offset.y
            },
        )
      }
    }
    if (count > 1) Row {
      TextButton(onClick = { page-- }, enabled = page > 1) { Text(previousLabel) }
      Text("$page / $count")
      TextButton(onClick = { page++ }, enabled = page < count) { Text(nextLabel) }
    }
  }
}

/** The earlier name of [CalmLensText]. */
@Deprecated("Renamed to CalmLensText.", ReplaceWith("CalmLensText(text, modifier)", "com.calmlens.android.CalmLensText"))
@Composable
public fun CalmLensTextViewer(text: String, modifier: Modifier = Modifier): Unit = CalmLensText(text, modifier)

/** The earlier name of [CalmLensSpreadsheet]. */
@Deprecated(
  "Renamed to CalmLensSpreadsheet.",
  ReplaceWith("CalmLensSpreadsheet(text, modifier, pageSize, messages)", "com.calmlens.android.CalmLensSpreadsheet"),
)
@Composable
public fun CalmLensSpreadsheetViewer(
  text: String,
  modifier: Modifier = Modifier,
  pageSize: Int = 100,
  messages: CalmLensMessages = CalmLensMessages.viewer,
): Unit = CalmLensSpreadsheet(text, modifier, pageSize, messages)

/** The earlier name of [CalmLensDocument]. */
@Deprecated(
  "Renamed to CalmLensDocument.",
  ReplaceWith("CalmLensDocument(url, modifier, initialPage, messages)", "com.calmlens.android.CalmLensDocument"),
)
@Composable
public fun CalmLensDocumentViewer(
  url: String,
  modifier: Modifier = Modifier,
  initialPage: Int = 1,
  messages: CalmLensMessages = CalmLensMessages.viewer,
): Unit = CalmLensDocument(url, modifier, initialPage, messages)
