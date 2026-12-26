package com.calmlens.android

import android.graphics.Bitmap
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.width
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipe
import androidx.compose.ui.test.pinch
import androidx.compose.ui.unit.dp
import com.calmlens.models.ImageRadius
import com.calmlens.models.ImageTransformOptions
import com.calmlens.models.Trim
import com.calmlens.models.TrimEdges
import java.io.ByteArrayOutputStream
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class CropperTest {
  @get:Rule val compose = createComposeRule()
  private val image = CalmLensImageSize(400, 300)
  private val source = "https://cdn.example.com/photo.jpg"

  /** One dp to a pixel. */
  private fun state(
    image: CalmLensImageSize = this.image,
    aspectRatio: Double? = null,
    shapes: List<CalmLensCropShape> = emptyList(),
    crop: CalmLensImageCrop? = null,
  ) = CropState(image, CropChoice.all(shapes, aspectRatio, CalmLensMessages.uploader, image)).fit(image.width + 40, image.height + 40).set(crop)

  private fun crop(x: Int, y: Int, width: Int, height: Int, rotate: Int = 0, flip: String? = null) =
    CalmLensImageCrop(x.toDouble(), y.toDouble(), width.toDouble(), height.toDouble(), rotate, flip)

  @Test
  fun makesATransformOfACrop() {
    assertEquals(
      ImageTransformOptions().trim(Trim.edges(TrimEdges().left(10.0).top(20.0).width(300.0).height(200.0))),
      cropTransform(crop(10, 20, 300, 200)),
    )
    assertEquals(
      ImageTransformOptions().trim(Trim.edges(TrimEdges().left(0.0).top(0.0).width(90.0).height(90.0))).rotate(270).flip("h").radius(ImageRadius.max()),
      cropTransform(crop(0, 0, 90, 90, 270, "h").copy(shape = CalmLensCropShape.CIRCLE)),
    )
  }

  @Test
  fun aCropOfATurnedImageComesBackTheSame() {
    for (rotate in listOf(0, 90, 180, 270)) {
      for (flip in listOf(null, "h")) {
        val crop = crop(10, 20, 100, 60, rotate, flip)
        val (area, _, turn) = CropArea.of(crop, image)
        assertEquals(crop, area.toCrop(image, turn, CalmLensCropShape.RECTANGLE))
        assertEquals(crop, state(crop = crop).crop)
      }
    }
  }

  @Test
  fun movesResizesTurnsAndResets() {
    val state = state()
    assertTrue(state.isUnchanged)
    val smaller = state.grow(-1, 0)
    assertEquals(crop(0, 0, 392, 300), smaller.crop)
    assertEquals(crop(0, 0, 392, 300, 90), smaller.rotated().crop)
    assertEquals(crop(0, 0, 392, 300, 270, "h"), smaller.rotated().mirrored().crop)
    assertEquals(crop(0, 0, 400, 300), smaller.rotated().mirrored().reset().crop)
    assertTrue(smaller.rotated().reset().isUnchanged)
    // The full size of a smaller copy.
    assertEquals(crop(1080, 500, 800, 600), state(CalmLensImageSize(4000, 3000), crop = crop(1000, 500, 800, 600)).step(1, 0).crop)
  }

  @Test
  fun dragsCornersEdgesAndTheSelection() {
    val state = state(crop = crop(100, 100, 200, 100))
    assertEquals(CropArea(120.0, 120.0, 200.0, 100.0), state.selection)
    assertEquals(CropDrag.Resize(CropHandle.NW), state.dragFrom(CropPoint(118.0, 118.0)))
    assertEquals(CropDrag.Resize(CropHandle.E), state.dragFrom(CropPoint(322.0, 170.0)))
    assertEquals(CropDrag.Move, state.dragFrom(CropPoint(220.0, 170.0)))
    // Nothing to do outside, until it's zoomed.
    assertNull(state.dragFrom(CropPoint(40.0, 40.0)))
    assertEquals(CropDrag.Pan, state().zoomed(3.0).dragFrom(CropPoint(200.0, 150.0)))
    assertEquals(crop(70, 110, 230, 90), state.dragged(CropDrag.Resize(CropHandle.NW), -30.0, 10.0).crop)
    assertEquals(crop(100, 100, 300, 100), state.dragged(CropDrag.Resize(CropHandle.E), 500.0, 50.0).crop)
    assertEquals(crop(0, 120, 200, 100), state.dragged(CropDrag.Move, -500.0, 20.0).crop)
    // It never gets too small to pick up again.
    assertEquals(crop(100, 100, 15, 15), state.dragged(CropDrag.Resize(CropHandle.SE), -500.0, -500.0).crop)
  }

  @Test
  fun keepsARatioAndTheShapeThatFits() {
    val state = state(aspectRatio = 2.0)
    assertEquals(crop(0, 50, 400, 200), state.crop)
    assertEquals(crop(0, 50, 300, 150), state.dragged(CropDrag.Resize(CropHandle.SE), -100.0, -100.0).crop)
    assertEquals(CropArea(0.0, 125.0, 300.0, 150.0), state.rotated().area)

    val messages = CalmLensMessages.uploader
    assertEquals(listOf("Free", "Square", "4:3", "16:9"), CropChoice.all(emptyList(), null, messages, image).map { it.label })
    assertEquals(listOf("Free", "Square", "3:4", "9:16"), CropChoice.all(emptyList(), null, messages, CalmLensImageSize(3, 4)).map { it.label })
    val shapes = state(shapes = CalmLensCropShape.entries)
    assertEquals(CalmLensCropShape.CIRCLE, shapes.set(crop(0, 0, 90, 90).copy(shape = CalmLensCropShape.CIRCLE)).choice.shape)
    assertNull(shapes.set(crop(0, 0, 90, 90)).choice.ratio)
    assertEquals(1.0, shapes.start(shapes.choices[1]).set(crop(5, 0, 90, 90)).choice.ratio!!, 0.0)
  }

  @Test
  fun zoomsAboutTheFingers() {
    assertEquals(5.0, state().zoomed(9.0).zoom, 0.0)
    assertEquals(crop(0, 0, 400, 300), state().zoomed(9.0).crop)
    val from = CropPoint(120.0, 120.0)
    val to = CropPoint(130.0, 120.0)
    val pinched = state().pinched(2.0, from, to)
    assertEquals(2.0, pinched.zoom, 0.0)
    assertEquals(state().pointAt(from).x, pinched.pointAt(to).x, 0.001)
    assertEquals(state().pointAt(from).y, pinched.pointAt(to).y, 0.001)
  }

  @Test
  fun readsTheSizeOfAnImage() {
    val bytes = ByteArrayOutputStream().also { Bitmap.createBitmap(60, 40, Bitmap.Config.ARGB_8888).compress(Bitmap.CompressFormat.PNG, 100, it) }
    assertEquals(60 to 40, HttpImageLoader.sizeOf(bytes.toByteArray())!!.let { it.width to it.height })
  }

  private fun show(value: () -> CalmLensImageCrop? = { null }, disabled: Boolean = false, onChange: (CalmLensImageCrop) -> Unit) {
    compose.setContent {
      CompositionLocalProvider(LocalCalmLensImageLoader provides CalmLensImageLoader { Bitmap.createBitmap(400, 300, Bitmap.Config.ARGB_8888).asImageBitmap() }) {
        CalmLensCropper(source, Modifier.width(300.dp), image, value(), disabled = disabled, onChange = onChange)
      }
    }
  }

  @Test
  fun itsControlsAndActionsGiveTheCrop() {
    val crops = mutableListOf<CalmLensImageCrop>()
    show { crops += it }
    val area = compose.onNodeWithTag("calmlens.cropper.area").assertContentDescriptionEquals("Selected area")
      .assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "400 by 300, 0 from the left, 0 from the top"))
    compose.runOnIdle { assertEquals(emptyList<Any>(), crops) }
    val act = { name: String ->
      val actions = area.fetchSemanticsNode().config[SemanticsActions.CustomActions]
      compose.runOnUiThread { actions.first { it.label == name }.action() }
      compose.waitForIdle()
    }
    act("Make narrower")
    assertEquals(crop(0, 0, 392, 300), crops.last())
    act("Move right")
    assertEquals(crop(8, 0, 392, 300), crops.last())
    compose.onNodeWithTag("calmlens.cropper.rotate").assertContentDescriptionEquals("Rotate").performClick()
    compose.onNodeWithTag("calmlens.cropper.mirror").performClick()
    compose.runOnIdle { assertEquals(crop(8, 0, 392, 300, 270, "h"), crops.last()) }
    compose.onNodeWithTag("calmlens.cropper.reset").performClick()
    compose.runOnIdle { assertEquals(crop(0, 0, 400, 300), crops.last()) }
    compose.onNodeWithTag("calmlens.cropper.reset").assertDoesNotExist()
    compose.onNodeWithTag("calmlens.cropper.shape.1").performClick().assertIsSelected()
    compose.runOnIdle { assertEquals(crop(50, 0, 300, 300), crops.last()) }
    compose.onNodeWithTag("calmlens.cropper.zoomOut").assertIsNotEnabled()
    compose.onNodeWithTag("calmlens.cropper.zoomIn").performClick()
    compose.onNodeWithTag("calmlens.cropper.zoom").assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "125%"))
  }

  @Test
  fun draggingAHandleResizesAndPinchingZooms() {
    var value by mutableStateOf<CalmLensImageCrop?>(null)
    show({ value }) { value = it }
    val frame = compose.onNodeWithTag("calmlens.cropper.frame")
    // The image is 260 by 195 in a frame of 300 by 360: its right edge is at 280, 277.5.
    frame.performTouchInput { swipe(Offset(280.dp.toPx(), 277.5f.dp.toPx()), Offset(150.dp.toPx(), 180.dp.toPx()), 100) }
    compose.runOnIdle {
      assertEquals(200.0, value!!.width, 1.0)
      assertEquals(150.0, value!!.height, 1.0)
    }
    frame.performTouchInput { swipe(Offset(85.dp.toPx(), 131.dp.toPx()), Offset(150.dp.toPx(), 131.dp.toPx()), 100) }
    compose.runOnIdle {
      assertEquals(100.0, value!!.x, 1.0)
      assertEquals(200.0, value!!.width, 1.0)
    }
    val before = value
    frame.performTouchInput {
      pinch(Offset(140.dp.toPx(), 330.dp.toPx()), Offset(90.dp.toPx(), 330.dp.toPx()), Offset(160.dp.toPx(), 330.dp.toPx()), Offset(210.dp.toPx(), 330.dp.toPx()), 100)
    }
    compose.onNodeWithTag("calmlens.cropper.zoomOut").assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.Disabled))
    compose.runOnIdle { assertEquals(before, value) }
    // The app's own crop shows, and isn't reported back.
    compose.runOnIdle { value = crop(20, 30, 40, 50) }
    compose.onNodeWithTag("calmlens.cropper.area")
      .assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, "40 by 50, 20 from the left, 30 from the top"))
  }

  @Test
  fun doesNothingWhileDisabled() {
    var crop: CalmLensImageCrop? = null
    show(disabled = true) { crop = it }
    compose.onNodeWithTag("calmlens.cropper.rotate").assertIsNotEnabled()
    compose.onNodeWithTag("calmlens.cropper.frame").performTouchInput { swipe(bottomRight, center, 100) }
    compose.onNodeWithTag("calmlens.cropper.area").assert(SemanticsMatcher.keyNotDefined(SemanticsActions.CustomActions))
    compose.runOnIdle { assertNull(crop) }
  }

  @Test
  fun saysWhenTheImageCannotBeShown() {
    compose.setContent { CalmLensCropper("javascript:alert(1)") }
    compose.onNodeWithTag("calmlens.cropper.failed").assertTextEquals("This image can't be shown.")
    assertNotEquals(CalmLensMessages.uploader["cropFailed"], "cropFailed")
  }
}
