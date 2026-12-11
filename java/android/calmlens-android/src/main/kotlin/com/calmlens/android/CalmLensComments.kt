package com.calmlens.android

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import com.calmlens.ErrorCodes
import com.calmlens.Transport
import com.calmlens.app.CalmLensCommentsClient
import com.calmlens.app.Comment
import com.calmlens.app.CommentThread
import com.calmlens.app.CommenterRestriction
import com.calmlens.app.HumanCheck
import com.calmlens.exception.CalmLensException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * A comment thread for a site with native apps on: the thread's comments and replies, likes, edits,
 * reports, a composer for signed-in readers, and the site's human check when it asks for one.
 *
 * Readers sign in with a commenter token your server signs for its signed-in user
 * (`commenterTokens.sign`); without one the thread is read-only. Element test tags (also resource
 * IDs) follow the SDK's UI contract: `comments.composer`, `comments.post`, `comment.<id>.like` and
 * so on.
 *
 * @param siteId the comment site
 * @param thread the thread's key, such as the article's ID
 * @param commenterToken the reader's commenter token (`clct_…`), or null for a signed-out reader
 * @param baseUrl the API, `https://api.calmlens.com/v1` by default
 * @param cdnBaseUrl the CDN, for the human check
 * @param messages the text, to translate or reword it
 * @param humanCheck runs the human check; a WebView by default
 * @param transport sends the requests; the platform's HTTP by default
 * @param onCommentPosted called with each comment the reader posts
 */
