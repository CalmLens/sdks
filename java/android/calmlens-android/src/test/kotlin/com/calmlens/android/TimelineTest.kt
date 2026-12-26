package com.calmlens.android

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.painter.Painter
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class TimelineTest {
  @get:Rule val compose = createComposeRule()
  private val peaks = listOf(0.1, 0.8, 0.4)

  private fun says(value: String) = SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, value)

  @Test
  fun segmentsKeepTheirWidthAndTakeTheirHeightFromTheLoudness() {
    assertEquals(20, WaveformShape.count(180f))
    assertEquals(40, WaveformShape.count(360f))
    assertEquals(listOf(0.0, 0.0), WaveformShape.heights(emptyList(), 2))
    assertEquals(listOf(0.0, 0.0), WaveformShape.heights(listOf(0.01, 0.005), 2))
    // Two peaks a segment: 0.6 of their average and 0.4 of the loudest, then the loudest is 1.
    val heights = WaveformShape.heights(listOf(0.2, 0.4, 0.8, 0.8), 2)
    assertEquals(Math.pow(0.34 / 0.8, 1.4), heights[0], 1e-9)
    assertEquals(1.0, heights[1], 1e-9)
    assertEquals(3, WaveformShape.heights(listOf(0.0, 1.0), 3).size)
  }

  @Test
  fun timesStepsAndTrims() {
    assertEquals("0:31", Timeline.clock(31.9))
    assertEquals("1:02:03", Timeline.clock(3723.0))
    assertEquals("0:04.3", Timeline.clock(4.26, tenths = true))
    assertEquals(listOf(5.0, 1.0, 0.1), listOf(64.0, 30.0, 4.0).map(Timeline::step))
    assertEquals(0.0..5.0, Timeline.trim(2.0..5.0, CalmLensRangeEdge.START, -3.0, 0.1, 10.0))
    assertEquals(2.0..2.5, Timeline.trim(2.0..5.0, CalmLensRangeEdge.END, 1.0, 0.5, 10.0))
    assertEquals(5.0, Timeline.seek(9.0, 2.0..5.0, 10.0), 0.0)
  }

  @Test
  fun playsSeeksAndSpeaksItsPosition() {
    val seeks = mutableListOf<Double>()
    var playing by mutableStateOf(false)
    compose.setContent {
      CalmLensWaveform(peaks, Modifier.width(300.dp), 31.0, 64.0, playing, label = "Interview", onSeek = { seeks += it }, onPlayingChange = { playing = it })
    }
    compose.onNodeWithTag("calmlens.waveform").assertContentDescriptionEquals("Interview")
    compose.onNodeWithTag("calmlens.waveform.play").assertContentDescriptionEquals("Play").performClick()
    compose.onNodeWithTag("calmlens.waveform.play").assertContentDescriptionEquals("Pause")
    val position = compose.onNodeWithTag("calmlens.waveform.position").assertContentDescriptionEquals("Position").assert(says("0:31 of 1:04"))
    position.performTouchInput { click(center) }
    compose.runOnIdle { assertEquals(32.0, seeks.last(), 0.5) }
    // TalkBack asks for one step on: five seconds.
    val at = seeks.last()
    position.performSemanticsAction(SemanticsActions.SetProgress) { it((at + 64.0 / 13).toFloat()) }
    compose.runOnIdle { assertEquals(at + 5, seeks.last(), 0.01) }
  }

  @Test
  fun aDragAlongItSeeksAndAScrollDoesNot() {
    val seeks = mutableListOf<Double>()
    compose.setContent {
      Column(Modifier.size(300.dp, 200.dp).verticalScroll(rememberScrollState())) {
        CalmLensWaveform(peaks, Modifier, 0.0, 100.0, trackOnly = true, onSeek = { seeks += it })
        Spacer(Modifier.height(900.dp))
      }
    }
    val track = compose.onNodeWithTag("calmlens.waveform.position")
    track.performTouchInput {
      down(center)
      repeat(6) { moveBy(Offset(0f, -20f)) }
      up()
    }
    compose.runOnIdle { assertTrue(seeks.isEmpty()) }
  }

  @Test
  fun aSidewaysDragSeeksOnceItIsLetGo() {
    val seeks = mutableListOf<Double>()
    compose.setContent { CalmLensWaveform(peaks, Modifier.width(300.dp), 0.0, 100.0, trackOnly = true, onSeek = { seeks += it }) }
    compose.onNodeWithTag("calmlens.waveform.position").performTouchInput {
      down(Offset(width * 0.2f, centerY))
      moveTo(Offset(width * 0.5f, centerY))
      moveTo(Offset(width * 0.75f, centerY))
      up()
    }
    compose.runOnIdle {
      assertEquals(1, seeks.size)
      assertEquals(75.0, seeks.single(), 1.0)
    }
  }

  @Test
  fun handlesTrimWithinTheShortestRange() {
    val moves = mutableListOf<Pair<ClosedRange<Double>, CalmLensRangeEdge>>()
    var range by mutableStateOf<ClosedRange<Double>>(2.0..8.0)
    compose.setContent {
      CalmLensFilmstrip("", Modifier.width(324.dp), duration = 10.0, trackOnly = true, range = range, minRange = 1.0, onRangeChange = { next, moved ->
        moves += next to moved
        range = next
      })
    }
    compose.onNodeWithTag("calmlens.filmstrip.start").assertContentDescriptionEquals("Clip start").assert(says("0:02.0"))
      .performSemanticsAction(SemanticsActions.SetProgress) { it(2.1f) }
    compose.runOnIdle { assertEquals((2.1..8.0) to CalmLensRangeEdge.START, moves.last()) }
    compose.onNodeWithTag("calmlens.filmstrip.end").performTouchInput {
      down(center)
      moveBy(Offset(-width * 2f, 0f))
      moveBy(Offset(-width * 30f, 0f))
      up()
    }
    compose.runOnIdle { assertEquals((2.1..3.1) to CalmLensRangeEdge.END, moves.last()) }
  }

  @Test
  fun withoutALengthItCannotSeek() {
    compose.setContent { CalmLensWaveform(peaks) }
    compose.onNodeWithTag("calmlens.waveform.position").assertIsNotEnabled()
  }

  @Test
  fun viewsShowTheAppsIcons() {
    var shown = false
    val own = object : Painter() {
      override val intrinsicSize: Size
        get() {
          shown = true
          return Size(24f, 24f)
        }

      override fun DrawScope.onDraw() = Unit
    }
    compose.setContent {
      CompositionLocalProvider(LocalCalmLensIcons provides CalmLensIcons(play = CalmLensIcon(own))) { CalmLensWaveform(peaks, duration = 4.0) }
    }
    compose.waitForIdle()
    assertTrue(shown)
    assertEquals(CalmLensIcons().file, CalmLensIcons().kind("archive"))
  }
}
