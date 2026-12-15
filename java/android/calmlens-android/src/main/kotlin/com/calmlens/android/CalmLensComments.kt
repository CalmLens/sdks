package com.calmlens.android

import android.content.ActivityNotFoundException
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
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
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.semantics.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.calmlens.ErrorCodes
import com.calmlens.Transport
import com.calmlens.app.AppUpload
import com.calmlens.app.AuthorRestriction
import com.calmlens.app.CalmLensCommentsClient
import com.calmlens.app.Comment
import com.calmlens.app.CommentAttachment
import com.calmlens.app.CommentLiveMessage
import com.calmlens.app.CommentThread
import com.calmlens.app.HumanCheck
import com.calmlens.exception.CalmLensException
import java.text.DateFormat
import java.util.Date
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * A comment thread for a project with native apps on: the thread's comments and replies, likes, edits,
 * reports, a composer for signed-in readers, and the project's human check when it asks for one.
 *
 * Readers sign in with a client token your server signs for its signed-in user
 * (`clientTokens.sign` with `author` enabled); without one the thread is read-only. While it's shown, the view keeps a
 * live connection to the thread, as the comments widget does, so comments others post, edits,
 * removals, the count and the thread closing appear without reloading. Element test tags (also resource
 * IDs) follow the SDK's UI contract: `comments.composer`, `comments.post`, `comment.<id>.like` and
 * so on.
 *
 * @param thread the thread's key, such as the article's ID
 * @param projectId the project ID, or null when passing a static `clct_` token
 * @param token the reader's client token (`clct_…`), or null for a signed-out reader
 * @param getToken fetches a client token for the reader
 * @param tokenUrl endpoint URL to `POST` `{ "projectId" }` and read `{ "token" }`
 * @param namespace thread namespace within this project, or null for the default
 * @param baseUrl the API, `https://api.calmlens.com/v1` by default
 * @param cdnBaseUrl the CDN, for the human check
 * @param messages the text, to translate or reword it
 * @param humanCheck runs the human check; a WebView by default
 * @param transport sends the requests; the platform's HTTP by default
 * @param live whether to show others' comments, edits and removals as they happen
 * @param liveTransport opens the live connection; OkHttp by default
 * @param imageLoader loads comment attachment previews; the platform's HTTP by default
 * @param onCommentPosted called with each comment or reply the reader posts, with its `status()`:
 *   `published`, `limited`, `pending`, or `removed` when moderation refused it. A refused comment
 *   isn't shown: its text stays in the comment box with a notice.
 */