@Composable
public fun CalmLensComments(
  siteId: String,
  thread: String,
  commenterToken: String?,
  modifier: Modifier = Modifier,
  baseUrl: String? = null,
  cdnBaseUrl: String = WebViewHumanCheck.DEFAULT_CDN_BASE_URL,
  messages: CalmLensMessages = CalmLensMessages.comments,
  humanCheck: HumanCheck? = null,
  transport: Transport? = null,
  onCommentPosted: (Comment) -> Unit = {},
) {
  val webCheck = remember(cdnBaseUrl, siteId) { WebViewHumanCheck(cdnBaseUrl, siteId) }
  val client = remember(siteId, baseUrl, transport, humanCheck) {
    CalmLensCommentsClient.builder(siteId).baseUrl(baseUrl).transport(transport).humanCheck(humanCheck ?: webCheck).build()
  }
  val state = remember(client, thread) { CommentsState(client, thread) }
  val scope = rememberCoroutineScope()

  LaunchedEffect(state, commenterToken) { state.load(commenterToken) }

  val style = LocalCalmLensStyle.current
  Column(
    modifier.fillMaxWidth().background(style.background ?: Color.Transparent).padding(16.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    if (humanCheck == null) HumanCheckHost(webCheck)
    when {
      state.loadFailed -> {
        Text(messages["loadFailed"], Modifier.testTag("comments.load-failed"))
        TextButton(onClick = { scope.launch { state.load(commenterToken) } }, Modifier.testTag("comments.retry")) {
          Text(messages["retry"])
        }
      }
      state.thread == null -> Text(messages["loading"], Modifier.testTag("comments.loading"))
      else -> Loaded(state, messages, scope, onCommentPosted)
    }
  }
}

@Composable
private fun Loaded(state: CommentsState, messages: CalmLensMessages, scope: CoroutineScope, onCommentPosted: (Comment) -> Unit) {
  val thread = state.thread ?: return
  val style = LocalCalmLensStyle.current
  val count = thread.commentCount()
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
      Text(messages["commenter/restricted"], Modifier.testTag("comments.restricted"), color = style.mutedColor())
    state.signedIn -> Composer(state, messages, scope, onCommentPosted)
    else -> Text(messages["signInPrompt"], Modifier.testTag("comments.sign-in-prompt"))
  }
  state.error?.let { Text(messages.error(it), Modifier.testTag("comments.error"), color = style.dangerColor()) }
  if (state.comments.isEmpty()) Text(messages["empty"], Modifier.testTag("comments.empty"))
  for (comment in state.comments) CommentItem(comment, state, thread, messages, scope)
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

/** Where the "Comments by CalmLens" link goes. */
private const val BRANDING_URL = "https://calmlens.com/comments"

@Composable
private fun Composer(state: CommentsState, messages: CalmLensMessages, scope: CoroutineScope, onCommentPosted: (Comment) -> Unit) {
  OutlinedTextField(
    value = state.draft,
    onValueChange = { state.draft = it },
    modifier = Modifier.fillMaxWidth().testTag("comments.composer"),
    label = { Text(messages["composerLabel"]) },
    placeholder = { Text(messages["composerPlaceholder"]) },
    minLines = 2,
  )
  Button(
    onClick = { scope.launch { state.post()?.let(onCommentPosted) } },
    enabled = state.draft.isNotBlank() && !state.busy,
    modifier = Modifier.testTag("comments.post"),
    colors = LocalCalmLensStyle.current.buttonColors(),
  ) { Text(if (state.busy) messages["posting"] else messages["post"]) }
}

@Composable
private fun CommentItem(comment: Comment, state: CommentsState, thread: CommentThread, messages: CalmLensMessages, scope: CoroutineScope) {
  val id = comment.id()
  val removed = comment.status() == "removed" || comment.status() == "deleted"
  val style = LocalCalmLensStyle.current
  Column(Modifier.fillMaxWidth().padding(start = (comment.depth() * 16).dp).testTag("comment.$id")) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      Text(comment.authorName(), Modifier.testTag("comment.$id.author"), color = style.textColor(), style = MaterialTheme.typography.labelLarge)
      if (comment.editedAt() != null) Text(messages["edited"], color = style.mutedColor(), style = MaterialTheme.typography.labelSmall)
      if (comment.featured()) Text(messages["featured"], color = style.accentColor(), style = MaterialTheme.typography.labelSmall)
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
    }
    when (comment.status()) {
      "pending" -> Text(messages["pendingNote"], Modifier.testTag("comment.$id.note"), style = MaterialTheme.typography.bodySmall)
      "limited" -> if (comment.own()) Text(messages["limitedNote"], Modifier.testTag("comment.$id.note"), style = MaterialTheme.typography.bodySmall)
    }
    if (!removed) {
      Row(horizontalArrangement = Arrangement.spacedBy(4.dp), verticalAlignment = Alignment.CenterVertically) {
        if (thread.reactions()) {
          val like = messages["like"]
          TextButton(
            onClick = { scope.launch { state.toggleLike(comment) } },
            enabled = state.signedIn,
            modifier = Modifier.testTag("comment.$id.like").semantics {
              contentDescription = like
              selected = comment.liked()
            },
          ) { Text(messages.format("likes", "count" to comment.likes())) }
        }
        if (state.signedIn && state.restriction == null && thread.isOpen() && comment.depth() == 0) {
          TextButton(onClick = { state.replyingTo = id }, Modifier.testTag("comment.$id.reply")) { Text(messages["reply"]) }
        }
        if (comment.own()) {
          TextButton(onClick = { state.startEdit(comment) }, Modifier.testTag("comment.$id.edit")) { Text(messages["edit"]) }
          TextButton(onClick = { state.confirmingDelete = id }, Modifier.testTag("comment.$id.delete")) { Text(messages["delete"]) }
        } else if (state.signedIn) {
          TextButton(onClick = { scope.launch { state.report(id) } }, Modifier.testTag("comment.$id.report")) { Text(messages["report"]) }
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
    if (state.replyingTo == id) {
      OutlinedTextField(
        state.replyDraft,
        { state.replyDraft = it },
        Modifier.fillMaxWidth().testTag("comment.$id.reply-input"),
        placeholder = { Text(messages["replyPlaceholder"]) },
      )
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Button(
          onClick = { scope.launch { state.postReply(id) } },
          enabled = state.replyDraft.isNotBlank() && !state.busy,
          modifier = Modifier.testTag("comment.$id.reply-post"),
        ) { Text(messages["post"]) }
        TextButton(onClick = { state.replyingTo = null }) { Text(messages["cancel"]) }
      }
    }
    for (reply in comment.replies()) CommentItem(reply, state, thread, messages, scope)
  }
}

/** The thread as the view shows it; every request runs off the main thread. */
internal class CommentsState(private val client: CalmLensCommentsClient, private val threadKey: String) {
  var thread by mutableStateOf<CommentThread?>(null)
  val comments = mutableStateListOf<Comment>()
  var nextCursor by mutableStateOf<String?>(null)
  var loadFailed by mutableStateOf(false)
  var signedIn by mutableStateOf(false)
  var draft by mutableStateOf("")
  var replyDraft by mutableStateOf("")
  var editDraft by mutableStateOf("")
  var replyingTo by mutableStateOf<String?>(null)
  var editing by mutableStateOf<String?>(null)
  var confirmingDelete by mutableStateOf<String?>(null)
  val reported = mutableStateListOf<String>()
  var busy by mutableStateOf(false)
  var error by mutableStateOf<String?>(null)

  /** The signed-in reader's suspension or ban: the composer gives way to a notice. */
  var restriction by mutableStateOf<CommenterRestriction?>(null)

  private suspend fun <T> io(block: () -> T): T = withContext(Dispatchers.IO) { block() }

  /** Runs [block], showing its failure's message; returns null when it failed. */
  private suspend fun <T> attempt(block: () -> T): T? {
    error = null
    return try {
      io(block)
    } catch (failure: CalmLensException) {
      // Suspended or banned since the thread loaded.
      if (failure.code == ErrorCodes.COMMENTER_RESTRICTED) restriction = CommenterRestriction.fromDetails(failure.details)
      else error = failure.code
      null
    }
  }

  suspend fun load(commenterToken: String?) {
    loadFailed = false
    try {
      if (commenterToken != null && !client.isSignedIn()) io { client.signIn(commenterToken) }
      signedIn = client.isSignedIn()
      val page = io { client.list(threadKey) }
      thread = page.thread()
      comments.clear()
      comments.addAll(page.comments())
      nextCursor = page.nextCursor()
      restriction = page.restriction()
    } catch (failure: CalmLensException) {
      loadFailed = true
    }
  }

  suspend fun loadMore() {
    val cursor = nextCursor ?: return
    val page = attempt { client.list(threadKey, null, cursor, null) } ?: return
    thread = page.thread()
    comments.addAll(page.comments().filter { added -> comments.none { it.id() == added.id() } })
    nextCursor = page.nextCursor()
  }

  suspend fun post(): Comment? {
    val body = draft.trim()
    busy = true
    val posted = attempt { client.post(threadKey, null, body) }
    busy = false
    if (posted != null) {
      comments.add(0, posted)
      draft = ""
      thread = thread?.let { withCount(it, it.commentCount() + 1) }
    }
    return posted
  }

  suspend fun postReply(parentId: String) {
    val body = replyDraft.trim()
    busy = true
    val posted = attempt { client.post(threadKey, parentId, body) }
    busy = false
    if (posted != null) {
      replace(parentId) { it.withReplies(it.replies() + posted, it.replyCount() + 1) }
      replyDraft = ""
      replyingTo = null
    }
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
    replace(id) { Comment(it.id(), it.parentId(), it.depth(), it.authorId(), it.authorName(), it.authorAvatarUrl(), null, "deleted",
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

  private fun withCount(thread: CommentThread, count: Long) = CommentThread(thread.threadId(), thread.status(), count,
    thread.ssoSignIn(), thread.emailSignIn(), thread.reactions(), thread.avatarUploaderId(), thread.sort(), thread.theme(), thread.branding())
}
