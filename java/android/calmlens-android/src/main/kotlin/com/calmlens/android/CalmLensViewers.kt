package com.calmlens.android

import android.graphics.Bitmap
import android.graphics.pdf.PdfRenderer
import android.os.ParcelFileDescriptor
import androidx.compose.foundation.Image
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Selectable, scrolling plain text. */
@Composable
public fun CalmLensTextViewer(text: String, modifier: Modifier = Modifier): Unit {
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
public fun CalmLensSpreadsheetViewer(text: String, modifier: Modifier = Modifier, pageSize: Int = 50): Unit {
  val sheets = remember(text) { readSheets(text) }
  var index by remember(text) { mutableIntStateOf(0) }
  val sheet = sheets.getOrNull(index) ?: return
  val columns = remember(sheet) { sheet.rows.flatMap { it.second.keys }.distinct()
    .sortedWith(compareBy({ it.substringBefore(" ").length }, { it })) }
  val size = pageSize.coerceAtLeast(1)
  var start by remember(text, index, size) { mutableIntStateOf(0) }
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
      TextButton(onClick = { start -= size }, enabled = start > 0) { Text("Previous rows") }
      TextButton(onClick = { start += size }, enabled = start + size < sheet.rows.size) { Text("Next rows") }
    }
  }
}

/** Downloads once per URL, then rasterises only the selected page at a bounded resolution. */
@Composable
public fun CalmLensDocumentViewer(url: String, modifier: Modifier = Modifier, initialPage: Int = 1,
  messages: CalmLensMessages = CalmLensMessages.uploader): Unit {
  val cache = LocalContext.current.cacheDir
  var file by remember(url) { mutableStateOf<File?>(null) }
  var failed by remember(url) { mutableStateOf(false) }
  var page by remember(url, initialPage) { mutableIntStateOf(initialPage.coerceAtLeast(1)) }
  var count by remember(url) { mutableIntStateOf(0) }
  var image by remember(url, page) { mutableStateOf<Bitmap?>(null) }
  DisposableEffect(url) { onDispose { file?.delete() } }
  LaunchedEffect(url) {
    var temporary: File? = null
    try {
      file = withContext(Dispatchers.IO) {
        val target = File.createTempFile("calmlens", ".pdf", cache)
        temporary = target
        val request = URL(url).openConnection() as HttpURLConnection
        try {
          request.connectTimeout = 15000
          request.readTimeout = 30000
          request.inputStream.use { input -> target.outputStream().use { input.copyTo(it) } }
        } finally { request.disconnect() }
        target
      }
    } catch (e: Exception) {
      temporary?.delete()
      if (e is kotlinx.coroutines.CancellationException) throw e
      failed = true
    }
  }
  LaunchedEffect(file, page) {
    val source = file ?: return@LaunchedEffect
    try {
      val result = withContext(Dispatchers.IO) {
        ParcelFileDescriptor.open(source, ParcelFileDescriptor.MODE_READ_ONLY).use { fd ->
          PdfRenderer(fd).use { pdf ->
            pdf.openPage(page.coerceIn(1, pdf.pageCount) - 1).use { current ->
              val scale = 1800f / maxOf(current.width, current.height)
              val bitmap = Bitmap.createBitmap((current.width * scale).toInt().coerceAtLeast(1),
                (current.height * scale).toInt().coerceAtLeast(1), Bitmap.Config.ARGB_8888)
              bitmap.eraseColor(android.graphics.Color.WHITE)
              current.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
              bitmap to pdf.pageCount
            }
          }
        }
      }
      count = result.second
      page = page.coerceAtMost(count)
      image = result.first
    } catch (e: Exception) {
      if (e is kotlinx.coroutines.CancellationException) throw e
      failed = true
    }
  }
  Column(modifier) {
    val bitmap = image
    when {
      failed -> Text(messages["unavailable"])
      bitmap == null -> CircularProgressIndicator()
      else -> Image(bitmap.asImageBitmap(), "Page $page", Modifier.fillMaxWidth().heightIn(max = 460.dp))
    }
    if (count > 1) Row {
      TextButton(onClick = { page-- }, enabled = page > 1) { Text("Previous page") }
      Text("$page / $count")
      TextButton(onClick = { page++ }, enabled = page < count) { Text("Next page") }
    }
  }
}
