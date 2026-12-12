package com.calmlens.android

import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import android.content.Context
import com.calmlens.Transport
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.util.concurrent.CopyOnWriteArrayList

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class UploaderTest {
  @get:Rule val compose = createComposeRule()

  private val photo = PickedFile("photo.jpg", "image/jpeg", 4) { byteArrayOf(1, 2, 3, 4).inputStream() }

  @Test fun aFileTheApiRefusesCallsOnFailedWithItsCode() {
    val refusal = """{"code":"upload/too-large","message":"Too large","details":{"limitBytes":2}}"""
    val transport = Transport { Transport.Response(413, mapOf("content-type" to listOf("application/json")), refusal.byteInputStream()) }
    val failures = CopyOnWriteArrayList<UploadFailure>()
    val outcomes = CopyOnWriteArrayList<UploadResult>()
    compose.setContent {
      CalmLensUploader(
        uploaderId = "upl_1",
        transport = transport,
        humanCheck = { error("No human check") },
        filePicker = { _, _, _ -> listOf(photo) },
        onUploaded = { outcomes += it },
        onRejected = { outcomes += it },
        onFailed = { failures += it },
      )
    }
    compose.onNodeWithTag("uploader.choose").performClick()
    compose.waitUntil(5_000) { failures.isNotEmpty() }
    assertEquals("upload/too-large", failures.single().errorCode)
    assertEquals(photo, failures.single().file)
    assertNull(failures.single().assetId)
    assertTrue(outcomes.isEmpty())
    compose.onNodeWithTag("uploader.file.0.retry").assertExists()
  }

  @Test fun theCameraFilesProviderIsTheLibrarysOwnClassSoAnAppsFileProviderMergesBesideIt() {
    val context = ApplicationProvider.getApplicationContext<Context>()
    val provider = context.packageManager.resolveContentProvider("${context.packageName}.calmlens.files", 0)
    assertEquals(CalmLensFileProvider::class.java.name, provider?.name)
  }
}
