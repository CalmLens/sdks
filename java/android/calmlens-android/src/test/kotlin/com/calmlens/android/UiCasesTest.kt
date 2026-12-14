package com.calmlens.android

import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import com.calmlens.Transport
import com.calmlens.app.HumanCheck
import com.google.gson.JsonElement
import com.google.gson.JsonObject
import com.google.gson.JsonParser
import java.io.IOException
import java.net.URLDecoder
import java.util.Base64
import org.junit.Assert.assertEquals
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.ParameterizedRobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/**
 * Replays the SDK contract's ui-cases.json (packages/sdk-contract/uiCases.ts) through the Compose
 * views: each case's requests must be the ones it lists, in order, and each element must reach the
 * state it expects. The iOS views and the JavaScript components replay the same cases.
 */
@RunWith(ParameterizedRobolectricTestRunner::class)
@Config(sdk = [35])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class UiCasesTest(private val name: String) {
  // The v2 rule runs effects on the main thread, as an app does. The v1 rule ran them unconfined, so
  // a view's work after its IO went on on the IO thread and could recompose there, which Android
  // refuses with CalledFromWrongThreadException.
  @get:Rule val compose = createComposeRule()

  @Test
  fun replaysTheCase() {
    val case = cases.first { it.get("name").asString == name }
    val props = case.getAsJsonObject("props")
    val script = Script(case)
    val humanChecks = mutableListOf<JsonObject>()
    val humanCheck = HumanCheck { required ->
      humanChecks += JsonObject().apply {
        addProperty("mode", required.mode())
        addProperty("action", required.action())
      }
      props.get("humanCheckToken")?.asString ?: error("This case runs no human check")
    }
    val picks = ArrayDeque<List<PickedFile>>()
    val picker = CalmLensFilePicker { _, _, _ -> picks.removeFirstOrNull() ?: emptyList() }
    var player: CalmLensMediaSource? = null
    var chosen: List<String>? = null
    var cancelled = 0
    val liveSocket = LiveSocket()

    compose.setContent {
      when (case.get("view").asString) {
        "comments" -> CalmLensComments(
          projectId = props.get("projectId").asString,
          thread = props.get("thread").asString,
          namespace = props.get("namespace")?.asString,
          token = props.get("token")?.takeUnless { it.isJsonNull }?.asString
            ?: props.get("authorToken")?.takeUnless { it.isJsonNull }?.asString,
          baseUrl = baseUrl,
          humanCheck = humanCheck,
          transport = script,
          liveTransport = liveSocket,
          imageLoader = { ImageBitmap(1, 1) },
        )
        "uploader" -> CalmLensUploader(
          uploaderId = props.get("uploaderId").asString,
          projectId = props.get("projectId")?.takeUnless { it.isJsonNull }?.asString,
          token = props.get("token")?.takeUnless { it.isJsonNull }?.asString
            ?: props.get("uploadToken")?.takeUnless { it.isJsonNull }?.asString,
          baseUrl = baseUrl,
          humanCheck = humanCheck,
          transport = script,
          filePicker = picker,
        )
        "asset" -> CalmLensAsset(
          src = props.get("src").asString,
          alt = props.get("alt")?.asString,
          transport = script,
          imageLoader = { ImageBitmap(1, 1) },
          onExpired = props.get("freshSrc")?.asString?.let { fresh -> { fresh } },
          onOpen = {},
          player = if (props.get("player")?.asBoolean == true) { source -> FakePlayer(source) { player = it } } else null,
        )
        "picker" -> {
          val pickerProjectId = props.get("projectId")?.takeUnless { it.isJsonNull }?.asString
          val pickerToken = props.get("token")?.takeUnless { it.isJsonNull }?.asString
            ?: props.get("pickerToken")?.takeUnless { it.isJsonNull }?.asString
          val freshPickerToken = (props.get("freshToken") ?: props.get("freshPickerToken"))?.takeUnless { it.isJsonNull }?.asString
            ?.let { fresh -> com.calmlens.app.CalmLensPickerClient.TokenProvider { fresh } }
          val uploaderId = props.get("uploaderId")?.asString
          val uploadToken = props.get("uploadToken")?.takeUnless { it.isJsonNull }?.asString
          val multiple = props.get("multiple")?.asBoolean ?: false
          val maxSelected = props.get("maxSelected")?.asInt
          val accept = props.get("accept")?.asString
          val folderId = props.get("folderId")?.takeUnless { it.isJsonNull }?.asString
          val onSelect: (List<com.calmlens.app.PickedAsset>) -> Unit = { assets -> chosen = assets.map { it.id() } }
          val onCancel: (() -> Unit)? = if (props.get("cancellable")?.asBoolean == true) { { cancelled++ } } else null
          if (uploadToken != null && uploaderId != null) {
            val resolvedProject = pickerProjectId ?: decodeClientTokenProjectId(pickerToken)
            val pickerClient = runCatching {
              com.calmlens.app.CalmLensPickerClient.builder()
                .projectId(pickerProjectId)
                .token(pickerToken)
                .getToken(freshPickerToken)
                .baseUrl(baseUrl)
                .transport(script)
                .build()
            }.getOrNull()
            val webCheck = WebViewHumanCheck(LocalCalmLensCdnBaseUrl.current, resolvedProject)
            val uploads = UploaderState(
              com.calmlens.app.CalmLensAppClient.builder(uploaderId)
                .projectId(resolvedProject)
                .baseUrl(baseUrl)
                .cdnBaseUrl(LocalCalmLensCdnBaseUrl.current)
                .transport(script)
                .humanCheck(humanCheck)
                .token(uploadToken)
                .build(),
            )
            CalmLensMediaPickerContent(
              onSelect = onSelect,
              resolvedProjectId = resolvedProject,
              client = pickerClient,
              uploads = uploads,
              webCheck = webCheck,
              multiple = multiple,
              maxSelected = maxSelected,
              accept = accept,
              folderId = folderId,
              humanCheck = humanCheck,
              imageLoader = { ImageBitmap(1, 1) },
              filePicker = picker,
              onCancel = onCancel,
            )
          } else {
            CalmLensMediaPicker(
              projectId = pickerProjectId,
              onSelect = onSelect,
              token = pickerToken,
              getToken = freshPickerToken,
              multiple = multiple,
              maxSelected = maxSelected,
              accept = accept,
              folderId = folderId,
              uploaderId = uploaderId,
              baseUrl = baseUrl,
              humanCheck = humanCheck,
              transport = script,
              imageLoader = { ImageBitmap(1, 1) },
              filePicker = picker,
              onCancel = onCancel,
            )
          }
        }
      }
    }

    for (element in case.getAsJsonArray("steps")) {
      val step = element.asJsonObject
      script.rethrow()
      when {
        step.has("expect") -> expect(step.getAsJsonObject("expect"), script)
        step.has("tap") -> {
          val id = step.get("tap").asString
          waitFor("$id to be enabled", script) { node(id)?.let { SemanticsProperties.Disabled !in it.config } == true }
          compose.onNodeWithTag(id).performClick()
        }
        step.has("type") -> {
          val type = step.getAsJsonObject("type")
          val id = type.get("id").asString
          waitFor("$id to exist", script) { node(id) != null }
          compose.onNodeWithTag(id).performTextReplacement(type.get("text").asString)
        }
        step.has("pick") -> picks.addLast(step.getAsJsonArray("pick").map { file ->
          val bytes = Base64.getDecoder().decode(file.asJsonObject.get("bytesBase64").asString)
          PickedFile(file.asJsonObject.get("name").asString, file.asJsonObject.get("contentType").asString, bytes.size.toLong()) {
            bytes.inputStream()
          }
        })
        step.has("live") -> {
          val live = step.getAsJsonObject("live")
          waitFor("the live connection", script) { liveSocket.url != null }
          val url = java.net.URI(liveSocket.url)
          assertEquals("live connection", "wss ${live.get("path").asString}", "${url.scheme} ${url.rawPath}")
          val wanted = live.getAsJsonArray("query").map { pair -> pair.asJsonArray.let { "${it[0].asString}=${it[1].asString}" } }.sorted()
          assertEquals("live connection query", wanted, url.rawQuery.split("&").map { URLDecoder.decode(it, "UTF-8") }.sorted())
          liveSocket.send(live.get("message").toString())
        }
        step.has("playerFails") -> {
          waitFor("the player", script) { node("asset.player") != null }
          val failure = step.getAsJsonObject("playerFails")
          val source = player ?: error("No player was shown")
          compose.runOnIdle { source.failed(MediaPlayback(failure.get("position").asDouble, failure.get("playing").asBoolean)) }
        }
        step.has("chosen") -> {
          val want = step.getAsJsonArray("chosen").map { it.asString }
          if (!waitFor("the picker to choose $want", script) { chosen == want }) fail("Chose $chosen, wanted $want")
        }
        step.has("cancelled") -> {
          val want = step.get("cancelled").asInt
          if (!waitFor("the picker to cancel $want times", script) { cancelled == want }) fail("Cancelled $cancelled times, wanted $want")
        }
        else -> fail("Unknown step $step")
      }
    }
    compose.waitForIdle()
    script.rethrow()
    assertEquals("requests sent", script.expected, script.index)
    val wantChecks = case.getAsJsonArray("humanChecks")?.map { it.asJsonObject } ?: emptyList()
    assertEquals("human checks", wantChecks, humanChecks)
  }

  /** The app's player: shows what it plays and where it resumes, and hands over the source to fail it. */
  @androidx.compose.runtime.Composable
  private fun FakePlayer(source: CalmLensMediaSource, shown: (CalmLensMediaSource) -> Unit) {
    androidx.compose.runtime.SideEffect { shown(source) }
    androidx.compose.foundation.layout.Column {
      androidx.compose.material3.Text(source.url, androidx.compose.ui.Modifier.testTag("asset.player"))
      source.resumeFrom?.let {
        androidx.compose.material3.Text("${it.positionSeconds.toInt()}", androidx.compose.ui.Modifier.testTag("asset.player.resume"))
      }
    }
  }

  private fun node(id: String): SemanticsNode? =
    compose.onAllNodes(androidx.compose.ui.test.hasTestTag(id)).fetchSemanticsNodes().firstOrNull()

  private fun expect(want: JsonObject, script: Script) {
    val id = want.get("id").asString
    val exists = want.get("exists")?.asBoolean
    var last = "missing"
    waitFor("$id to be $want", script) {
      val found = node(id)
      if (found == null) {
        last = "missing"
        return@waitFor exists == false
      }
      if (exists == false) {
        last = "present"
        return@waitFor false
      }
      val state = State(found)
      last = state.toString()
      (!want.has("text") || state.text == text(want.get("text"))) &&
        (!want.has("label") || state.label == text(want.get("label"))) &&
        (!want.has("value") || state.value == want.get("value").asString) &&
        (!want.has("enabled") || state.enabled == want.get("enabled").asBoolean) &&
        (!want.has("selected") || state.selected == want.get("selected").asBoolean)
    }.also { if (!it) fail("$id: wanted $want, found $last") }
  }

  /** What the contract reads of an element: its text, accessible label, value and state. */
  private class State(node: SemanticsNode) {
    private val config = node.config
    private val texts = config.getOrNull(SemanticsProperties.Text)?.joinToString(" ") { it.text }
    private val editable = config.getOrNull(SemanticsProperties.EditableText)?.text
    private val description = config.getOrNull(SemanticsProperties.ContentDescription)?.joinToString(" ")
    private val stateDescription = config.getOrNull(SemanticsProperties.StateDescription)
    val text = texts ?: ""
    val label = description ?: texts ?: ""
    val value = editable ?: stateDescription ?: texts ?: ""
    val enabled = SemanticsProperties.Disabled !in config
    val selected = config.getOrNull(SemanticsProperties.Selected) == true

    override fun toString() = "text=$text label=$label value=$value enabled=$enabled selected=$selected"
  }

  private fun text(want: JsonElement): String {
    val o = want.asJsonObject
    if (o.has("literal")) return o.get("literal").asString
    if (o.has("date")) return date(o)
    val (view, key) = o.get("message").asString.split(".", limit = 2)
    val message = messages.getAsJsonObject(view).get(key).asString
    val values = o.getAsJsonObject("values")?.entrySet()?.associate { (k, v) ->
      k to (if (v.isJsonObject) date(v.asJsonObject) else v.asJsonPrimitive.let { if (it.isNumber) it.asLong else it.asString }) as Any
    }
    return CalmLensMessages.fill(message, values ?: emptyMap())
  }

  /** An instant as the views show it: the device's medium date and short time. */
  private fun date(o: JsonObject): String =
    java.text.DateFormat.getDateTimeInstance(java.text.DateFormat.MEDIUM, java.text.DateFormat.SHORT).format(java.util.Date(o.get("date").asLong))

  /** The thread's live connection: keeps the URL the view opened and sends it the case's messages. */
  private class LiveSocket : CalmLensLiveTransport {
    @Volatile var url: String? = null
    @Volatile private var listener: CalmLensLiveTransport.Listener? = null

    override fun connect(url: String, headers: Map<String, String>, listener: CalmLensLiveTransport.Listener): java.io.Closeable {
      this.url = url
      this.listener = listener
      return java.io.Closeable {}
    }

    fun send(text: String) {
      listener?.onMessage(text) ?: fail("No live connection was opened")
    }
  }

  private fun waitFor(what: String, script: Script, condition: () -> Boolean): Boolean {
    try {
      compose.waitUntil(TIMEOUT_MS) {
        script.rethrow()
        condition()
      }
      return true
    } catch (timeout: androidx.compose.ui.test.ComposeTimeoutException) {
      script.rethrow()
      return false.also { if (what.endsWith("enabled") || what.endsWith("exist")) fail("Timed out waiting for $what") }
    }
  }

  /** Answers each request with the case's next exchange, after checking it is the one expected. */
  private class Script(case: JsonObject) : Transport {
    private val themePath = run {
      val props = case.getAsJsonObject("props")
      val project = props?.get("projectId")?.takeUnless { it.isJsonNull }?.asString
        ?: props?.get("uploadToken")?.takeUnless { it.isJsonNull }?.asString?.let(::decodeClientTokenProjectId)
        ?: props?.get("token")?.takeUnless { it.isJsonNull }?.asString?.let(::decodeClientTokenProjectId)
      project?.let { "/v1/projects/$it/theme" }
    }
    private val exchanges = case.getAsJsonArray("exchanges").map { it.asJsonObject }
    val expected = exchanges.size
    @Volatile var index = 0
    @Volatile private var mismatch: AssertionError? = null

    fun rethrow() {
      mismatch?.let { throw it }
    }

    @Synchronized
    override fun send(request: Transport.Request): Transport.Response = try {
      answer(request)
    } catch (wrong: AssertionError) {
      if (mismatch == null) mismatch = wrong
      throw IOException("Mismatch: ${wrong.message}")
    }

    private fun answer(request: Transport.Request): Transport.Response {
      // A theme fetch runs independently of the upload exchanges.
      if (request.method() == "GET" && request.uri().rawPath == themePath) {
        return Transport.Response(200, mapOf("content-type" to listOf("application/json")), """{"theme":{"colorScheme":"auto"}}""".toByteArray())
      }
      if (index >= exchanges.size) fail("Request ${index + 1} wasn't expected: ${request.method()} ${request.uri()}")
      val exchange = exchanges[index++]
      val want = exchange.getAsJsonObject("request")
      val uri = request.uri()
      assertEquals("request $index", "${want.get("method").asString} ${want.get("path").asString}", "${request.method()} ${uri.rawPath}")
      want.getAsJsonArray("query")?.let { query ->
        val wanted = query.map { pair -> pair.asJsonArray.let { it[0].asString to it[1].asString } }.sortedWith(compareBy({ it.first }, { it.second }))
        val sent = (uri.rawQuery ?: "").split("&").filter { it.isNotEmpty() }.map { pair ->
          val (key, value) = (pair.split("=", limit = 2) + "").take(2)
          decode(key) to decode(value)
        }.sortedWith(compareBy({ it.first }, { it.second }))
        assertEquals("request $index query", wanted, sent)
      }
      want.getAsJsonObject("headers")?.entrySet()?.forEach { (name, value) ->
        val sent = request.headers().entries.firstOrNull { it.key.equals(name, ignoreCase = true) }?.value
        if (value.isJsonObject && value.asJsonObject.has("\$absent")) {
          assertEquals("request $index header $name", null, sent)
        } else {
          assertEquals("request $index header $name", value.asString, sent)
        }
      }
      want.get("json")?.let { json ->
        val body = request.body()?.open()?.use { it.readBytes().toString(Charsets.UTF_8) } ?: ""
        assertEquals("request $index body", json, JsonParser.parseString(body))
      }
      val response = exchange.getAsJsonObject("response")
      val body = response.get("body")?.toString()?.toByteArray() ?: ByteArray(0)
      return Transport.Response(response.get("status").asInt, mapOf("content-type" to listOf("application/json")), body)
    }

    private fun decode(text: String) = URLDecoder.decode(text, "UTF-8")
  }

  companion object {
    private const val TIMEOUT_MS = 5_000L
    private val fixture: JsonObject = read("ui-cases.json")
    private val messages: JsonObject = read("ui-messages.json")
    private val cases = fixture.getAsJsonArray("cases").map { it.asJsonObject }
    private val baseUrl = fixture.get("baseUrl").asString

    private fun read(name: String): JsonObject =
      UiCasesTest::class.java.classLoader!!.getResourceAsStream(name)!!.reader().use { JsonParser.parseReader(it).asJsonObject }

    @JvmStatic
    @ParameterizedRobolectricTestRunner.Parameters(name = "{0}")
    fun names(): List<Array<Any>> = cases.map { arrayOf<Any>(it.get("name").asString) }
  }
}
