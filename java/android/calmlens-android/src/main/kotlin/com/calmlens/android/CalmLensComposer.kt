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
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.IconButtonDefaults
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
 * through an uploader when [uploaderId] is given, or hands text and files to [onSubmit]. [accept] lists
 * the file types to offer: asset types, MIME types or extensions, such as `image`, `video/mp4` or `.pdf`.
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
  val webCheck = remember(cdnBaseUrl) { WebViewHumanCheck(cdnBaseUrl) }
  var internalText by rememberSaveable { mutableStateOf(defaultValue) }
  Column(modifier) {
    if (uploaderId != null && humanCheck == null) HumanCheckHost(webCheck)
    ComposerContent(
      text = value ?: internalText,
      onTextChange = {
        if (value == null) internalText = it
        onValueChange?.invoke(it)
      },
      onSubmit = onSubmit,
      options = ComposerOptions(
        messages = messages,
        placeholder = placeholder ?: messages["placeholder"],
        maxLength = maxLength,
        allowEmpty = allowEmpty,
        clearOnSubmit = clearOnSubmit,
        accept = accept,
        multiple = multiple,
        maxFiles = maxFiles,
        attachments = attachments,
        client = uploaderId?.let {
          { composerClient(it, token, getToken, tokenUrl, projectId, baseUrl, cdnBaseUrl, humanCheck ?: webCheck, transport) }
        },
      ),
      filePicker = filePicker,
      onCancel = onCancel,
    )
  }
}

internal fun composerClient(
  uploaderId: String,
  token: String?,
  getToken: CalmLensAppClient.UploadTokenProvider?,
  tokenUrl: String?,
  projectId: String?,
  baseUrl: String?,
  cdnBaseUrl: String,
  humanCheck: HumanCheck,
  transport: Transport?,
): CalmLensAppClient = CalmLensAppClient.builder(uploaderId)
  .projectId(projectId)
  .baseUrl(baseUrl)
  .cdnBaseUrl(cdnBaseUrl)
  .transport(transport)
  .humanCheck(humanCheck)
  .apply {
    if (token != null) token(token)
    if (getToken != null) getToken(getToken)
    if (tokenUrl != null) tokenUrl(tokenUrl)
  }
  .build()

/** What a composer takes and says, for [CalmLensComposer] and the chat's message box. */
internal class ComposerOptions(
  val messages: CalmLensMessages,
  val placeholder: String,
  val submitLabel: String = messages["submit"],
  val submittingLabel: String = messages["submitting"],
  val submitFailed: String = messages["submitFailed"],
  val maxLength: Int? = null,
  val allowEmpty: Boolean = false,
  val clearOnSubmit: Boolean = true,
  val accept: List<String> = emptyList(),
  val multiple: Boolean = true,
  maxFiles: Int = 4,
  val attachments: Boolean = true,
  val enabled: Boolean = true,
  /** Shown when there's nothing to send. Without it the button is disabled until there is. */
  val emptyMessage: String? = null,
  /** One row, as in a chat, which keeps the keyboard open after each message. */
  val inline: Boolean = false,
  /** Uploads the files before `onSubmit`, when there's an uploader. */
  val client: (() -> CalmLensAppClient)? = null,
) {
  val fileLimit: Int = if (multiple) maxOf(1, maxFiles) else 1
}

