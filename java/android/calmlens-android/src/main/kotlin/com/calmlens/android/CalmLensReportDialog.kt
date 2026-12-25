package com.calmlens.android

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.RadioButtonDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** A reason to choose in a [CalmLensReportDialog]. */
public data class ReportReason(
  public val id: String,
  public val label: String,
  /** Asks for more detail before the report can be sent. */
  public val noteRequired: Boolean = false,
) {
  public companion object {
    /** The usual reasons, worded by [messages]. */
    @JvmStatic
    @JvmOverloads
    public fun defaults(messages: CalmLensMessages = CalmLensMessages.report): List<ReportReason> =
      listOf("harassment", "hate", "sexual", "violence", "selfHarm", "scam", "fake", "other").map {
        ReportReason(it, messages[it], noteRequired = it == "other")
      }
  }
}

/** What someone reported. */
public data class ReportSubmission(
  /** The chosen reason's `id`. */
  public val reason: String,
  /** What the reader added, or an empty string. */
  public val note: String,
  /** What's being reported, as the dialog was given it. */
  public val subject: String?,
)

/**
 * A dialog where someone says what's wrong with a post, a message or a person. It shows for as long
 * as your app composes it, and starts empty each time:
 *
 * ```kotlin
 * reported?.let { message ->
 *   CalmLensReportDialog(onReport = { api.report(it) }, onClose = { reported = null }, subject = message.assetId)
 * }
 * ```
 *
 * Test tags follow the SDK's UI contract: `report.reason.<id>`, `report.note`, `report.error`,
 * `report.submit`, `report.cancel` and `report.close`.
 *
 * @param onReport sends the report through your server. An exception keeps the dialog open and shows its message
 * @param onClose the reader pressed Cancel, Close or the system's back. Stop composing the dialog here
 * @param subject what's being reported, such as an asset ID. It's passed back to [onReport]
 * @param reasons your own reasons, in place of the usual ones
 * @param noteMaxLength the longest note, in characters
 */
@Composable
public fun CalmLensReportDialog(
  onReport: suspend (ReportSubmission) -> Unit,
  onClose: () -> Unit,
  modifier: Modifier = Modifier,
  subject: String? = null,
  reasons: List<ReportReason>? = null,
  noteMaxLength: Int = 1000,
  messages: CalmLensMessages = CalmLensMessages.report,
  onError: ((Exception) -> Unit)? = null,
) {
  val style = LocalCalmLensStyle.current
  Dialog(onDismissRequest = onClose) {
    Surface(
      modifier.fillMaxWidth(),
      shape = RoundedCornerShape(style.radius ?: 24.dp),
      color = style.background ?: MaterialTheme.colorScheme.surface,
      contentColor = style.textColor(),
    ) {
      ReportForm(onReport, onClose, subject, reasons ?: ReportReason.defaults(messages), noteMaxLength, messages, onError)
    }
  }
}

@Composable
private fun ReportForm(
  onReport: suspend (ReportSubmission) -> Unit,
  onClose: () -> Unit,
  subject: String?,
  reasons: List<ReportReason>,
  noteMaxLength: Int,
  messages: CalmLensMessages,
  onError: ((Exception) -> Unit)?,
) {
  val style = LocalCalmLensStyle.current
  val scope = rememberCoroutineScope()
  var chosenId by rememberSaveable { mutableStateOf<String?>(null) }
  var note by rememberSaveable { mutableStateOf("") }
  var error by remember { mutableStateOf<String?>(null) }
  var busy by remember { mutableStateOf(false) }
  var done by rememberSaveable { mutableStateOf(false) }
  val chosen = reasons.firstOrNull { it.id == chosenId }

  fun submit() {
    if (busy) return
    val trimmed = note.trim()
    error = when {
      chosen == null -> messages["reasonRequired"]
      chosen.noteRequired && trimmed.isEmpty() -> messages["noteRequired"]
      else -> null
    }
    if (chosen == null || error != null) return
    busy = true
    scope.launch {
      try {
        onReport(ReportSubmission(chosen.id, trimmed, subject))
        done = true
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        error = failureText(e, messages, messages["failed"])
        onError?.invoke(e)
      } finally {
        busy = false
      }
    }
  }

  Column(Modifier.verticalScroll(rememberScrollState()).padding(24.dp), verticalArrangement = Arrangement.spacedBy(16.dp)) {
    Text(
      messages[if (done) "thanksTitle" else "title"],
      Modifier.testTag("report.title").semantics {
        heading()
        liveRegion = LiveRegionMode.Polite
      },
      style = MaterialTheme.typography.titleLarge,
    )
    if (done) {
      Text(messages["thanks"], Modifier.testTag("report.thanks"))
      Button(onClick = onClose, modifier = Modifier.align(Alignment.End).testTag("report.close"), colors = style.buttonColors()) {
        Text(messages["close"])
      }
      return@Column
    }
    Column(Modifier.selectableGroup()) {
      Text(messages["reasonLabel"], color = style.mutedColor(), style = MaterialTheme.typography.labelLarge)
      for (reason in reasons) {
        Row(
          Modifier.fillMaxWidth().heightIn(min = 48.dp).testTag("report.reason.${reason.id}").selectable(
            selected = reason.id == chosenId,
            role = Role.RadioButton,
            onClick = {
              chosenId = reason.id
              error = null
            },
          ),
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
          RadioButton(
            selected = reason.id == chosenId,
            onClick = null,
            colors = RadioButtonDefaults.colors(selectedColor = style.accentColor(), unselectedColor = style.mutedColor()),
          )
          Text(reason.label)
        }
      }
    }
    OutlinedTextField(
      value = note,
      onValueChange = {
        note = it.take(noteMaxLength)
        error = null
      },
      modifier = Modifier.fillMaxWidth().testTag("report.note"),
      label = { Text(messages[if (chosen?.noteRequired == true) "note" else "noteOptional"]) },
      minLines = 2,
      maxLines = 6,
    )
    error?.let { ProblemText(it, "report.error") }
    Row(Modifier.align(Alignment.End), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      TextButton(onClick = onClose, modifier = Modifier.testTag("report.cancel")) { Text(messages["cancel"]) }
      Button(
        onClick = ::submit,
        enabled = !busy,
        modifier = Modifier.testTag("report.submit"),
        colors = style.buttonColors(),
      ) { Text(messages["submit"]) }
    }
  }
}
