package com.calmlens.android

import android.graphics.Bitmap
import android.media.MediaPlayer
import android.net.Uri
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.test.core.app.ApplicationProvider
import java.io.IOException
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowMediaPlayer
import org.robolectric.shadows.util.DataSource

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AudioTest {
  @get:Rule val compose = createComposeRule()
  private val src = "https://cdn.calmlens.test/v1/assets/proj_1/asset_1"
  private val waveform = CalmLensImageLoader { Bitmap.createBitmap(8, 2, Bitmap.Config.ARGB_8888).asImageBitmap() }

  @After fun reset() = ShadowMediaPlayer.resetStaticState()

  @Test
  fun aCustomPlayerGetsTheStreamAndThenTheFile() {
    val played = mutableListOf<Pair<String, Boolean>>()
    var fail = {}
    compose.setContent {
      CompositionLocalProvider(LocalCalmLensImageLoader provides waveform) {
        CalmLensAudio(src, captions = false, player = { url, streaming, onError ->
          if (played.lastOrNull()?.first != url) played += url to streaming
          fail = onError
        })
      }
    }
    compose.onNodeWithTag("calmlens.audio").assertContentDescriptionEquals("Audio")
    compose.onNodeWithTag("calmlens.audio.waveform").assertExists()
    compose.onNodeWithTag("calmlens.audio.play").assertDoesNotExist()
    compose.runOnIdle { fail() }
    compose.waitForIdle()
    assertEquals(listOf("$src/hls/index.m3u8" to true, "$src/rendered" to false), played.map { it.first.substringBefore("?") to it.second })
  }

  @Test
  fun aWaveformThatFailsOrIsTurnedOffIsLeftOut() {
    compose.setContent {
      CompositionLocalProvider(LocalCalmLensImageLoader provides CalmLensImageLoader { null }) {
        CalmLensAudio(src, captions = false, player = { _, _, _ -> })
      }
    }
    compose.waitForIdle()
    compose.onNodeWithTag("calmlens.audio.waveform").assertDoesNotExist()
  }

  @Test
  fun playsTheFileWhenTheStreamFailsAndSeeksFromTheWaveform() {
    var player: MediaPlayer? = null
    ShadowMediaPlayer.setCreateListener { created, _ -> player = created }
    ShadowMediaPlayer.setMediaInfoProvider { ShadowMediaPlayer.MediaInfo(60_000, 0) }
    val stream = Uri.parse("$src/hls/index.m3u8")
    ShadowMediaPlayer.addException(DataSource.toDataSource(ApplicationProvider.getApplicationContext(), stream), IOException("No stream"))
    compose.setContent {
      CompositionLocalProvider(LocalCalmLensImageLoader provides waveform) { CalmLensAudio(src, captions = false, alt = "Interview") }
    }
    compose.onNodeWithTag("calmlens.audio.play").assertIsOff().performClick()
    compose.onNodeWithTag("calmlens.audio.play").assertIsOn()
    compose.onNodeWithTag("calmlens.audio.waveform").performTouchInput { click(center) }
    compose.waitForIdle()
    assertEquals(30f, (player?.currentPosition ?: 0) / 1000f, 1f)
    compose.onNodeWithTag("calmlens.audio.play").performClick()
    compose.onNodeWithTag("calmlens.audio.play").assertIsOff()
  }
}
