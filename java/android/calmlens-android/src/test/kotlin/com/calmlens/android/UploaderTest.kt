package com.calmlens.android

import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import android.content.Context
import android.webkit.MimeTypeMap
import androidx.activity.result.contract.ActivityResultContracts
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

  @Test fun sourcesOffersButtonsForCameraPhotosAndFiles() {
    val allowed = """{"id":"ast_1","name":"photo.jpg","uploaderId":"upl_1","createdAt":1765000000000,"upload":{"status":"completed"},"classification":{"status":"completed","moderation":{"decision":"allowed"}},"decisionRevealed":true,"decision":"allowed"}"""
    val transport = Transport { Transport.Response(200, mapOf("content-type" to listOf("application/json")), allowed.byteInputStream()) }
    val pickedSources = CopyOnWriteArrayList<Pair<CalmLensFileSource, Boolean>>()
    val uploaded = CopyOnWriteArrayList<UploadResult>()
    compose.setContent {
      CalmLensUploader(
        uploaderId = "upl_1",
        multiple = true,
        transport = transport,
        humanCheck = { error("No human check") },
        sources = listOf(CalmLensFileSource.CAMERA, CalmLensFileSource.PHOTOS, CalmLensFileSource.FILES),
        filePicker = { source, isMultiple, _ ->
          pickedSources += source to isMultiple
          listOf(photo)
        },
        onUploaded = { uploaded += it },
      )
    }
    compose.onNodeWithTag("uploader.choose").assertDoesNotExist()
    compose.onNodeWithTag("uploader.choose.camera").performClick()
    compose.onNodeWithTag("uploader.choose.photos").performClick()
    compose.onNodeWithTag("uploader.choose.files").performClick()
    compose.waitUntil(5_000) { uploaded.size == 3 }
    assertEquals(
      listOf(
        CalmLensFileSource.CAMERA to false,
        CalmLensFileSource.PHOTOS to true,
        CalmLensFileSource.FILES to true,
      ),
      pickedSources.toList(),
    )
  }

  @Test fun acceptTakesAssetTypesMimeTypesAndExtensions() {
    val media = listOf(CalmLensFileSource.PHOTOS, CalmLensFileSource.FILES)
    val context = ApplicationProvider.getApplicationContext<Context>()
    val sources = { accept: String -> AcceptedTypes(accept.split(",")).available(context, media) }
    for (accept in listOf("image", "image/*", ".jpg", "video,.pdf", ".mp4")) assertEquals(accept, media, sources(accept))
    for (accept in listOf(".pdf", "audio", "multimedia-document,text/*")) assertEquals(accept, listOf(CalmLensFileSource.FILES), sources(accept))
    assertEquals(ActivityResultContracts.PickVisualMedia.VideoOnly, AcceptedTypes(listOf(".MOV", ".pdf")).visualMedia)
  }

  @Test fun theDocumentPickerGetsMimeTypesForEveryFileType() {
    val docm = MimeTypeMap.getSingleton().getMimeTypeFromExtension("docm")!!
    val types = { accept: String -> AcceptedTypes(accept.split(",")).documentTypes.toList() }
    assertEquals(listOf("image/*"), types("image"))
    assertEquals(listOf("application/pdf"), types(".pdf,application/pdf"))
    assertTrue(types("audio/mpeg,.wav").containsAll(listOf("audio/mpeg", "audio/wav", "audio/x-wav")))
    assertTrue(types("plaintext-document").containsAll(listOf("text/*", "application/json")))
    // The picker compares names exactly, so it gets the device's own spelling too.
    assertTrue(types("multimedia-document").containsAll(listOf("application/pdf", docm)))
    for (accept in listOf("", "*/*", "image,.zip")) assertEquals(accept, listOf("*/*"), types(accept))
  }

  @Test fun theCameraFilesProviderIsTheLibrarysOwnClassSoAnAppsFileProviderMergesBesideIt() {
    val context = ApplicationProvider.getApplicationContext<Context>()
    val provider = context.packageManager.resolveContentProvider("${context.packageName}.calmlens.files", 0)
    assertEquals(CalmLensFileProvider::class.java.name, provider?.name)
  }
}
