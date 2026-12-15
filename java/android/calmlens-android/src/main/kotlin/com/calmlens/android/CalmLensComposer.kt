package com.calmlens.android

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import com.calmlens.Transport
import com.calmlens.app.AppUpload
import com.calmlens.app.CalmLensAppClient
import com.calmlens.app.HumanCheck
import com.calmlens.exception.CalmLensException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** What a submitted [CalmLensComposer] sends to `onSubmit`. */
public data class ComposerSubmission(
  public val text: String,
  public val files: List<PickedFile>,
  public val assetIds: List<String>,
)

/**
 * A native text and media composer for posts, messages, and forms. Uploads attachments directly
 * through an uploader when [uploaderId] is given, or hands text and files to [onSubmit].
 */
@Composable
public fun CalmLensComposer(
  onSubmit: suspend (ComposerSubmission) -> Unit,
  modifier: Modifier = Modifier,
  value: String? = null,
  onValueChange: ((String) -> Unit)? = null,
  defaultValue: String = "",
  placeholder: String? = null,
  maxLength: Int? = null,
  allowEmpty: Boolean = false,
  clearOnSubmit: Boolean = true,
  accept: List<String> = listOf("image/*", "video/*"),
  multiple: Boolean = true,
  maxFiles: Int = 4,
  attachments: Boolean = true,
  uploaderId: String? = null,
  token: String? = null,
  getToken: CalmLensAppClient.UploadTokenProvider? = null,
  tokenUrl: String? = null,
  projectId: String? = null,
  baseUrl: String? = LocalCalmLensBaseUrl.current,
  cdnBaseUrl: String = LocalCalmLensCdnBaseUrl.current,
  humanCheck: HumanCheck? = null,
  transport: Transport? = LocalCalmLensTransport.current,
  filePicker: CalmLensFilePicker? = null,
  messages: CalmLensMessages = CalmLensMessages.composer,
  onCancel: (() -> Unit)? = null,
): Unit {
  val style = LocalCalmLensStyle.current
  val context = LocalContext.current
  val focus = LocalFocusManager.current
  val scope = rememberCoroutineScope()
  val webCheck = remember(cdnBaseUrl) { WebViewHumanCheck(cdnBaseUrl) }
  val resolvedPicker = filePicker ?: rememberSystemFilePicker()
  val currentOnSubmit by rememberUpdatedState(onSubmit)
  val currentOnValueChange by rememberUpdatedState(onValueChange)
  val currentOnCancel by rememberUpdatedState(onCancel)

  var internalText by rememberSaveable { mutableStateOf(defaultValue) }
  val activeText = value ?: internalText
  fun updateText(next: String) {
    val clamped = if (maxLength != null && maxLength > 0 && next.length > maxLength) next.take(maxLength) else next
    if (value == null) internalText = clamped
    currentOnValueChange?.invoke(clamped)
  }

  val files = remember { mutableStateListOf<PickedFile>() }
  var busy by remember { mutableStateOf(false) }
  var errorMessage by remember { mutableStateOf<String?>(null) }
  var attachMenuExpanded by remember { mutableStateOf(false) }

  val effectiveMaxFiles = maxOf(1, maxFiles)
  val accepted = remember(accept) { AcceptedTypes(accept) }
  val availableSources = remember(context, accepted, filePicker) {
    if (filePicker != null) CalmLensFileSource.entries else accepted.available(context, CalmLensFileSource.entries)
  }
  val canSubmit = !busy && (allowEmpty || activeText.trim().isNotEmpty() || files.isNotEmpty())
  val shape = RoundedCornerShape(style.cornerRadius())

  fun addPicked(picked: List<PickedFile>) {
    if (picked.isEmpty()) return
    val limit = if (multiple) effectiveMaxFiles else 1
    if (files.size + picked.size > limit) {
      errorMessage = messages["tooManyAttachments"]
      return
    }
    if (multiple) {
      files.addAll(picked)
    } else {
      files.clear()
      files.add(picked.first())
    }
    errorMessage = null
  }

  Surface(
    modifier = modifier.fillMaxWidth().border(1.dp, if (errorMessage != null) style.dangerBorderColor() else style.borderColor(), shape),
    shape = shape,
    color = style.surface ?: MaterialTheme.colorScheme.surfaceVariant,
  ) {
    Column(Modifier.fillMaxWidth().padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      if (uploaderId != null && humanCheck == null) HumanCheckHost(webCheck)
      if (attachments && files.isNotEmpty()) {
        Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          files.toList().forEachIndexed { index, file ->
            Row(
              Modifier
                .background(style.background ?: MaterialTheme.colorScheme.surface, RoundedCornerShape(50))
                .border(1.dp, style.borderColor(), RoundedCornerShape(50))
                .padding(horizontal = 10.dp, vertical = 4.dp),
              verticalAlignment = Alignment.CenterVertically,
              horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
              Text(file.name, style = MaterialTheme.typography.labelMedium, color = style.textColor())
              TextButton(
                enabled = !busy,
                onClick = { if (index < files.size) files.removeAt(index) },
                modifier = Modifier.size(24.dp).semantics {
                  contentDescription = messages.format("attachmentRemove", "name" to file.name)
                },
              ) {
                Icon(CalmLensVectors.Close, contentDescription = null, modifier = Modifier.size(14.dp), tint = style.textColor())
              }
            }
          }
        }
      }
      OutlinedTextField(
        value = activeText,
        onValueChange = ::updateText,
        modifier = Modifier.fillMaxWidth().testTag("composer.input"),
        placeholder = { Text(placeholder ?: messages["placeholder"]) },
        readOnly = busy,
        isError = errorMessage != null,
        minLines = 2,
      )
      errorMessage?.let {
        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          Icon(CalmLensVectors.AlertCircle, contentDescription = null, modifier = Modifier.size(14.dp), tint = style.dangerColor())
          Text(it, Modifier.testTag("composer.error"), color = style.dangerColor(), style = MaterialTheme.typography.bodySmall)
        }
      }
      Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (attachments && availableSources.isNotEmpty()) {
          val attachDisabled = busy || (!multiple && files.isNotEmpty()) || files.size >= effectiveMaxFiles
          Box {
            TextButton(
              enabled = !attachDisabled,
              onClick = {
                if (availableSources.size <= 1) {
                  val source = availableSources.first()
                  scope.launch {
                    try {
                      addPicked(resolvedPicker.pick(source, multiple && source != CalmLensFileSource.CAMERA, accept))
                    } catch (e: CancellationException) {
                      throw e
                    } catch (_: Exception) {
                      errorMessage = messages["submitFailed"]
                    }
                  }
                } else {
                  attachMenuExpanded = true
                }
              },
              modifier = Modifier.testTag("composer.attach").semantics { contentDescription = messages["attach"] },
            ) {
              Icon(CalmLensVectors.Attach, contentDescription = null, modifier = Modifier.size(18.dp), tint = style.accentColor())
            }
            DropdownMenu(expanded = attachMenuExpanded, onDismissRequest = { attachMenuExpanded = false }) {
              for (source in availableSources) {
                DropdownMenuItem(
                  text = { Text(CalmLensMessages.uploader[sourceLabel(source)]) },
                  leadingIcon = { Icon(sourceVector(source), contentDescription = null, modifier = Modifier.size(18.dp)) },
                  onClick = {
                    attachMenuExpanded = false
                    scope.launch {
                      try {
                        addPicked(resolvedPicker.pick(source, multiple && source != CalmLensFileSource.CAMERA, accept))
                      } catch (e: CancellationException) {
                        throw e
                      } catch (_: Exception) {
                        errorMessage = messages["submitFailed"]
                      }
                    }
                  },
                )
              }
            }
          }
        }
        if (maxLength != null) {
          Text(
            "${activeText.length}/$maxLength",
            color = style.mutedColor(),
            style = MaterialTheme.typography.labelSmall,
          )
        }
        Spacer(Modifier.weight(1f))
        if (currentOnCancel != null) {
          TextButton(
            enabled = !busy,
            onClick = { currentOnCancel?.invoke() },
            modifier = Modifier.testTag("composer.cancel"),
          ) { Text(messages["cancel"]) }
        }
        Button(
          onClick = {
            if (!canSubmit) return@Button
            busy = true
            errorMessage = null
            val submittedText = activeText
            val submittedFiles = files.toList()
            scope.launch {
              try {
                val assetIds = mutableListOf<String>()
                if (uploaderId != null && submittedFiles.isNotEmpty()) {
                  val client = CalmLensAppClient.builder(uploaderId)
                    .projectId(projectId)
                    .baseUrl(baseUrl)
                    .cdnBaseUrl(cdnBaseUrl)
                    .transport(transport)
                    .humanCheck(humanCheck ?: webCheck)
                    .apply {
                      if (token != null) token(token)
                      if (getToken != null) getToken(getToken)
                      if (tokenUrl != null) tokenUrl(tokenUrl)
                    }
                    .build()
                  withContext(Dispatchers.IO) {
                    for (file in submittedFiles) {
                      val uploaded = client.create(AppUpload.ofReopenable(file.name, file.contentType, file.size) { file.open() })
                      assetIds.add(uploaded.id())
                    }
                  }
                }
                currentOnSubmit(ComposerSubmission(submittedText, submittedFiles, assetIds))
                focus.clearFocus()
                if (clearOnSubmit) {
                  updateText("")
                  files.clear()
                }
              } catch (e: CancellationException) {
                throw e
              } catch (e: CalmLensException) {
                errorMessage = if (messages.has(e.code)) messages.error(e.code) else messages["submitFailed"]
              } catch (e: Exception) {
                errorMessage = e.message ?: messages["submitFailed"]
              } finally {
                busy = false
              }
            }
          },
          enabled = canSubmit,
          modifier = Modifier.testTag("composer.submit"),
          colors = style.buttonColors(),
        ) { Text(if (busy) messages["submitting"] else messages["submit"]) }
      }
    }
  }
}
