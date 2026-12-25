package com.calmlens.android

import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertIsNotSelected
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.assertTextContains
import androidx.compose.ui.test.junit4.v2.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextReplacement
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** What the shared UI cases don't check of the chat. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class ChatTest {
  @get:Rule val compose = createComposeRule()

  @Test
  fun theReadersOwnReactionIsSelected() {
    val item = ChatItem("m1", text = "Hello", reactions = listOf(ChatReaction("😂", mine = true), ChatReaction("👍", count = 2)))
    compose.setContent { CalmLensChat(listOf(item), onReact = { _, _ -> }) }
    compose.onNodeWithTag("chat.message.m1.react").assert(SemanticsMatcher.keyIsDefined(SemanticsActions.Expand)).performClick()
    compose.onNodeWithTag("chat.message.m1.react").assert(SemanticsMatcher.keyIsDefined(SemanticsActions.Collapse))
    compose.onNodeWithTag("chat.message.m1.react.1").assertIsSelected()
    compose.onNodeWithTag("chat.message.m1.react.4").assertIsNotSelected()
  }

  @Test
  fun theMessageBoxStartsWithItsDefaultValueAndKeepsWhatIsWritten() {
    val composer = mutableStateOf(ChatComposerOptions(defaultValue = "Hi Sam"))
    compose.setContent { CalmLensChat(emptyList(), composer = composer.value, onSend = {}) }
    compose.onNodeWithTag("composer.input").assertTextContains("Hi Sam")
    compose.onNodeWithTag("composer.input").performTextReplacement("Hello Sam")
    compose.runOnIdle { composer.value = ChatComposerOptions(defaultValue = "Something else") }
    compose.onNodeWithTag("composer.input").assertTextContains("Hello Sam")
  }
}
