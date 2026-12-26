package com.calmlens.android

import com.calmlens.app.CalmLensAppClient
import com.calmlens.app.CalmLensCommentsClient
import com.calmlens.app.CalmLensPickerClient
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class WidgetContractTest {
  private fun read(name: String): JsonObject =
    WidgetContractTest::class.java.classLoader!!.getResourceAsStream(name)!!.reader().use {
      JsonParser.parseReader(it).asJsonObject
    }

  @Test fun shipsAllMessageDomainsWithoutWebOnlyCopy() {
    val contract = read("widget-contract.json")
    val messages = read("ui-messages.json")
    assertEquals(20, contract.getAsJsonArray("widgets").size())
    assertEquals(3, contract.getAsJsonArray("appClients").size())

    val forbidden = Regex("""\b(this site|on this site|from this page|click to|drag and drop)\b""", RegexOption.IGNORE_CASE)
    for (domain in listOf("comments", "reviews", "uploader", "composer", "viewer", "chat", "report", "photos", "queue", "pages")) {
      val map = messages.getAsJsonObject(domain)
      assertNotNull(map)
      assertTrue(map.size() > 0)
      for ((key, value) in map.entrySet()) {
        val text = value.asString
        assertNull("Domain $domain.$key contains web-only copy: $text", forbidden.find(text))
      }
    }

    assertFalse(CalmLensMessages.comments["post"].isEmpty())
    assertFalse(CalmLensMessages.reviews["writeReview"].isEmpty())
    assertFalse(CalmLensMessages.uploader["chooseFile"].isEmpty())
    assertFalse(CalmLensMessages.composer["placeholder"].isEmpty())
    assertFalse(CalmLensMessages.composer["submitting"].isEmpty())
    assertFalse(CalmLensMessages.composer["submitFailed"].isEmpty())
    assertFalse(CalmLensMessages.viewer["videoLabel"].isEmpty())
    assertFalse(CalmLensMessages.viewer["audioLabel"].isEmpty())
    assertFalse(CalmLensMessages.viewer["previousRows"].isEmpty())
    assertFalse(CalmLensMessages.viewer["nextRows"].isEmpty())
    assertFalse(CalmLensMessages.viewer["documentFailed"].isEmpty())
    assertTrue(CalmLensMessages.chat.has("sendFailed"))
    assertTrue(CalmLensMessages.report.has("reasonRequired"))
    assertTrue(CalmLensMessages.photos.has("saveFailed"))
    assertTrue(CalmLensMessages.queue.has("decideFailed"))
  }

  @Test fun composeWidgetsAndAppClientsExposeContractMethods() {
    val contract = read("widget-contract.json")
    val widgets = contract.getAsJsonArray("widgets")
    val spreadsheet = widgets.first { it.asJsonObject.get("name").asString == "CalmLensSpreadsheet" }.asJsonObject
    assertEquals(100, spreadsheet.getAsJsonObject("props").getAsJsonObject("pageSize").get("default").asInt)

    val viewMethodNames = listOf(
      "com.calmlens.android.CalmLensCommentsKt",
      "com.calmlens.android.CalmLensReviewsKt",
      "com.calmlens.android.CalmLensUploaderKt",
      "com.calmlens.android.CalmLensAssetKt",
      "com.calmlens.android.CalmLensMediaKt",
      "com.calmlens.android.CalmLensTimelineKt",
      "com.calmlens.android.CalmLensCropperKt",
      "com.calmlens.android.CalmLensPageStripKt",
      "com.calmlens.android.CalmLensMediaPickerKt",
      "com.calmlens.android.CalmLensComposerKt",
      "com.calmlens.android.CalmLensViewersKt",
      "com.calmlens.android.CalmLensChatKt",
      "com.calmlens.android.CalmLensReportDialogKt",
      "com.calmlens.android.CalmLensPhotoEditorKt",
      "com.calmlens.android.CalmLensReviewQueueKt",
    ).flatMap { Class.forName(it).declaredMethods.map { m -> m.name } }.toSet()

    for (widget in widgets) {
      val name = widget.asJsonObject.get("name").asString
      assertTrue("Missing composable $name", name in viewMethodNames)
    }
    for (name in listOf("CalmLensTextViewer", "CalmLensSpreadsheetViewer", "CalmLensDocumentViewer")) {
      assertTrue("Missing earlier name $name", name in viewMethodNames)
    }

    val clientClasses = mapOf(
      "CalmLensAppClient" to CalmLensAppClient::class.java,
      "CalmLensCommentsClient" to CalmLensCommentsClient::class.java,
      "CalmLensPickerClient" to CalmLensPickerClient::class.java,
    )
    for (client in contract.getAsJsonArray("appClients")) {
      val spec = client.asJsonObject
      val clazz = clientClasses[spec.get("name").asString]!!
      val methodNames = clazz.methods.map { it.name }.toSet()
      for (methodName in spec.getAsJsonObject("methods").keySet()) {
        assertTrue("Missing method $methodName on ${clazz.simpleName}", methodName in methodNames)
      }
    }
  }
}
