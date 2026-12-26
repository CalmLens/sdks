package com.calmlens.android

import android.app.Application
import android.content.ContentProvider
import android.content.ContentValues
import android.content.Context
import android.database.MatrixCursor
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import androidx.work.ListenableWorker
import androidx.work.WorkInfo
import androidx.work.WorkManager
import androidx.work.testing.TestListenableWorkerBuilder
import androidx.work.testing.WorkManagerTestInitHelper
import com.google.gson.JsonParser
import java.io.File
import java.util.Base64
import java.util.concurrent.CopyOnWriteArrayList
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import kotlin.random.Random
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okhttp3.mockwebserver.SocketPolicy
import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * Background uploads against an HTTP server that keeps the upload API's rules: idempotency keys kept
 * apart by client token, tokens that expire for a new upload but not for the parts of one they started,
 * and parts taken in order.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class BackgroundUploadsTest {
  private class Stored(val token: String, val key: String, val parts: MutableList<ByteArray>, var completed: Boolean)

  private inner class Api : Dispatcher() {
    val assets = LinkedHashMap<String, Stored>()
    val expired = CopyOnWriteArrayList<String>()
    val sent = CopyOnWriteArrayList<String>()

    /** Takes a request's effect, then drops the connection instead of answering. */
    @Volatile var loseAnswer: (RecordedRequest) -> Boolean = { false }
    @Volatile var before: (RecordedRequest) -> MockResponse? = { null }

    override fun dispatch(request: RecordedRequest): MockResponse {
      before(request)?.let { return it }
      val answer = synchronized(assets) { answer(request) }
      return if (loseAnswer(request)) MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST) else answer
    }

    private fun refusal(status: Int, code: String, details: String = "{}") =
      MockResponse().setResponseCode(status).setBody("""{"code":"$code","message":"$code","details":$details}""")

    private fun asset(id: String): MockResponse {
      val stored = assets.getValue(id)
      val upload = if (stored.completed) """{"status":"completed","partsReceived":null}""" else """{"status":"uploading","partsReceived":${stored.parts.size}}"""
      return MockResponse().setBody("""{"id":"$id","name":"n","createdAt":1,"upload":$upload,"classification":{"status":"queued"}}""")
    }

    private fun answer(request: RecordedRequest): MockResponse {
      val url = request.requestUrl!!
      val token = request.getHeader("Authorization")!!.removePrefix("Bearer ")
      val key = request.getHeader("Idempotency-Key")
      val path = url.pathSegments
      assertEquals(listOf("v1", "uploaders", "upl_1", "assets"), path.take(4))
      if (path.size == 4) {
        val number = url.queryParameter("partNumber")
        val probe = request.getHeader("Idempotency-Replay-Only") == "true"
        sent += if (probe) "probe" else "start"
        if (token in expired) return refusal(401, "client-token/expired")
        assets.entries.firstOrNull { it.value.token == token && it.value.key == key }?.let { return asset(it.key) }
        if (probe) return MockResponse().setResponseCode(204)
        if (assets.values.any { it.token == token }) return refusal(409, "client-token/used")
        externalId(token)?.let { id -> if (assets.values.any { externalId(it.token) == id }) return refusal(409, "asset/duplicate-external-id") }
        val bytes = filePart(request)
        assertEquals(url.queryParameter("sizeInBytes")!!.toInt(), bytes.size)
        val id = "asset_${assets.size + 1}"
        assets[id] = Stored(token, key!!, mutableListOf(bytes), completed = number == null)
        return asset(id)
      }
      val id = path[4]
      val stored = assets[id]
      if (stored == null || stored.token != token) return refusal(404, "asset/not-found")
      if (path.size == 5) return asset(id)
      val part = url.queryParameter("partNumber")!!.toInt()
      sent += "part-$part"
      if (stored.completed) return refusal(409, "upload/not-open")
      if (part != stored.parts.size + 1) return refusal(409, "upload-part/invalid-number", """{"expectedPartNumber":${stored.parts.size + 1}}""")
      stored.parts += request.body.readByteArray()
      stored.completed = url.queryParameter("isFinal") == "true"
      return asset(id)
    }

    private fun filePart(request: RecordedRequest): ByteArray {
      val boundary = request.getHeader("Content-Type")!!.substringAfter("boundary=")
      val body = request.body.readByteArray()
      val text = String(body, Charsets.ISO_8859_1)
      val from = text.indexOf("\r\n\r\n", text.indexOf("name=\"file\"")) + 4
      return body.copyOfRange(from, text.lastIndexOf("\r\n--$boundary--"))
    }

    fun bytes(id: String) = assets.getValue(id).parts.fold(ByteArray(0)) { all, part -> all + part }
  }

  private val context: Context = RuntimeEnvironment.getApplication()
  private val server = MockWebServer()
  private val api = Api()
  private val open = mutableListOf<Uploads>()
  private val issued = AtomicInteger()

  @Before
  fun start() {
    WorkManagerTestInitHelper.initializeTestWorkManager(context)
    server.dispatcher = api
    server.start()
  }

  @After
  fun stop() {
    open.forEach { it.close() }
    CalmLensBackgroundUploads.reset()
    server.shutdown()
  }

  private fun token(name: String, externalId: String? = null, expiresAt: Long = System.currentTimeMillis() + 600_000, author: String? = null): String {
    val person = if (author == null) "" else ""","a":{"u":"$author"}"""
    val upload = if (externalId == null) """{"u":"upl_1","n":"$name"}""" else """{"u":"upl_1","n":"$name","x":"$externalId"}"""
    return "clct_" + Base64.getUrlEncoder().withoutPadding().encodeToString("""{"v":1,"p":"proj_1","e":$expiresAt,"u":$upload$person}""".toByteArray()) + ".sig"
  }

  private fun externalId(token: String): String? =
    JsonParser.parseString(String(Base64.getUrlDecoder().decode(token.removePrefix("clct_").substringBefore('.')))).asJsonObject.getAsJsonObject("u").get("x")?.asString

  /** The library as a new process has it: only what's on disk. */
  private fun process(getToken: BackgroundUploadTokenProvider? = BackgroundUploadTokenProvider { token("t${issued.incrementAndGet()}") }): Uploads =
    Uploads(context, retryDelayMs = 1).also {
      it.config = BackgroundUploadConfig(getToken = getToken, baseUrl = server.url("/v1").toString())
      open += it
    }

  private fun file(size: Int): Pair<File, ByteArray> {
    val bytes = Random(size).nextBytes(size)
    return File(context.filesDir, "photo.jpg").apply { writeBytes(bytes) } to bytes
  }

  private fun Uploads.add(file: File, token: String? = null) = enqueue(BackgroundUploadRequest("upl_1", Uri.fromFile(file), token = token)).id

  /** Runs until the uploads finish or have to wait; returns whether they want another run. */
  private fun Uploads.run(): Boolean {
    val done = CountDownLatch(1)
    var again = false
    runner.join {
      again = it
      done.countDown()
    }
    assertTrue("The run didn't end", done.await(30, TimeUnit.SECONDS))
    return again
  }

  @Test
  fun aFileArrivesWholeAndItsAssetIsReported() {
    val (file, bytes) = file(300_000)
    val uploads = process()
    val id = uploads.add(file)

    assertFalse(uploads.run())

    val upload = uploads.store.get(id)!!.toUpload()
    assertEquals(BackgroundUploadStatus.UPLOADED, upload.status)
    assertEquals("asset_1", upload.assetId)
    assertEquals("image/jpeg", upload.contentType)
    assertEquals(300_000L, upload.bytesSent)
    assertArrayEquals(bytes, api.bytes("asset_1"))
    // Still there for a process that starts later.
    assertEquals("asset_1", process().store.get(id)!!.assetId)
  }

  @Test
  fun queuingAKeyAgainReturnsItsUploadUntilItFails() {
    api.before = { MockResponse().setResponseCode(413).setBody("""{"code":"upload/too-large","message":"Too large"}""") }
    val uploads = process()
    val request = BackgroundUploadRequest("upl_1", Uri.fromFile(file(1_000).first), idempotencyKey = "photo/7")
    assertEquals("photo/7", uploads.enqueue(request).id)
    uploads.enqueue(request)
    assertEquals(1, uploads.store.all().size)
    uploads.run()
    assertEquals(BackgroundUploadStatus.FAILED, uploads.store.get("photo/7")!!.status)

    api.before = { null }
    uploads.enqueue(request)
    uploads.run()

    val sent = uploads.enqueue(request)
    assertEquals("asset_1", sent.assetId)
    assertFalse(uploads.run())
    assertEquals(setOf("asset_1"), api.assets.keys)
    assertEquals("asset_1", process().store.get("photo/7")!!.assetId)
  }

  @Test
  fun aRetryAfterALostAnswerFindsTheFirstTrysAsset() {
    val lost = AtomicInteger()
    api.loseAnswer = { lost.getAndIncrement() == 0 }
    val uploads = process()
    val id = uploads.add(file(1_000).first)

    uploads.run()

    assertEquals(listOf("start", "start"), api.sent)
    assertEquals(setOf("asset_1"), api.assets.keys)
    assertEquals("asset_1", uploads.store.get(id)!!.assetId)
    assertEquals("one token for both tries", 1, issued.get())
  }

  @Test
  fun aLaterProcessSendsOnlyTheMissingPartsWithTheTokenItStartedWith() {
    val (file, bytes) = file(3 * 8 * 1024 * 1024 + 5)
    val first = process()
    val id = first.add(file)
    api.before = { if (it.requestUrl!!.queryParameter("partNumber") == "3") MockResponse().setResponseCode(503) else null }
    assertTrue("It wants another run", first.run())
    assertEquals(2, first.store.get(id)!!.partsReceived)

    // Ten minutes later: the token can't start an upload any more, only finish its own.
    api.before = { null }
    api.expired += api.assets.getValue("asset_1").token
    api.sent.clear()
    val second = process()
    assertFalse(second.run())

    assertEquals(listOf("part-3", "part-4"), api.sent)
    assertEquals("asset_1", second.store.get(id)!!.assetId)
    assertArrayEquals(bytes, api.bytes("asset_1"))
    assertEquals(1, issued.get())
  }

  @Test
  fun partsTheApiAlreadyHasAreNotSentAgain() {
    val (file, bytes) = file(3 * 8 * 1024 * 1024)
    val lost = AtomicInteger()
    api.loseAnswer = { it.requestUrl!!.queryParameter("partNumber") != "1" && lost.getAndIncrement() < 2 }
    val uploads = process()
    val id = uploads.add(file)

    uploads.run()

    assertEquals("asset_1", uploads.store.get(id)!!.assetId)
    assertArrayEquals(bytes, api.bytes("asset_1"))
  }

  @Test
  fun aTokenThatExpiredBeforeTheUploadStartedIsReplaced() {
    val old = token("old")
    api.expired += old
    val uploads = process()
    val id = uploads.add(file(1_000).first, token = old)

    uploads.run()

    assertEquals("asset_1", uploads.store.get(id)!!.assetId)
    assertEquals(1, issued.get())
  }

  @Test
  fun anUploadThatMayHaveArrivedIsNeverSentUnderANewToken() {
    val old = token("old")
    api.loseAnswer = { true }
    val uploads = process()
    val id = uploads.add(file(1_000).first, token = old)
    assertTrue(uploads.run())
    api.loseAnswer = { false }
    api.expired += old

    process().apply { run() }.let {
      assertEquals(BackgroundUploadStatus.FAILED, it.store.get(id)!!.status)
      assertEquals("sdk/upload-outcome-unknown", it.store.get(id)!!.errorCode)
    }
    assertEquals(setOf("asset_1"), api.assets.keys)
  }

  @Test
  fun anExternalIdMakesANewTokenSafeAfterALostAnswer() {
    val old = token("old", externalId = "post-1")
    api.before = { request -> if (api.sent.isEmpty()) MockResponse().setSocketPolicy(SocketPolicy.DISCONNECT_AFTER_REQUEST).also { api.sent += "lost" } else null }
    val new = token("new", externalId = "post-1")
    val uploads = process { new }
    val id = uploads.add(file(1_000).first, token = old)
    api.expired += old

    uploads.run()

    assertEquals("asset_1", uploads.store.get(id)!!.assetId)
    assertEquals(new, api.assets.getValue("asset_1").token)
    assertEquals(1, api.assets.size)
  }

  @Test
  fun anUploadWithoutATokenWaitsForTheApp() {
    var signedIn = false
    val uploads = process { if (signedIn) token("t") else null }
    val id = uploads.add(file(1_000).first)
    assertFalse("Nothing to come back for", uploads.run())
    assertEquals(BackgroundUploadStatus.WAITING_FOR_TOKEN, uploads.store.get(id)!!.status)

    signedIn = true
    uploads.resume()
    uploads.run()

    assertEquals("asset_1", uploads.store.get(id)!!.assetId)
  }

  @Test
  fun aRefusalEndsTheUploadAndRetryTriesItAgain() {
    api.before = { MockResponse().setResponseCode(413).setBody("""{"code":"upload/too-large","message":"Too large"}""") }
    val uploads = process()
    val id = uploads.add(file(1_000).first)
    assertFalse(uploads.run())
    assertEquals(BackgroundUploadStatus.FAILED, uploads.store.get(id)!!.status)
    assertEquals("upload/too-large", uploads.store.get(id)!!.errorCode)
    assertEquals(1, server.requestCount)

    api.before = { null }
    assertTrue(uploads.retry(id))
    uploads.run()

    assertEquals("asset_1", uploads.store.get(id)!!.assetId)
  }

  @Test
  fun cancellingStopsTheRequestAndForgetsTheUpload() {
    val started = CountDownLatch(1)
    api.before = {
      started.countDown()
      MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE)
    }
    val uploads = process()
    val id = uploads.add(file(1_000).first)
    val done = CountDownLatch(1)
    uploads.runner.join { done.countDown() }
    assertTrue(started.await(10, TimeUnit.SECONDS))

    uploads.cancel(id)

    assertTrue("The request was left waiting", done.await(10, TimeUnit.SECONDS))
    assertNull(uploads.store.get(id))
    assertNull(process().store.get(id))
  }

  @Test
  fun aStoppedJobLeavesTheUploadForTheNext() {
    val started = CountDownLatch(1)
    api.before = {
      started.countDown()
      MockResponse().setSocketPolicy(SocketPolicy.NO_RESPONSE)
    }
    val uploads = process()
    val id = uploads.add(file(1_000).first)
    val job: (Boolean) -> Unit = {}
    uploads.runner.join(job)
    assertTrue(started.await(10, TimeUnit.SECONDS))
    uploads.runner.leave(job)
    api.before = { null }

    uploads.run()

    assertEquals("asset_1", uploads.store.get(id)!!.assetId)
    assertEquals(1, api.assets.size)
  }

  /** A file whose size isn't known until it's read, which some cloud drives give as 0. */
  class UnsizedFile : ContentProvider() {
    override fun onCreate() = true
    override fun query(uri: Uri, projection: Array<out String>?, selection: String?, args: Array<out String>?, order: String?) =
      MatrixCursor(arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE)).apply { addRow(arrayOf<Any>("p.jpg", 0)) }
    override fun getType(uri: Uri) = "image/jpeg"
    override fun insert(uri: Uri, values: ContentValues?) = null
    override fun delete(uri: Uri, selection: String?, args: Array<out String>?) = 0
    override fun update(uri: Uri, values: ContentValues?, selection: String?, args: Array<out String>?) = 0
    override fun openFile(uri: Uri, mode: String): ParcelFileDescriptor =
      ParcelFileDescriptor.open(File(context!!.filesDir, "photo.jpg"), ParcelFileDescriptor.MODE_READ_ONLY)
  }

  @Test
  fun aContentUriOfUnknownSizeIsCopiedUntilTheUploadFinishes() {
    val (_, bytes) = file(200_000)
    Robolectric.setupContentProvider(UnsizedFile::class.java, "photos")
    val uri = Uri.parse("content://photos/1")
    val uploads = process()
    val id = uploads.enqueue(BackgroundUploadRequest("upl_1", uri, name = "p.jpg", contentType = "image/jpeg")).id
    val copy = File(Uri.parse(uploads.store.get(id)!!.uri).path!!)
    assertTrue(uploads.store.get(id)!!.copied)
    assertArrayEquals(bytes, copy.readBytes())

    uploads.run()

    assertArrayEquals(bytes, api.bytes("asset_1"))
    assertFalse(copy.exists())
  }

  @Test
  fun aFileThatChangedSinceItWasQueuedIsNotSent() {
    val (file, _) = file(1_000)
    val uploads = process()
    val id = uploads.add(file)
    file.writeBytes(ByteArray(2_000))

    uploads.run()

    assertEquals("sdk/file-unreadable", uploads.store.get(id)!!.errorCode)
    assertTrue(api.assets.isEmpty())
  }

  @Test
  fun theHumanCheckRunsOnceItsPassIsNeeded() {
    api.before = { request ->
      when {
        request.path == "/v1/projects/proj_1/human-check" ->
          MockResponse().setBody("""{"pass":"pass-${request.getHeader("x-turnstile-token")}","expiresAt":${System.currentTimeMillis() + 60_000}}""")
        request.getHeader("x-calmlens-human-pass") == "pass-solved" -> null
        else -> MockResponse().setResponseCode(403).setBody("""{"code":"human-check/required","message":"Check","details":{"projectId":"proj_1","mode":"invisible","action":"upload"}}""")
      }
    }
    val uploads = process()
    uploads.config = BackgroundUploadConfig(getToken = { token("t") }, humanCheck = { "solved" }, baseUrl = server.url("/v1").toString())
    val id = uploads.add(file(1_000).first)

    uploads.run()

    assertEquals("asset_1", uploads.store.get(id)!!.assetId)
  }

  @Test
  fun android14RunsAUserInitiatedTransfer() {
    val uploads = process()
    uploads.add(file(1_000).first)

    // Robolectric keeps a namespace's jobs in the scheduler object they were given to.
    val job = uploads.scheduler.jobs().allPendingJobs.single()
    assertTrue(job.isUserInitiated)
    assertTrue(job.isPersisted)
    assertNotNull(job.requiredNetwork)
    assertEquals(1_000L, job.estimatedNetworkUploadBytes)
    assertTrue(work().isEmpty())
  }

  @Test
  @Config(sdk = [31])
  fun olderVersionsUseWorkManager() {
    val uploads = process()
    uploads.add(file(1_000).first)

    val work = work().single()
    assertEquals(WorkInfo.State.ENQUEUED, work.state)
    assertEquals(androidx.work.NetworkType.CONNECTED, work.constraints.requiredNetworkType)
  }

  private fun work(): List<WorkInfo> = WorkManager.getInstance(context).getWorkInfosForUniqueWork(UploadScheduler.WORK_NAME).get()

  @Test
  fun workManagersWorkerSendsWhatTheAppQueued() {
    CalmLensBackgroundUploads.configure(context, BackgroundUploadConfig(getToken = { token("t") }, baseUrl = server.url("/v1").toString()))
    val heard = CopyOnWriteArrayList<BackgroundUploadStatus>()
    CalmLensBackgroundUploads.addListener(context) { heard += it.status }
    val id = CalmLensBackgroundUploads.enqueue(context, BackgroundUploadRequest("upl_1", Uri.fromFile(file(1_000).first), metadata = mapOf("post" to "7"))).id

    val result = TestListenableWorkerBuilder.from(context, CalmLensUploadWorker::class.java).build().startWork().get(30, TimeUnit.SECONDS)

    assertEquals(ListenableWorker.Result.success(), result)
    val upload = CalmLensBackgroundUploads.get(context, id)!!
    assertEquals("asset_1", upload.assetId)
    assertEquals(mapOf("post" to "7"), upload.metadata)
    shadowOf(android.os.Looper.getMainLooper()).idle()
    assertEquals(BackgroundUploadStatus.WAITING, heard.first())
    assertEquals(BackgroundUploadStatus.UPLOADED, heard.last())
  }

  @Test
  fun oneUsersFileIsNeverSentWithAnothersToken() {
    var person = "ben"
    val uploads = process { token("new-$person", author = person) }
    val old = token("old", expiresAt = 1, author = "ana")
    api.expired += old
    val id = uploads.add(file(100).first, old)

    uploads.run()
    assertEquals(BackgroundUploadStatus.WAITING_FOR_TOKEN, uploads.store.get(id)!!.status)
    assertEquals(0, api.assets.size)

    person = "ana"
    uploads.resume()
    uploads.run()
    assertEquals(BackgroundUploadStatus.UPLOADED, uploads.store.get(id)!!.status)
    assertEquals(1, api.assets.size)
  }

  @Test
  fun clearCancelsWhatIsUnfinishedAndForgetsTheRest() {
    val uploads = process()
    uploads.add(file(100).first)
    uploads.run()
    uploads.add(file(200).first)
    assertEquals(2, uploads.store.all().size)

    uploads.clear()
    uploads.run()

    assertEquals(emptyList<UploadRecord>(), process().store.all())
    assertEquals(1, api.assets.size)
  }

  @Test
  fun theLibraryAsksForNoForegroundServiceType() {
    val asked = context.packageManager.getPackageInfo((context as Application).packageName, android.content.pm.PackageManager.GET_PERMISSIONS).requestedPermissions.orEmpty().toList()
    assertTrue("android.permission.RUN_USER_INITIATED_JOBS" in asked)
    assertEquals(emptyList<String>(), asked.filter { it.startsWith("android.permission.FOREGROUND_SERVICE_") })
  }
}