@Composable
internal fun ComposerContent(
  text: String,
  onTextChange: (String) -> Unit,
  onSubmit: suspend (ComposerSubmission) -> Unit,
  options: ComposerOptions,
  modifier: Modifier = Modifier,
  filePicker: CalmLensFilePicker? = null,
  onCancel: (() -> Unit)? = null,
  onError: ((Exception) -> Unit)? = null,
) {
  val style = LocalCalmLensStyle.current
  val focus = LocalFocusManager.current
  val scope = rememberCoroutineScope()
  val messages = options.messages
  val currentOnSubmit by rememberUpdatedState(onSubmit)
  val currentOnTextChange by rememberUpdatedState(onTextChange)
  val files = remember { mutableStateListOf<PickedFile>() }
  var busy by remember { mutableStateOf(false) }
  var error by remember { mutableStateOf<String?>(null) }

  val empty = text.isBlank() && files.isEmpty()
  val canSubmit = options.enabled && !busy && (options.allowEmpty || options.emptyMessage != null || !empty)

  fun write(next: String) = currentOnTextChange(options.maxLength?.takeIf { it > 0 }?.let(next::take) ?: next)

  fun addPicked(picked: List<PickedFile>) {
    if (picked.isEmpty()) return
    if (!options.multiple) files.clear()
    if (files.size + picked.size > options.fileLimit) {
      error = messages["tooManyAttachments"]
      return
    }
    files.addAll(picked)
    error = null
  }

  fun submit() {
    if (!canSubmit) return
    if (!options.allowEmpty && empty && options.emptyMessage != null) {
      error = options.emptyMessage
      return
    }
    busy = true
    error = null
    val submittedFiles = files.toList()
    scope.launch {
      try {
        val client = if (submittedFiles.isEmpty()) null else options.client?.invoke()
        val assetIds = if (client == null) emptyList() else withContext(Dispatchers.IO) {
          submittedFiles.map { file ->
            client.create(AppUpload.ofReopenable(file.name, file.contentType, file.size) { file.open() }).id()
          }
        }
        currentOnSubmit(ComposerSubmission(text, submittedFiles, assetIds))
        if (!options.inline) focus.clearFocus()
        if (options.clearOnSubmit) {
          write("")
          files.clear()
        }
      } catch (e: CancellationException) {
        throw e
      } catch (e: Exception) {
        error = failureText(e, messages, options.submitFailed)
        onError?.invoke(e)
      } finally {
        busy = false
      }
    }
  }

  val attach: (@Composable () -> Unit)? = if (!options.attachments) null else {
    {
      AttachButton(
        options,
        enabled = options.enabled && !busy && files.size < options.fileLimit,
        filePicker = filePicker,
        onPicked = ::addPicked,
        onFailed = { error = options.submitFailed },
      )
    }
  }

  if (options.inline) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      if (files.isNotEmpty()) ChosenFiles(files, busy, messages)
      error?.let { ProblemText(it, "composer.error") }
      Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        attach?.invoke()
        OutlinedTextField(
          value = text,
          onValueChange = ::write,
          modifier = Modifier.weight(1f).testTag("composer.input"),
          placeholder = { Text(options.placeholder) },
          enabled = options.enabled,
          isError = error != null,
          maxLines = 6,
          shape = RoundedCornerShape(24.dp),
        )
        val label = if (busy) options.submittingLabel else options.submitLabel
        IconButton(
          onClick = ::submit,
          enabled = canSubmit,
          modifier = Modifier.padding(bottom = 4.dp).size(48.dp).testTag("composer.submit").semantics { contentDescription = label },
          colors = IconButtonDefaults.filledIconButtonColors(
            containerColor = style.accentColor(),
            contentColor = style.accentTextColor(),
          ),
        ) {
          if (busy) {
            CircularProgressIndicator(Modifier.size(18.dp), color = style.mutedColor(), strokeWidth = 2.dp)
          } else {
            Icon(CalmLensVectors.Send, contentDescription = null, modifier = Modifier.size(20.dp))
          }
        }
      }
    }
    return
  }

  val shape = RoundedCornerShape(style.cornerRadius())
  Surface(
    modifier = modifier.fillMaxWidth().border(1.dp, if (error != null) style.dangerBorderColor() else style.borderColor(), shape),
    shape = shape,
    color = style.surfaceColor(),
  ) {
    Column(Modifier.fillMaxWidth().padding(10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      if (options.attachments && files.isNotEmpty()) ChosenFiles(files, busy, messages)
      OutlinedTextField(
        value = text,
        onValueChange = ::write,
        modifier = Modifier.fillMaxWidth().testTag("composer.input"),
        placeholder = { Text(options.placeholder) },
        readOnly = busy,
        isError = error != null,
        minLines = 2,
      )
      error?.let { ProblemText(it, "composer.error") }
      Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        attach?.invoke()
        options.maxLength?.let {
          Text("${text.length}/$it", color = style.mutedColor(), style = MaterialTheme.typography.labelSmall)
        }
        Spacer(Modifier.weight(1f))
        if (onCancel != null) {
          TextButton(enabled = !busy, onClick = onCancel, modifier = Modifier.testTag("composer.cancel")) { Text(messages["cancel"]) }
        }
        Button(
          onClick = ::submit,
          enabled = canSubmit,
          modifier = Modifier.testTag("composer.submit"),
          colors = style.buttonColors(),
        ) { Text(if (busy) options.submittingLabel else options.submitLabel) }
      }
    }
  }
}

