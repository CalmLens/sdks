package com.calmlens.android

import android.graphics.Bitmap
import androidx.compose.foundation.layout.width
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollToIndex
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PageStripTest {
  @get:Rule val compose = createComposeRule()

  private class Pages(override val count: Int) : OpenPages {
    val drawn = mutableListOf<Int>()
    override fun known(page: Int, sideways: Boolean): Bitmap? = null
    override suspend fun draw(page: Int, sideways: Boolean, density: Float): Bitmap {
      drawn += page
      return Bitmap.createBitmap(59, 84, Bitmap.Config.ARGB_8888)
    }
    override fun close() {}
  }

  private var pages by mutableStateOf<List<Int>?>(null)
  private var changes = 0
  private val selected = mutableListOf<Int>()

  private fun show(document: OpenPages, disabled: Boolean = false, changes: Boolean = true) {
    val changed: ((List<Int>) -> Unit)? = if (changes) { next -> pages = next; this.changes += 1 } else null
    compose.setContent {
      PageStrip(document, { document }, Modifier.width(320.dp), pages, 1, 0, null, disabled, CalmLensMessages.pages, changed) { selected += it }
    }
  }

  private fun press(id: String) {
    compose.onNodeWithTag("calmlens.pages.$id").performClick()
    compose.waitForIdle()
  }

  @Test
  fun picksAPageAndDrawsOnlyThoseNearby() {
    val document = Pages(50)
    show(document, changes = false)
    compose.onNodeWithTag("calmlens.pages.show.2").assertContentDescriptionEquals("Show page 2").performClick().assertIsSelected()
    assertEquals(listOf(2), selected)
    // Without anywhere to send a change, pages can only be picked.
    compose.onNodeWithTag("calmlens.pages.remove.2").assertDoesNotExist()
    compose.onNodeWithTag("calmlens.pages.later.1").assertDoesNotExist()
    assertTrue(document.drawn.size < 10)
  }

  @Test
  fun movesPagesLeavesThemOutAndAddsThemBack() {
    show(Pages(4))
    press("later.1")
    assertEquals(listOf(2, 1, 3, 4), pages)
    compose.onNode(hasContentDescription("Page 1 is now 2 of 4")).assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.LiveRegion))
    compose.onNodeWithTag("calmlens.pages.row").performScrollToIndex(2)
    press("remove.3")
    assertEquals(listOf(2, 1, 4), pages)
    compose.onNodeWithTag("calmlens.pages.row").performScrollToIndex(4)
    compose.onNodeWithTag("calmlens.pages.leftOut").assertContentDescriptionEquals("Left out")
    press("add.3")
    assertEquals(listOf(2, 1, 3, 4), pages)
    compose.onNodeWithTag("calmlens.pages.leftOut").assertDoesNotExist()
    assertEquals(3, changes)
  }

  @Test
  fun keepsAtLeastOnePage() {
    pages = listOf(2, 9)
    show(Pages(3))
    compose.onNodeWithTag("calmlens.pages.show.2").assertExists()
    compose.onNodeWithTag("calmlens.pages.show.9").assertDoesNotExist()
    compose.onNodeWithTag("calmlens.pages.remove.2").assertDoesNotExist()
    compose.onNodeWithTag("calmlens.pages.earlier.2").assertIsNotEnabled()
    assertEquals(listOf("3:0", "3:1"), PagePlace.kept(listOf(3, 3), 3).map { it.id })
    assertEquals(listOf(1, 2, 3), PagePlace.added(listOf(1, 2), 3).first)
  }

  @Test
  fun aDragChangesTheOrderOnceWhenItsLetGo() {
    show(Pages(4))
    val strip = compose.onNodeWithTag("calmlens.pages")
    strip.performTouchInput {
      down(Offset(72.dp.toPx(), 190.dp.toPx()))
      moveTo(Offset(150.dp.toPx(), 190.dp.toPx()))
      moveTo(Offset(230.dp.toPx(), 190.dp.toPx()))
    }
    compose.onNodeWithTag("calmlens.pages.marker").assertExists()
    assertNull(pages)
    strip.performTouchInput { up() }
    compose.waitForIdle()
    assertEquals(listOf(2, 1, 3, 4), pages)
    assertEquals(1, changes)
    compose.onNodeWithTag("calmlens.pages.marker").assertDoesNotExist()
    // Cancelled, it stays as it was.
    strip.performTouchInput {
      down(Offset(72.dp.toPx(), 190.dp.toPx()))
      moveTo(Offset(230.dp.toPx(), 190.dp.toPx()))
      cancel()
    }
    compose.waitForIdle()
    assertEquals(1, changes)
  }

  @Test
  fun doesNothingWhileDisabled() {
    show(Pages(2), disabled = true)
    compose.onNodeWithTag("calmlens.pages.later.1").assertIsNotEnabled()
    compose.onNodeWithTag("calmlens.pages.show.1").assertIsNotEnabled()
    compose.onNodeWithTag("calmlens.pages").performTouchInput {
      down(Offset(72.dp.toPx(), 190.dp.toPx()))
      moveTo(Offset(230.dp.toPx(), 190.dp.toPx()))
      up()
    }
    compose.waitForIdle()
    assertEquals(0, changes)
  }

  @Test
  fun saysWhenThePdfCannotBeOpened() {
    compose.setContent { CalmLensPageStrip("javascript:alert(1)") }
    compose.waitForIdle()
    compose.onNodeWithTag("calmlens.pages.failed").assertTextEquals("These pages can't be shown.")
  }

  @Test
  fun handlesMarkersAndEdgesAreWhereTheyLook() {
    // The middles are at 72, 212, 352 and 492.
    assertEquals(PageDrag(0, 0, 120f), PageDrag(0).movedTo(200f, 80f, 4))
    assertNull(PageDrag(0).marker(4))
    assertEquals(280 - 7.5f, PageDrag(0).movedTo(220f, 80f, 4).marker(4))
    assertEquals(420 + 128 + 4.5f, PageDrag(0).movedTo(600f, 80f, 4).marker(4))
    assertEquals(-7.5f, PageDrag(3).movedTo(10f, 500f, 4).marker(4))
    assertEquals(0, PageRow.handleAt(72f, 180f, 2))
    assertEquals(1, PageRow.handleAt(212f, 180f, 2))
    assertNull(PageRow.handleAt(352f, 180f, 2))
    assertNull(PageRow.handleAt(20f, 180f, 2))
    assertNull(PageRow.handleAt(72f, 40f, 2))
    // Three pages, the line with its room, and one that is left out.
    assertEquals(PageRow.start(3), PageRow.scrolled(3, 0f, 3))
    assertEquals(PageRow.start(3) + 37, PageRow.scrolled(4, 0f, 3))
    assertEquals(0f, PageDrag.speedAt(200f, 400f))
    assertEquals(-900f, PageDrag.speedAt(0f, 400f))
    assertEquals(450f, PageDrag.speedAt(372f, 400f))
  }
}