@Composable
public fun CalmLensComments(
  thread: String,
  modifier: Modifier = Modifier,
  projectId: String? = null,
  token: String? = null,
  getToken: (suspend () -> String)? = null,
  tokenUrl: String? = null,
  namespace: String? = null,
  url: String? = null,
  title: String? = null,
  baseUrl: String? = LocalCalmLensBaseUrl.current,
  cdnBaseUrl: String = LocalCalmLensCdnBaseUrl.current,
  messages: CalmLensMessages = CalmLensMessages.comments,
  humanCheck: HumanCheck? = null,
  transport: Transport? = LocalCalmLensTransport.current,
  live: Boolean = true,
  liveTransport: CalmLensLiveTransport? = LocalCalmLensLiveTransport.current,
  imageLoader: CalmLensImageLoader = LocalCalmLensImageLoader.current,
  onCommentPosted: (Comment) -> Unit = {},
) {
  val resolvedProjectId = remember(projectId, token) {
    projectId ?: decodeClientTokenProjectId(token)
      ?: throw CalmLensException.of(ErrorCodes.SDK_INVALID_CONFIG, "projectId (or a static clct_ token) is required")
  }
  val webCheck = remember(cdnBaseUrl, resolvedProjectId) { WebViewHumanCheck(cdnBaseUrl, resolvedProjectId) }
  val client = remember(resolvedProjectId, namespace, baseUrl, transport, humanCheck, token, getToken, tokenUrl) {
    CalmLensCommentsClient.builder(resolvedProjectId).namespace(namespace).baseUrl(baseUrl).transport(transport).humanCheck(humanCheck ?: webCheck).build()
  }
  val currentOnCommentPosted by rememberUpdatedState(onCommentPosted)
  var savedDraft by rememberSaveable(resolvedProjectId, namespace, thread) { mutableStateOf("") }
  var savedReplyDraft by rememberSaveable(resolvedProjectId, namespace, thread) { mutableStateOf("") }
  var savedEditDraft by rememberSaveable(resolvedProjectId, namespace, thread) { mutableStateOf("") }
  val state = remember(client, thread) {
    CommentsState(client, thread, url, title).apply {
      if (savedDraft.isNotEmpty()) draft = savedDraft
      if (savedReplyDraft.isNotEmpty()) replyDraft = savedReplyDraft
      if (savedEditDraft.isNotEmpty()) editDraft = savedEditDraft
    }
  }
  LaunchedEffect(state.draft, state.replyDraft, state.editDraft) {
    savedDraft = state.draft
    savedReplyDraft = state.replyDraft
    savedEditDraft = state.editDraft
  }
  val scope = rememberCoroutineScope()

  LaunchedEffect(state, url, title) {
    state.threadUrl = url
    state.threadTitle = title
  }
  LaunchedEffect(state, token, getToken, tokenUrl, live) {
    state.load(token, getToken, tokenUrl, transport, resolvedProjectId)
    if (live) state.listen(liveTransport ?: OkHttpLiveTransport)
  }

  ProjectStyle(state.thread?.theme()) {
    val style = LocalCalmLensStyle.current
    Column(
      modifier.fillMaxWidth().background(style.background ?: Color.Transparent).padding(16.dp),
      verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
      if (humanCheck == null) HumanCheckHost(webCheck)
      when {
        state.loadFailed -> {
          Text(messages["loadFailed"], Modifier.testTag("comments.load-failed"), color = style.dangerColor())
          TextButton(onClick = { scope.launch { state.load(token, getToken, tokenUrl, transport, resolvedProjectId) } }, Modifier.testTag("comments.retry")) {
            Text(messages["retry"])
          }
        }
        state.thread == null -> Text(messages["loading"], Modifier.testTag("comments.loading"))
        else -> Loaded(state, messages, scope, imageLoader) { currentOnCommentPosted(it) }
      }
    }
  }
}

@Composable
private fun Loaded(
  state: CommentsState,
  messages: CalmLensMessages,
  scope: CoroutineScope,
  imageLoader: CalmLensImageLoader,
  onCommentPosted: (Comment) -> Unit,
) {
  val thread = state.thread ?: return
  val style = LocalCalmLensStyle.current
  val count = thread.postCount()
  var expanded by remember { mutableStateOf(false) }
  val orders = mapOf("newest" to messages["sortNewest"], "oldest" to messages["sortOldest"], "top" to messages["sortTop"])
  Box {
    TextButton(onClick = { expanded = true }, enabled = !state.busy, modifier = Modifier.testTag("comments.sort")) {
      Text(messages["sort"] + " " + orders[state.order ?: thread.sort()])
    }
    DropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
      for ((order, label) in orders) DropdownMenuItem(text = { Text(label) }, onClick = {
        expanded = false
        scope.launch { state.sort(order) }
      })
    }
  }
  Text(
    if (count == 1L) messages["commentCountOne"] else messages.format("commentCount", "count" to count),
    Modifier.testTag("comments.count"),
    color = style.textColor(),
    style = MaterialTheme.typography.titleMedium,
  )
  when {
    !thread.isOpen() -> Text(messages["closed"], Modifier.testTag("comments.closed"))
    // A suspended or banned reader can't post or reply.
    state.signedIn && state.restriction != null ->
      Text(restrictionNotice(state.restriction?.until(), messages), Modifier.testTag("comments.restricted"), color = style.mutedColor())
    state.signedIn -> Composer(state, messages, scope, onCommentPosted)
    else -> Text(messages["signInPrompt"], Modifier.testTag("comments.sign-in-prompt"))
  }
  state.error?.let { Text(messages.error(it), Modifier.testTag("comments.error"), color = style.dangerColor()) }
  if (state.comments.isEmpty()) Text(messages["empty"], Modifier.testTag("comments.empty"))
  for (comment in state.comments) CommentItem(comment, state, thread, messages, scope, imageLoader, onCommentPosted)
  if (state.nextCursor != null) {
    TextButton(onClick = { scope.launch { state.loadMore() } }, Modifier.testTag("comments.load-more")) { Text(messages["loadMore"]) }
  }
  if (thread.branding()) {
    val uriHandler = LocalUriHandler.current
    Text(
      messages["poweredBy"],
      Modifier.fillMaxWidth()
        .clickable(role = Role.Button) { uriHandler.openUri(BRANDING_URL) }
        .semantics { role = Role.Button }
        .testTag("comments.powered-by"),
      color = style.mutedColor(),
      style = MaterialTheme.typography.labelSmall,
      textAlign = TextAlign.End,
    )
  }
}

