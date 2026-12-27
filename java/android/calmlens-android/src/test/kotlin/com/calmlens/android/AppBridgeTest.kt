package com.calmlens.android

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import com.google.gson.Gson
import java.time.Instant
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

@OptIn(CalmLensBridgeApi::class)
class AppBridgeTest {
  @Test
  fun `reads every way a theme can write a colour`() {
    val style = AppBridge.style(
      AppBridge.parse(
        """{"accent":"#f00","text":"#00ff00","muted":"#0000ff80","border":"rgb(255, 0, 0)","surface":"rgba(0 0 255 / 0.5)","background":"transparent","danger":"nonsense","radius":12}""",
      ),
    )
    assertEquals(Color.Red, style.accent)
    assertEquals(Color.Green, style.text)
    assertEquals(Color(0x800000FF), style.muted)
    assertEquals(Color.Red, style.border)
    assertEquals(Color(0f, 0f, 1f, 0.5f), style.surface)
    assertEquals(Color.Transparent, style.background)
    assertNull(style.danger)
    assertEquals(12.dp, style.radius)
  }

  @Test
  fun `reads chat messages, and leaves out those without an ID`() {
    val items = AppBridge.chatItems(
      AppBridge.parse(
        """[{"id":"m1","mine":true,"text":"Hi","sentAt":1700000000000,"status":"failed","attachments":[{"type":"image","url":"https://example.com/a.png","width":40}],"reactions":[{"emoji":"👍","count":2,"mine":true}]},{"text":"No ID"}]""",
      ),
    )
    val item = items.single()
    assertEquals("m1", item.id)
    assertEquals(true, item.mine)
    assertEquals(Instant.ofEpochMilli(1_700_000_000_000), item.sentAt)
    assertEquals(ChatItemStatus.FAILED, item.status)
    assertEquals(ChatAttachment(ChatAttachment.Type.IMAGE, "https://example.com/a.png", width = 40), item.attachments.single())
    assertEquals(ChatReaction("👍", 2, true), item.reactions.single())
  }

  @Test
  fun `a fetched token takes the place of a fixed one`() {
    val options = AppBridge.parse("""{"token":"clct_fixed","maxFiles":2,"accept":["image/*"]}""")
    val fixed = AppBridge.composerOptions(options, emptyMap(), null)
    assertEquals("clct_fixed", fixed.token)
    assertEquals(2, fixed.maxFiles)
    assertEquals(listOf("image/*"), fixed.accept)
    assertNull(AppBridge.composerOptions(options, emptyMap()) { "clct_fresh" }.token)
  }

  @Test
  fun `reads back the crop it sent`() {
    val crop = CalmLensImageCrop(10.0, 20.0, 300.0, 200.0, 90, "h", CalmLensCropShape.CIRCLE)
    assertEquals(crop, AppBridge.imageCrop(Gson().toJsonTree(AppBridge.crop(crop))))
    assertNull(AppBridge.imageCrop(AppBridge.parse("""{"x":10,"y":20}""")))
  }

  @Test
  fun `takes a range only with both ends in order`() {
    assertEquals(1.0..9.0, AppBridge.timelineRange(1.0, 9.0))
    assertNull(AppBridge.timelineRange(9.0, 1.0))
    assertNull(AppBridge.timelineRange(1.0, null))
  }
}