@Composable
private fun ChosenFiles(files: MutableList<PickedFile>, busy: Boolean, messages: CalmLensMessages) {
  val style = LocalCalmLensStyle.current
  Row(Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    for (file in files.toList()) {
      Row(
        Modifier
          .background(style.background ?: MaterialTheme.colorScheme.surface, RoundedCornerShape(50))
          .border(1.dp, style.borderColor(), RoundedCornerShape(50))
          .padding(horizontal = 10.dp, vertical = 4.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
      ) {
        Text(file.name, style = MaterialTheme.typography.labelMedium, color = style.textColor())
        IconButton(
          enabled = !busy,
          onClick = { files.remove(file) },
          modifier = Modifier.size(24.dp).semantics { contentDescription = messages.format("attachmentRemove", "name" to file.name) },
        ) {
          Icon(CalmLensVectors.Close, contentDescription = null, modifier = Modifier.size(14.dp), tint = style.textColor())
        }
      }
    }
  }
}

@Composable
private fun AttachButton(
  options: ComposerOptions,
  enabled: Boolean,
  filePicker: CalmLensFilePicker?,
  onPicked: (List<PickedFile>) -> Unit,
  onFailed: () -> Unit,
) {
  SourceMenu(options.accept, options.multiple, filePicker, onPicked, onFailed) { open ->
    IconButton(
      enabled = enabled,
      onClick = open,
      modifier = Modifier.size(48.dp).testTag("composer.attach").semantics { contentDescription = options.messages["attach"] },
    ) {
      Icon(CalmLensVectors.Attach, contentDescription = null, modifier = Modifier.size(20.dp))
    }
  }
}

/** A button that picks files: from the only source there is, or from a menu of them. */
@Composable
internal fun SourceMenu(
  accept: List<String>,
  multiple: Boolean,
  filePicker: CalmLensFilePicker?,
  onPicked: (List<PickedFile>) -> Unit,
  onFailed: () -> Unit,
  modifier: Modifier = Modifier,
  sources: List<CalmLensFileSource> = CalmLensFileSource.entries,
  labels: CalmLensMessages = CalmLensMessages.uploader,
  button: @Composable (open: () -> Unit) -> Unit,
) {
  val context = LocalContext.current
  val scope = rememberCoroutineScope()
  val picker = filePicker ?: rememberSystemFilePicker()
  val offered = remember(context, accept, sources, filePicker) {
    if (filePicker != null) sources else AcceptedTypes(accept).available(context, sources)
  }
  val currentOnPicked by rememberUpdatedState(onPicked)
  val currentOnFailed by rememberUpdatedState(onFailed)
  var expanded by remember { mutableStateOf(false) }

  fun pick(source: CalmLensFileSource) {
    scope.launch {
      try {
        currentOnPicked(picker.pick(source, multiple && source != CalmLensFileSource.CAMERA, accept))
      } catch (e: CancellationException) {
        throw e
      } catch (_: Exception) {
        currentOnFailed()
      }
    }
  }

  if (offered.isEmpty()) return
  Box(modifier) {
    button { if (offered.size == 1) pick(offered.first()) else expanded = true }
    DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
      for (source in offered) {
        DropdownMenuItem(
          text = { Text(labels[sourceLabel(source)]) },
          leadingIcon = { Icon(sourceVector(source), contentDescription = null, modifier = Modifier.size(18.dp)) },
          onClick = {
            expanded = false
            pick(source)
          },
        )
      }
    }
  }
}