/** A suspension says when it ends; a ban doesn't end. */
private fun restrictionNotice(until: Long?, messages: CalmLensMessages) =
  if (until == null) messages["author/restricted"] else messages.format("restrictedUntil", "until" to formatTime(until))

/** A comment's time, or a suspension's end, in the reader's language: a medium date and a short time, as the widget shows it. */
internal fun formatTime(millis: Long): String = DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(millis))

/** Where the "Comments by CalmLens" link goes. */
private const val BRANDING_URL = "https://calmlens.com/comments"

@Composable
private fun Composer(state: CommentsState, messages: CalmLensMessages, scope: CoroutineScope,
  onCommentPosted: (Comment) -> Unit, parent: String? = null) {
  val focus = LocalFocusManager.current
  val context = LocalContext.current
  val style = LocalCalmLensStyle.current
  val files = state.files[parent].orEmpty()
  val picker = rememberSystemFilePicker()
  val attachmentAccept = remember { listOf("image/*", "video/*") }
  val availableSources = remember(context) { AcceptedTypes(attachmentAccept).available(context, CalmLensFileSource.entries) }
  var attachMenuExpanded by remember { mutableStateOf(false) }

  fun addPicked(picked: List<PickedFile>) {
    if (picked.isEmpty()) return
    if (files.size + picked.size > 4) state.error = "post-attachments/too-many"
    else if (picked.any { it.size > 50 * 1024 * 1024 }) state.error = "file/too-large"
    else if (picked.any { !it.contentType.startsWith("image/") && !it.contentType.startsWith("video/") }) state.error = "file/type"
    else state.files[parent] = files + picked
  }

  val text = if (parent == null) state.draft else state.replyDraft
  val shape = RoundedCornerShape(style.cornerRadius())
  Surface(
    modifier = Modifier.fillMaxWidth().border(1.dp, style.borderColor(), shape),
    shape = shape,
    color = style.surface ?: MaterialTheme.colorScheme.surfaceVariant,
  ) {
    Column(Modifier.fillMaxWidth().padding(8.dp)) {
      OutlinedTextField(
        value = text,
        onValueChange = { if (parent == null) state.draft = it else state.replyDraft = it },
        modifier = Modifier.fillMaxWidth().testTag(if (parent == null) "comments.composer" else "comment.$parent.reply-input"),
        placeholder = { Text(messages[if (parent == null) "composerPlaceholder" else "replyPlaceholder"]) },
        readOnly = state.busy, minLines = 2,
      )
      files.forEachIndexed { index, file ->
        TextButton(enabled = !state.busy, onClick = { state.files[parent] = files.filterIndexed { i, _ -> i != index } }) {
          Text(messages.format("attachmentRemove", "name" to file.name))
        }
      }
      FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
        if (state.thread?.attachmentUploaderId() != null) {
          Box {
            TextButton(
              enabled = !state.busy && files.size < 4,
              onClick = {
                if (availableSources.size <= 1) {
                  val source = availableSources.firstOrNull() ?: CalmLensFileSource.FILES
                  scope.launch {
                    try {
                      addPicked(picker.pick(source, true, attachmentAccept))
                    } catch (_: Exception) {
                      state.error = "upload/failed"
                    }
                  }
                } else {
                  attachMenuExpanded = true
                }
              },
              modifier = Modifier.testTag(if (parent == null) "comments.attach" else "comment.$parent.reply-attach"),
            ) {
              Text(messages["attach"])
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
                        addPicked(picker.pick(source, source != CalmLensFileSource.CAMERA, attachmentAccept))
                      } catch (_: Exception) {
                        state.error = "upload/failed"
                      }
                    }
                  },
                )
              }
            }
          }
        }
        if (parent != null) TextButton(enabled = !state.busy, onClick = { state.replyingTo = null }) { Text(messages["cancel"]) }
        Button(
          onClick = {
            scope.launch {
              val posted = (if (parent == null) state.post() else state.postReply(parent)) ?: return@launch
              if (posted.status() != "removed") focus.clearFocus()
              onCommentPosted(posted)
            }
          },
          enabled = text.isNotBlank() && !state.busy,
          modifier = Modifier.testTag(if (parent == null) "comments.post" else "comment.$parent.reply-post"),
          colors = style.buttonColors(),
        ) { Text(if (state.busy) messages["posting"] else messages["post"]) }
      }
    }
  }
}

