package com.calmlens.android

import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertIsNotFocused
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.ui.test.junit4.v2.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.test.platform.app.InstrumentationRegistry
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import com.calmlens.Transport
import java.io.Closeable
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The comment box gives up focus, closing the keyboard, once the reader's comment is posted. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class CommentsComposerTest {
  @get:Rule val compose = createEmptyComposeRule()

  private fun respond(json: String) = Transport.Response(201, mapOf("content-type" to listOf("application/json")), json.toByteArray())

  private val thread = """{"threadId":"thr_1","status":"open","postCount":0,"settings":{"signIn":{"sso":true},"reactions":true}}"""

  private fun comment(status: String) =
    """{"id":"post_1","parentId":null,"depth":0,"author":{"authorId":"user_1","name":"Reader"},"body":"Hello","status":"$status",""" +
      """"featured":false,"likes":0,"liked":false,"own":true,"replyCount":0,"createdAt":1765000000000,"editedAt":null}"""

  private fun postAndCheckFocus(status: String, focusedAfter: Boolean) {
    val transport = Transport { request ->
      when {
        request.uri().path.endsWith("/sessions/sso") -> respond("""{"session":"clas_1","expiresAt":4102444800000,"author":{"authorId":"user_1","name":"Reader"}}""")
        request.method() == "GET" -> respond("""{"thread":$thread,"posts":[],"nextCursor":null}""")
        else -> respond(comment(status))
      }
    }
    // On a phone the reader taps, so the window is in touch mode: there, nothing takes the focus the
    // box gives up. With a keyboard or D-pad, focus moves on to the next control instead.
    InstrumentationRegistry.getInstrumentation().setInTouchMode(true)
    ActivityScenario.launch(ComponentActivity::class.java).onActivity { it.setContent {
      CalmLensComments(
        projectId = "proj_1",
        thread = "article-1",
        authorToken = "clat_1",
        baseUrl = "https://api.calmlens.test/v1",
        transport = transport,
        liveTransport = { _, _, _ -> Closeable {} },
      )
    } }
    compose.waitUntil(5_000) { compose.onAllNodes(androidx.compose.ui.test.hasTestTag("comments.composer")).fetchSemanticsNodes().isNotEmpty() }
    compose.onNodeWithTag("comments.composer").performClick()
    compose.onNodeWithTag("comments.composer").performTextReplacement("Hello")
    compose.onNodeWithTag("comments.composer").assertIsFocused()
    compose.onNodeWithTag("comments.post").performClick()
    compose.waitUntil(5_000) { compose.onAllNodes(androidx.compose.ui.test.hasTestTag(if (focusedAfter) "comments.error" else "comment.post_1")).fetchSemanticsNodes().isNotEmpty() }
    compose.waitForIdle()
    if (focusedAfter) compose.onNodeWithTag("comments.composer").assertIsFocused() else compose.onNodeWithTag("comments.composer").assertIsNotFocused()
  }

  @Test
  fun aPostedCommentClosesTheKeyboard() = postAndCheckFocus("published", focusedAfter = false)

  @Test
  fun aRefusedCommentKeepsTheBoxFocusedToChangeIt() = postAndCheckFocus("removed", focusedAfter = true)
}
