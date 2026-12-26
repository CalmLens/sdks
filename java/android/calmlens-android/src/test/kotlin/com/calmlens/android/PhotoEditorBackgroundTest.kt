package com.calmlens.android

import android.content.Context
import android.os.Looper
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.work.testing.WorkManagerTestInitHelper
import com.calmlens.app.CalmLensAppClient
import com.google.gson.JsonParser
import java.io.File
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The photo editor's uploads with `background`. Nothing is sent until a test calls [run], as when Android waits. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class PhotoEditorBackgroundTest {
  @get:Rule val compose = createComposeRule()

  private val context: Context = RuntimeEnvironment.getApplication()
  private val server = MockWebServer()

  /** The token each asset was created with, in order: `asset_1` first. */
  private val assets = CopyOnWriteArrayList<String>()
  private val issued = AtomicInteger()
  private val added = CopyOnWriteArrayList<String>()
  private val uploads get() = CalmLensBackgroundUploads.uploads(context)
  private val photo = PickedFile("photo.jpg", "image/jpeg", 4) { byteArrayOf(1, 2, 3, 4).inputStream() }
  private val tokens = CalmLensAppClient.UploadTokenProvider { token(person) }

  /** Who is signed in. */
  @Volatile private var person = "ana"
  private var open by mutableStateOf(true)
  @Volatile private var checkRequired = false

  @Before
  fun start() {
    WorkManagerTestInitHelper.initializeTestWorkManager(context)
    server.dispatcher = object : Dispatcher() {
      override fun dispatch(request: RecordedRequest): MockResponse = synchronized(assets) { answer(request) }

      private fun answer(request: RecordedRequest): MockResponse {
        val path = request.requestUrl!!.pathSegments
        val token = request.getHeader("Authorization")?.removePrefix("Bearer ")
        if (path.getOrNull(3) != "assets" || token == null) return refusal("not-found")
        if (request.method == "POST") {
          if (checkRequired) return refusal("human-check/required", """{"projectId":"proj_1","mode":"invisible","action":"upload"}""")
          assets += token
          return asset(assets.size)
        }
        val number = path[4].removePrefix("asset_").toInt()
        return if (assets.getOrNull(number - 1) == token) asset(number) else refusal("asset/not-found")
      }
    }
    server.start()
  }

  @After
  fun stop() {
    CalmLensBackgroundUploads.reset()
    server.shutdown()
  }

  private fun refusal(code: String, details: String = "{}") =
    MockResponse().setResponseCode(if (code == "human-check/required") 403 else 404).setBody("""{"code":"$code","message":"$code","details":$details}""")

  private fun asset(number: Int) = MockResponse().setHeader("Content-Type", "application/json").setBody(
    """{"id":"asset_$number","name":"photo.jpg","uploaderId":"upl_1","createdAt":1,"upload":{"status":"completed"},""" +
      """"classification":{"status":"completed","moderation":{"decision":"allowed"}}}""",
  )

  private fun token(author: String): String {
    val claims = """{"v":1,"p":"proj_1","e":${System.currentTimeMillis() + 600_000},"a":{"u":"$author"},"u":{"u":"upl_1","n":"n${issued.incrementAndGet()}"}}"""
    return "clct_" + Base64.getUrlEncoder().withoutPadding().encodeToString(claims.toByteArray()) + ".sig"
  }

  private fun author(assetId: String): String {
    val token = assets[assetId.removePrefix("asset_").toInt() - 1]
    val claims = String(Base64.getUrlDecoder().decode(token.removePrefix("clct_").substringBefore('.')))
    return JsonParser.parseString(claims).asJsonObject.getAsJsonObject("a").get("u").asString
  }

  private fun show(background: Boolean = true) {
    val baseUrl = server.url("/v1").toString()
    val picker = CalmLensFilePicker { _, _, _ -> listOf(photo) }
    val check = com.calmlens.app.HumanCheck { error("No human check") }
    compose.setContent {
      if (open) CalmLensPhotoEditor(
        photos = emptyList(), uploaderId = "upl_1", getToken = tokens, baseUrl = baseUrl, humanCheck = check, filePicker = picker,
        background = background, onAdd = { added += it.assetId },
      )
    }
  }

  private fun showEditor(value: Boolean) {
    compose.runOnUiThread { open = value }
    compose.waitForIdle()
  }

  /** Waits as an app does, with its main thread taking what background threads post to it. */
  private fun waitUntil(condition: () -> Boolean) = compose.waitUntil(20_000) {
    shadowOf(Looper.getMainLooper()).idle()
    condition()
  }

  /** Adds a photo and waits until it's queued. */
  private fun add() {
    val before = uploads.store.all().size
    compose.onNodeWithTag("photos.add").performClick()
    waitUntil { uploads.store.all().size == before + 1 }
  }

  /** Sends what's queued, as Android's job does. */
  private fun run() {
    val done = CountDownLatch(1)
    uploads.runner.join { done.countDown() }
    assertTrue("The run didn't end", done.await(30, TimeUnit.SECONDS))
  }

  @Test
  fun anUploadedPhotoIsAddedOnceThenForgotten() {
    show()
    add()
    assertEquals(emptyList<BackgroundUpload>(), CalmLensBackgroundUploads.list(context))
    run()
    waitUntil { uploads.store.all().isEmpty() }
    showEditor(false)
    showEditor(true)

    assertEquals(listOf("asset_1"), added.toList())
    assertEquals(1, assets.size)
  }

  @Test
  fun aPhotoThatFinishedWhileTheEditorWasClosedIsAddedWhenItOpens() {
    show()
    add()
    showEditor(false)
    run()
    assertEquals(1, assets.size)
    assertEquals(emptyList<String>(), added.toList())

    showEditor(true)
    waitUntil { uploads.store.all().isEmpty() }
    assertEquals(listOf("asset_1"), added.toList())
  }

  @Test
  fun anUnfinishedPhotoShowsAgainAndCanBeCancelled() {
    show()
    add()
    showEditor(false)
    showEditor(true)
    waitUntil { runCatching { compose.onNodeWithTag("photos.upload.0").assertExists() }.isSuccess }

    compose.onNodeWithTag("photos.upload.0.remove").performClick()
    waitUntil { uploads.store.all().isEmpty() }
    run()

    assertEquals(0, assets.size)
    assertEquals(0, File(UploadStore.directory(context), "files").list().orEmpty().size)
  }

  @Test
  fun aPhotoIsOnlyHandedToThePersonWhoAddedIt() {
    show()
    add()
    showEditor(false)
    person = "ben"
    showEditor(true)
    add()
    showEditor(false)
    run()

    showEditor(true)
    waitUntil { added.isNotEmpty() && uploads.store.all().size == 1 }
    assertEquals(listOf("ben"), added.map(::author))

    showEditor(false)
    person = "ana"
    showEditor(true)
    waitUntil { uploads.store.all().isEmpty() }
    assertEquals(listOf("ben", "ana"), added.map(::author))
  }

  @Test
  fun aHumanCheckTheClosedEditorCannotShowWaitsForItToOpen() {
    checkRequired = true
    show()
    add()
    showEditor(false)
    run()
    assertEquals(BackgroundUploadStatus.WAITING_FOR_TOKEN, uploads.store.all().single().status)

    checkRequired = false
    showEditor(true)
    waitUntil { uploads.store.all().single().status == BackgroundUploadStatus.WAITING }
    run()
    waitUntil { uploads.store.all().isEmpty() }
    assertEquals(listOf("asset_1"), added.toList())
  }

  @Test
  fun withoutTheOptionTheEditorSendsPhotosItself() {
    show(background = false)
    compose.onNodeWithTag("photos.add").performClick()
    waitUntil { added.isNotEmpty() }
    assertEquals(listOf("asset_1"), added.toList())
    assertEquals(emptyList<UploadRecord>(), uploads.store.all())
  }
}