@Composable
private fun CommentItem(
  comment: Comment,
  state: CommentsState,
  thread: CommentThread,
  messages: CalmLensMessages,
  scope: CoroutineScope,
  imageLoader: CalmLensImageLoader,
  onCommentPosted: (Comment) -> Unit,
) {
  val id = comment.id()
  val removed = comment.status() == "removed" || comment.status() == "deleted"
  val style = LocalCalmLensStyle.current
  Column(Modifier.fillMaxWidth().padding(start = (comment.depth() * 16).dp).testTag("comment.$id")) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      val avatarUrl = comment.authorAvatarUrl()?.takeIf { it.isNotBlank() }
      Box(
        Modifier.size(24.dp).clip(CircleShape).background(style.surfaceColor()),
        contentAlignment = Alignment.Center,
      ) {
        if (avatarUrl != null) {
          RemoteImage(avatarUrl, null, imageLoader, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        } else {
          Text(
            comment.authorName().take(1).uppercase(),
            color = style.mutedColor(),
            style = MaterialTheme.typography.labelSmall,
            fontWeight = FontWeight.SemiBold,
          )
        }
      }
      Text(comment.authorName(), Modifier.testTag("comment.$id.author"), color = style.textColor(), style = MaterialTheme.typography.labelLarge)
      if (comment.body() != null) {
        Text(formatTime(comment.createdAt()), Modifier.testTag("comment.$id.time"), color = style.mutedColor(), style = MaterialTheme.typography.labelSmall)
      }
      if (comment.editedAt() != null) Text(messages["edited"], color = style.mutedColor(), style = MaterialTheme.typography.labelSmall)
      if (comment.featured()) Text(messages["featured"], color = style.accentColor(), style = MaterialTheme.typography.labelSmall)
      if (comment.own() && comment.status() == "limited") {
        Text(messages["limited"], Modifier.testTag("comment.$id.limited"), color = style.warningColor(), style = MaterialTheme.typography.labelSmall)
      }
    }
    val body = when (comment.status()) {
      "removed" -> messages["removedPlaceholder"]
      "deleted" -> messages["deletedPlaceholder"]
      else -> comment.body() ?: ""
    }
    if (state.editing == id) {
      OutlinedTextField(state.editDraft, { state.editDraft = it }, Modifier.fillMaxWidth().testTag("comment.$id.edit-input"))
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(onClick = { scope.launch { state.saveEdit(id) } }, Modifier.testTag("comment.$id.save"), enabled = state.editDraft.isNotBlank()) {
          Text(messages["save"])
        }
        TextButton(onClick = { state.editing = null }, Modifier.testTag("comment.$id.cancel")) { Text(messages["cancel"]) }
      }
    } else {
      Text(body, Modifier.testTag("comment.$id.body"), color = if (removed) style.mutedColor() else style.textColor())
      if (!removed && comment.attachments().isNotEmpty()) {
        CommentAttachments(id, comment.attachments(), messages, imageLoader)
      }
    }
    if (comment.status() == "pending") {
      Text(messages["pendingNote"], Modifier.testTag("comment.$id.note"), style = MaterialTheme.typography.bodySmall)
    }
    if (!removed) {
      Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
        if (thread.reactions()) {
          val like = messages["like"]
          val likes = messages.format("likes", "count" to comment.likes())
          TextButton(
            onClick = { scope.launch { state.toggleLike(comment) } },
            enabled = state.signedIn && !comment.own(),
            modifier = Modifier.testTag("comment.$id.like").semantics {
              contentDescription = like
              stateDescription = likes
              selected = comment.liked()
            },
          ) { Text(if (comment.likes() > 0) "$like · $likes" else like) }
        }
        if (state.signedIn && state.restriction == null && thread.isOpen() && comment.depth() == 0) {
          TextButton(onClick = { state.replyingTo = id }, Modifier.testTag("comment.$id.reply")) { Text(messages["reply"]) }
        }
        if (comment.own()) {
          TextButton(onClick = { state.startEdit(comment) }, Modifier.testTag("comment.$id.edit")) { Text(messages["edit"]) }
          TextButton(onClick = { state.confirmingDelete = id }, Modifier.testTag("comment.$id.delete")) { Text(messages["delete"]) }
        } else if (state.signedIn) {
          var moreMenuExpanded by remember(id) { mutableStateOf(false) }
          Box {
            TextButton(
              onClick = { moreMenuExpanded = true },
              modifier = Modifier.testTag("comment.$id.more").semantics {
                contentDescription = messages["moreActions"]
              },
            ) {
              Icon(CalmLensVectors.More, contentDescription = null, modifier = Modifier.size(18.dp))
            }
            DropdownMenu(expanded = moreMenuExpanded, onDismissRequest = { moreMenuExpanded = false }) {
              DropdownMenuItem(
                text = { Text(messages["report"]) },
                modifier = Modifier.testTag("comment.$id.report"),
                onClick = {
                  moreMenuExpanded = false
                  scope.launch { state.report(id) }
                },
              )
            }
          }
        }
      }
    }
    if (state.confirmingDelete == id) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(messages["deleteConfirm"])
        Button(onClick = { scope.launch { state.delete(id) } }, Modifier.testTag("comment.$id.confirm-delete")) { Text(messages["delete"]) }
        TextButton(onClick = { state.confirmingDelete = null }) { Text(messages["cancel"]) }
      }
    }
    if (state.reported.contains(id)) Text(messages["reported"], Modifier.testTag("comment.$id.reported"))
    if (state.replyingTo == id) Composer(state, messages, scope, onCommentPosted, id)
    for (reply in comment.replies()) CommentItem(reply, state, thread, messages, scope, imageLoader, onCommentPosted)
    val remainingReplies = comment.replyCount() - comment.replies().size
    if (remainingReplies > 0) {
      val label = when {
        remainingReplies == 1L && messages.has("moreRepliesOne") -> messages["moreRepliesOne"]
        messages.has("moreReplies") -> messages.format("moreReplies", "count" to remainingReplies)
        else -> "Show $remainingReplies more"
      }
      TextButton(
        onClick = { scope.launch { state.loadReplies(id) } },
        enabled = !state.loadingReplies.contains(id),
        modifier = Modifier.padding(start = ((comment.depth() + 1) * 16).dp).testTag("comment.$id.more-replies"),
      ) { Text(label) }
    }
  }
}

@Composable
private fun CommentAttachments(
  commentId: String,
  attachments: List<CommentAttachment>,
  messages: CalmLensMessages,
  imageLoader: CalmLensImageLoader,
) {
  val uriHandler = LocalUriHandler.current
  val style = LocalCalmLensStyle.current
  val shape = RoundedCornerShape(style.cornerRadius())
  Row(
    Modifier.fillMaxWidth().padding(top = 6.dp).horizontalScroll(rememberScrollState()),
    horizontalArrangement = Arrangement.spacedBy(8.dp),
  ) {
    for (attachment in attachments) {
      val video = attachment.type() == "video"
      val label = messages[if (video) "attachmentVideo" else "attachmentImage"]
      val open = {
        try {
          uriHandler.openUri(attachment.url())
        } catch (_: ActivityNotFoundException) {
        }
      }
      Box(
        Modifier
          .size(120.dp)
          .clip(shape)
          .background(style.surfaceColor())
          .clickable(role = Role.Button) { open() }
          .clearAndSetSemantics {
            contentDescription = label
            role = Role.Button
            onClick { open(); true }
            testTag = "comment.$commentId.attachment.${attachment.assetId()}"
          },
        contentAlignment = Alignment.Center,
      ) {
        RemoteImage(attachment.previewUrl(), null, imageLoader, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        if (video) {
          Box(
            Modifier.background(Color.Black.copy(alpha = 0.55f), RoundedCornerShape(50)).padding(horizontal = 10.dp, vertical = 4.dp),
          ) {
            Icon(CalmLensVectors.Play, contentDescription = null, tint = Color.White, modifier = Modifier.size(16.dp))
          }
        }
      }
    }
  }
}

/** The thread as the view shows it; every request runs off the main thread. */
internal class CommentsState(
  private val client: CalmLensCommentsClient,
  private val threadKey: String,
  var threadUrl: String? = null,
  var threadTitle: String? = null,
) {
  var thread by mutableStateOf<CommentThread?>(null)
  val comments = mutableStateListOf<Comment>()
  var nextCursor by mutableStateOf<String?>(null)
  var loadFailed by mutableStateOf(false)
  var signedIn by mutableStateOf(false)
  var order by mutableStateOf<String?>(null)
  val files = mutableStateMapOf<String?, List<PickedFile>>()
  var draft by mutableStateOf("")
  var replyDraft by mutableStateOf("")
  var editDraft by mutableStateOf("")
  var replyingTo by mutableStateOf<String?>(null)
  var editing by mutableStateOf<String?>(null)
  var confirmingDelete by mutableStateOf<String?>(null)
  val reported = mutableStateListOf<String>()
  var busy by mutableStateOf(false)
  var error by mutableStateOf<String?>(null)
  private val replyCursors = mutableStateMapOf<String, String?>()
  val loadingReplies = mutableStateListOf<String>()

  /** The signed-in reader's suspension or ban: the composer gives way to a notice. */
  var restriction by mutableStateOf<AuthorRestriction?>(null)

  private suspend fun <T> io(block: () -> T): T = withContext(Dispatchers.IO) { block() }

  /** Runs [block], showing its failure's message; returns null when it failed. */
  private suspend fun <T> attempt(block: () -> T): T? {
    error = null
    return try {
      io(block)
    } catch (failure: CalmLensException) {
      // Suspended or banned since the thread loaded.
      if (failure.code == ErrorCodes.AUTHOR_RESTRICTED) restriction = AuthorRestriction.fromDetails(failure.details)
      else error = failure.code
      null
    }
  }

  suspend fun load(token: String?, getToken: (suspend () -> String)?, tokenUrl: String?, transport: Transport?, projectId: String) {
    loadFailed = false
    try {
      if (!client.isSignedIn()) {
        val resolvedToken = when {
          token != null -> token
          getToken != null -> getToken()
          tokenUrl != null -> io { fetchClientTokenFromUrl(transport, tokenUrl, projectId) }
          else -> null
        }
        if (resolvedToken != null) io { client.signIn(resolvedToken) }
      }
      signedIn = client.isSignedIn()
      val page = io { client.list(threadKey, order, null, null) }
      thread = page.thread()
      comments.clear()
      comments.addAll(page.posts())
      nextCursor = page.nextCursor()
      restriction = page.restriction()
    } catch (failure: CalmLensException) {
      loadFailed = true
    }
  }

  suspend fun sort(value: String) {
    if (busy) return
    busy = true
    try {
      val page = attempt { client.list(threadKey, value, null, null) } ?: return
      order = value
      thread = page.thread()
      comments.clear()
      comments.addAll(page.posts())
      nextCursor = page.nextCursor()
      restriction = page.restriction()
    } finally { busy = false }
  }

  private suspend fun submit(parent: String?, body: String): Comment? {
    if (busy) return null
    busy = true
    try {
      val uploads = files[parent].orEmpty().map { file ->
        AppUpload.ofReopenable(file.name, file.contentType, file.size) { file.open() }
      }
      val result = attempt { client.post(threadKey, parent, body, uploads, threadUrl, threadTitle) }
      if (result != null && result.status() != "removed") files.remove(parent)
      return result
    } catch (failure: kotlinx.coroutines.CancellationException) {
      throw failure
    } catch (_: Exception) {
      error = "upload/failed"
      return null
    } finally { busy = false }
  }

  suspend fun loadMore() {
    if (busy) return
    val cursor = nextCursor ?: return
    val requestedOrder = order
    busy = true
    try {
      val page = attempt { client.list(threadKey, requestedOrder, cursor, null) } ?: return
      if (requestedOrder != order || cursor != nextCursor) return
      thread = page.thread()
      comments.addAll(page.posts().filter { added -> comments.none { it.id() == added.id() } })
      nextCursor = page.nextCursor()
    } finally { busy = false }
  }

  suspend fun loadReplies(parentId: String) {
    if (loadingReplies.contains(parentId)) return
    loadingReplies.add(parentId)
    try {
      val cursor = replyCursors[parentId]
      val page = attempt { client.list(threadKey, order, cursor, parentId) } ?: return
      replyCursors[parentId] = page.nextCursor()
      replace(parentId) { current ->
        val existingIds = current.replies().mapTo(mutableSetOf()) { it.id() }
        val merged = current.replies() + page.posts().filter { existingIds.add(it.id()) }
        current.withReplies(merged, maxOf(current.replyCount(), merged.size.toLong()))
      }
    } finally {
      loadingReplies.remove(parentId)
    }
  }

  suspend fun post(): Comment? {
    val body = draft.trim()
    val posted = submit(null, body)
    if (posted == null) return null
    if (posted.status() == "removed") {
      // Refused: the text stays in the box so the reader can change it, and nobody sees it.
      error = "refused"
      return posted
    }
    draft = ""
    show(posted)
    return posted
  }

  suspend fun postReply(parentId: String): Comment? {
    val body = replyDraft.trim()
    val posted = submit(parentId, body)
    if (posted == null) return null
    if (posted.status() == "removed") {
      error = "refused"
      return posted
    }
    show(posted)
    replyDraft = ""
    replyingTo = null
    return posted
  }

  /**
   * Shows the reader's new comment or reply. The live connection may have shown it already, not
   * knowing it's theirs; a pending comment shows only to them, so it doesn't count.
   */
  private fun show(posted: Comment) {
    if (find(posted.id()) != null) {
      replace(posted.id()) { posted.withReplies(it.replies(), posted.replyCount()) }
      return
    }
    insert(posted)
    if (isVisible(posted)) thread = thread?.let { withThread(it, postCount = it.postCount() + 1) }
  }

  /**
   * Keeps the thread's live connection open once it has loaded, reconnecting when it closes, until
   * the coroutine is cancelled. Reconnecting waits a second at first, doubling to 30, as the widget
   * does.
   */
  suspend fun listen(transport: CalmLensLiveTransport) {
    var wait = LIVE_FIRST_DELAY_MS
    while (currentCoroutineContext().isActive) {
      if (thread != null) {
        val texts = Channel<String>(Channel.UNLIMITED)
        val opened = System.currentTimeMillis()
        var received = false
        val connection = try {
          transport.connect(client.liveUrl(threadKey), mapOf("User-Agent" to LIVE_USER_AGENT), object : CalmLensLiveTransport.Listener {
            override fun onMessage(text: String) { texts.trySend(text) }
            override fun onClosed() { texts.close() }
          })
        } catch (failure: RuntimeException) {
          null
        }
        if (connection != null) {
          try {
            for (text in texts) {
              // Messages this version doesn't know are skipped.
              val message = CommentLiveMessage.parse(text) ?: continue
              received = true
              receive(message)
            }
          } finally {
            connection.close()
          }
        }
        // A connection that worked for a while starts the back-off over.
        if (received || System.currentTimeMillis() - opened >= LIVE_MAX_DELAY_MS) wait = LIVE_FIRST_DELAY_MS
      }
      delay(wait)
      wait = minOf(wait * 2, LIVE_MAX_DELAY_MS)
    }
  }

  /** Shows what the live connection sent, as the comments widget does. */
  fun receive(message: CommentLiveMessage) {
    when (message.type()) {
      "count" -> thread = thread?.let { withThread(it, postCount = message.postCount()) }
      "thread" -> thread = thread?.let { withThread(it, status = message.status()) }
      "removed" -> remove(message.postId())
      "post" -> {
        val arrived = message.post()
        if (find(arrived.id()) != null) {
          // Keep what this reader knows: their own like, whether it's theirs, and the replies loaded.
          replace(arrived.id()) { shown ->
            Comment(arrived.id(), arrived.parentId(), arrived.depth(), arrived.authorId(), arrived.authorName(), arrived.authorAvatarUrl(),
              arrived.body(), arrived.attachments(), arrived.status(), arrived.featured(), arrived.likes(), shown.liked(), shown.own(),
              arrived.replyCount(), arrived.createdAt(), arrived.editedAt(), shown.replies())
          }
        } else if (isVisible(arrived)) {
          insert(arrived)
        }
      }
    }
  }

  private fun find(id: String): Comment? {
    fun walk(list: List<Comment>): Comment? {
      for (item in list) {
        if (item.id() == id) return item
        walk(item.replies())?.let { return it }
      }
      return null
    }
    return walk(comments)
  }

  /**
   * Adds a comment where it belongs: under its parent when that's shown, else at the top, or at the
   * end of an oldest-first thread once every page has loaded.
   */
  private fun insert(comment: Comment) {
    val parentId = comment.parentId()
    when {
      parentId != null ->
        replace(parentId) { it.withReplies(it.replies() + comment, it.replyCount() + if (isVisible(comment)) 1 else 0) }
      (order ?: thread?.sort()) == "oldest" -> if (nextCursor == null) comments.add(comment)
      else -> comments.add(0, comment)
    }
  }

  /** Takes a removed comment out, or leaves a placeholder when it has replies. */
  private fun remove(id: String) {
    val shown = find(id) ?: return
    if (shown.replies().isNotEmpty() || shown.replyCount() > 0) {
      replace(id) {
        Comment(it.id(), it.parentId(), it.depth(), it.authorId(), it.authorName(), it.authorAvatarUrl(), null, emptyList(), "removed",
          it.featured(), it.likes(), it.liked(), it.own(), it.replyCount(), it.createdAt(), it.editedAt(), it.replies())
      }
      return
    }
    fun walk(list: List<Comment>): List<Comment> =
      list.filter { it.id() != id }.map { if (it.replies().isEmpty()) it else it.withReplies(walk(it.replies()), it.replyCount()) }
    val updated = walk(comments.toList())
    comments.clear()
    comments.addAll(updated)
    val parentId = shown.parentId()
    if (parentId != null && isVisible(shown)) replace(parentId) { it.withReplies(it.replies(), maxOf(0, it.replyCount() - 1)) }
  }

  suspend fun toggleLike(comment: Comment) {
    val liked = !comment.liked()
    val likes = attempt { client.setLiked(comment.id(), liked) } ?: return
    replace(comment.id()) { it.withLikes(likes, liked) }
  }

  fun startEdit(comment: Comment) {
    editDraft = comment.body() ?: ""
    editing = comment.id()
  }

  suspend fun saveEdit(id: String) {
    val edited = attempt { client.edit(id, editDraft.trim()) } ?: return
    replace(id) { edited.withReplies(it.replies(), it.replyCount()) }
    editing = null
  }

  suspend fun delete(id: String) {
    attempt { client.delete(id) } ?: return
    confirmingDelete = null
    replace(id) { Comment(it.id(), it.parentId(), it.depth(), it.authorId(), it.authorName(), it.authorAvatarUrl(), null, emptyList(), "deleted",
      false, 0, false, true, it.replyCount(), it.createdAt(), it.editedAt(), it.replies()) }
  }

  suspend fun report(id: String) {
    attempt { client.report(id, null) } ?: return
    reported.add(id)
  }

  /** Replaces the comment or reply with [id]. */
  private fun replace(id: String, change: (Comment) -> Comment) {
    fun walk(list: List<Comment>): List<Comment> = list.map { item ->
      if (item.id() == id) change(item) else if (item.replies().isEmpty()) item else item.withReplies(walk(item.replies()), item.replyCount())
    }
    val updated = walk(comments.toList())
    comments.clear()
    comments.addAll(updated)
  }

  private fun withThread(thread: CommentThread, status: String = thread.status(), postCount: Long = thread.postCount()) =
    CommentThread(thread.threadId(), status, postCount, thread.ssoSignIn(), thread.emailSignIn(), thread.reactions(),
      thread.avatarUploaderId(), thread.attachmentUploaderId(), thread.sort(), thread.theme(), thread.branding())

  private companion object {
    const val LIVE_FIRST_DELAY_MS = 1_000L
    const val LIVE_MAX_DELAY_MS = 30_000L
    const val LIVE_USER_AGENT = "calmlens-android"

    /** Whether everyone sees a comment: published, or shown lower down. */
    fun isVisible(comment: Comment) = comment.status() == "published" || comment.status() == "limited"
  }
}
