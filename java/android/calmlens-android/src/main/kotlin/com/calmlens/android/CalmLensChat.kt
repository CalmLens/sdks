package com.calmlens.android

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.Button
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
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
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.collapse
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.expand
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.calmlens.app.CalmLensAppClient
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.format.FormatStyle
import java.util.Date
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** A picture, video, voice clip or file in a chat message. */
public data class ChatAttachment(
  public val type: Type,
  /** Its address, over HTTP or HTTPS, or a file on the device. */
  public val url: String,
  /** The file's name, shown for a [Type.FILE]. */
  public val name: String? = null,
  /** Describes an image or a video. */
  public val alt: String? = null,
  public val width: Int? = null,
  public val height: Int? = null,
) {
  public enum class Type { IMAGE, VIDEO, AUDIO, FILE }
}

/** Where a chat message is. */
public enum class ChatItemStatus {
  /** On its way to your server. */
  SENDING,

  /** Waiting for a decision. */
  HELD,

  /** Delivered. */
  SENT,

  /** Not allowed. */
  REFUSED,

  /** Not checked, because of a fault. */
  FAILED,
}

/** How the chat shows a message with a moderation decision: see [of]. */
public data class ChatItemState(public val status: ChatItemStatus, public val covered: Boolean) {
  public companion object {
    /**
     * The state for a [decision]. A limited message is delivered, and covered for whoever receives
     * it. So is an age-restricted one, when the person receiving it has confirmed their age;
     * otherwise it's refused. Anything without a final decision is held, so it's safe to deliver
     * only messages whose status is [ChatItemStatus.SENT].
     *
     * @param mine whether the reader wrote it: their own message is never covered
     * @param ageConfirmed whether the person receiving it has confirmed they are old enough
     */
    @JvmStatic
    @JvmOverloads
    public fun of(decision: String?, mine: Boolean = false, ageConfirmed: Boolean = false): ChatItemState = when (decision) {
      "allowed" -> ChatItemState(ChatItemStatus.SENT, false)
      "limited" -> ChatItemState(ChatItemStatus.SENT, !mine)
      "age-restricted" ->
        if (ageConfirmed) ChatItemState(ChatItemStatus.SENT, !mine) else ChatItemState(ChatItemStatus.REFUSED, false)
      "blocked", "purged" -> ChatItemState(ChatItemStatus.REFUSED, false)
      else -> ChatItemState(ChatItemStatus.HELD, false)
    }
  }
}

/** An emoji people reacted to a message with. */
public data class ChatReaction(
  public val emoji: String,
  /** How many people did. Shown from two. */
  public val count: Int = 1,
  /** Whether the reader is one of them. */
  public val mine: Boolean = false,
) {
  internal val text: String get() = if (count > 1) "$emoji $count" else emoji
}

/** An emoji the reader can react with, and its name for a screen reader. */
public data class ChatReactionChoice(public val emoji: String, public val label: String) {
  public companion object {
    /** Five common ones, named in English. */
    @JvmField
    public val defaults: List<ChatReactionChoice> = listOf(
      ChatReactionChoice("❤️", "Love"),
      ChatReactionChoice("😂", "Funny"),
      ChatReactionChoice("😮", "Surprised"),
      ChatReactionChoice("😢", "Sad"),
      ChatReactionChoice("👍", "Like"),
    )
  }
}

/** A message in a [CalmLensChat]. */
public data class ChatItem(
  public val id: String,
  /** Whether the reader wrote it. */
  public val mine: Boolean = false,
  public val author: Author? = null,
  public val text: String? = null,
  public val attachments: List<ChatAttachment> = emptyList(),
  public val sentAt: Instant? = null,
  /** Someone else's message only shows once it's [ChatItemStatus.SENT]. */
  public val status: ChatItemStatus = ChatItemStatus.SENT,
  /**
   * Your own note in place of the usual one for its status, such as why it was refused, or on a
   * covered message's cover. On someone else's message it shows under it, such as a safety tip.
   */
  public val statusText: String? = null,
  /**
   * Hides the message behind a cover until the reader chooses to see it. Leave its [text] and
   * [attachments] out to keep them on your server until then, and return them from `onReveal`.
   */
  public val covered: Boolean = false,
  /** Whether the other person has read it. */
  public val read: Boolean = false,
  public val reactions: List<ChatReaction> = emptyList(),
) {
  public data class Author(public val name: String, public val avatarUrl: String? = null)

  internal val shows: Boolean get() = mine || status == ChatItemStatus.SENT

  /** Whether the reader reacted with [emoji]. */
  internal fun reacted(emoji: String): Boolean = reactions.any { it.mine && it.emoji == emoji }
}

/** The content of a covered message, for one you held back on your server. */
public data class ChatRevealed(public val text: String? = null, public val attachments: List<ChatAttachment>? = null)

/** Options for the chat's message box. */
public data class ChatComposerOptions(
  public val placeholder: String? = null,
  public val maxLength: Int? = null,
  /** Whether it takes files. */
  public val attachments: Boolean = false,
  /** The file types to offer: asset types, MIME types or extensions, such as `image`, `video/mp4` or `.pdf`. */
  public val accept: List<String> = listOf("image/*", "video/*"),
  public val multiple: Boolean = true,
  public val maxFiles: Int = 4,
  /**
   * The uploader the files go to before `onSend`, which then gets their asset IDs. Without one,
   * `onSend` gets the files.
   */
  public val uploaderId: String? = null,
  public val token: String? = null,
  public val getToken: CalmLensAppClient.UploadTokenProvider? = null,
  public val tokenUrl: String? = null,
  public val projectId: String? = null,
  /** The composer's own messages, such as `attach` and `tooManyAttachments`. */
  public val messages: CalmLensMessages? = null,
  public val filePicker: CalmLensFilePicker? = null,
  /** The text the box starts with. A later change to it does nothing. */
  public val defaultValue: String = "",
)

/**
 * A conversation: its messages, and a box to write one. It shows what moderation did to each
 * message, and sends and receives through your own chat service. Give it a height, such as
 * `Modifier.weight(1f)`: its messages scroll within it.
 *
 * Test tags follow the SDK's UI contract: `chat.message.<id>` with `.text`, `.status`, `.covered`,
 * `.reveal`, `.retry`, `.report`, `.react`, `.react.<n>` (each reaction to choose from) and
 * `.reactions`, `chat.older`, `chat.typing`, `composer.input` and `composer.submit`.
 *
 * @param items the messages, oldest first. They come from your own chat service, so pass new ones as they arrive
 * @param label the accessible name of the list of messages, such as `Chat with Sam`
 * @param hasOlder shows a button that loads earlier messages
 * @param typing who's typing
 * @param onSend sends a message through your server. An exception keeps what was written and shows its
 *   message. Without it there's no message box
 * @param onRetry sends a failed message again
 * @param onReveal the reader chose to see a covered message. Return its content if you held it back
 * @param onTyping the reader is typing. Called at most every three seconds
 * @param reactionChoices the emoji offered with [onReact], five common ones by default
 * @param onReact the reader reacted to someone else's message, or took their reaction back (null)
 */
@Composable
public fun CalmLensChat(
  items: List<ChatItem>,
  modifier: Modifier = Modifier,
  label: String? = null,
  hasOlder: Boolean = false,
  typing: List<String> = emptyList(),
  disabled: Boolean = false,
  composer: ChatComposerOptions = ChatComposerOptions(),
  messages: CalmLensMessages = CalmLensMessages.chat,
  imageLoader: CalmLensImageLoader = LocalCalmLensImageLoader.current,
  onSend: (suspend (ComposerSubmission) -> Unit)? = null,
  onRetry: (suspend (ChatItem) -> Unit)? = null,
  onReveal: (suspend (ChatItem) -> ChatRevealed?)? = null,
  onReport: ((ChatItem) -> Unit)? = null,
  onLoadOlder: (suspend () -> Unit)? = null,
  onTyping: (() -> Unit)? = null,
  // Before onError, so a call that gives onError as its trailing lambda still does.
  reactionChoices: List<ChatReactionChoice> = ChatReactionChoice.defaults,
  onReact: (suspend (ChatItem, String?) -> Unit)? = null,
  onError: ((Exception) -> Unit)? = null,
) {
  val style = LocalCalmLensStyle.current
  val shown = items.filter { it.shows }
  val state = remember { ChatState() }
  val callbacks by rememberUpdatedState(ChatCallbacks(messages, reactionChoices, onRetry, onReveal, onReact, onLoadOlder, onError))
  LaunchedEffect(shown) { state.keep(shown) }

  Column(modifier.fillMaxWidth().background(style.background ?: Color.Transparent)) {
    ChatLog(shown, state, { callbacks }, label ?: messages["label"], hasOlder, onReport, rememberDeviceImageLoader(imageLoader), Modifier.weight(1f))
    if (typing.isNotEmpty()) {
      Text(
        if (typing.size == 1) messages.format("typing", "name" to typing[0]) else messages["typingSeveral"],
        Modifier.padding(horizontal = 12.dp, vertical = 4.dp).testTag("chat.typing").semantics { liveRegion = LiveRegionMode.Polite },
        color = style.mutedColor(),
        style = MaterialTheme.typography.bodySmall,
      )
    }
    if (onSend != null) ChatComposer(composer, messages, disabled, onSend, onTyping, onError)
  }
}

private class ChatCallbacks(
  val messages: CalmLensMessages,
  val reactionChoices: List<ChatReactionChoice>,
  val onRetry: (suspend (ChatItem) -> Unit)?,
  val onReveal: (suspend (ChatItem) -> ChatRevealed?)?,
  val onReact: (suspend (ChatItem, String?) -> Unit)?,
  val onLoadOlder: (suspend () -> Unit)?,
  val onError: ((Exception) -> Unit)?,
)

private class ChatState {
  val revealed = mutableStateMapOf<String, ChatRevealed>()
  val busy = mutableStateMapOf<String, Unit>()
  val errors = mutableStateMapOf<String, String>()
  var loadingOlder by mutableStateOf(false)
    private set

  /** The message whose reactions are open to choose from. */
  var reacting by mutableStateOf<String?>(null)
    private set

  suspend fun retry(item: ChatItem, chat: ChatCallbacks) = run(item, chat, "sendFailed") { chat.onRetry?.invoke(item) }

  suspend fun reveal(item: ChatItem, chat: ChatCallbacks) = run(item, chat, "revealFailed") {
    revealed[item.id] = chat.onReveal?.invoke(item) ?: ChatRevealed()
  }

  fun toggleReactions(item: ChatItem) {
    reacting = if (reacting == item.id) null else item.id
  }

  /** Reacts with [emoji], or takes it back when it's the reader's already. */
  suspend fun react(item: ChatItem, emoji: String, chat: ChatCallbacks) {
    reacting = null
    run(item, chat, "reactFailed") { chat.onReact?.invoke(item, emoji.takeUnless(item::reacted)) }
  }

  /** Runs one message's action, showing it as busy, and what went wrong. */
  private suspend fun run(item: ChatItem, chat: ChatCallbacks, fallback: String, action: suspend () -> Unit) {
    if (item.id in busy) return
    busy[item.id] = Unit
    errors.remove(item.id)
    try {
      action()
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      errors[item.id] = failureText(e, chat.messages, chat.messages[fallback])
      chat.onError?.invoke(e)
    } finally {
      busy.remove(item.id)
    }
  }

  suspend fun loadOlder(chat: ChatCallbacks) {
    if (loadingOlder) return
    loadingOlder = true
    try {
      chat.onLoadOlder?.invoke()
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      chat.onError?.invoke(e)
    } finally {
      loadingOlder = false
    }
  }

  /** Forgets what the messages that have gone held. */
  fun keep(items: List<ChatItem>) {
    val ids = items.mapTo(HashSet()) { it.id }
    revealed.keys.retainAll(ids)
    errors.keys.retainAll(ids)
    if (reacting !in ids) reacting = null
  }
}

@Composable
private fun ChatComposer(
  options: ChatComposerOptions,
  messages: CalmLensMessages,
  disabled: Boolean,
  onSend: suspend (ComposerSubmission) -> Unit,
  onTyping: (() -> Unit)?,
  onError: ((Exception) -> Unit)?,
) {
  var draft by rememberSaveable { mutableStateOf(options.defaultValue) }
  var typedAt by remember { mutableStateOf(0L) }
  val baseUrl = LocalCalmLensBaseUrl.current
  val cdnBaseUrl = LocalCalmLensCdnBaseUrl.current
  val transport = LocalCalmLensTransport.current
  val webCheck = remember(cdnBaseUrl, options.projectId) { WebViewHumanCheck(cdnBaseUrl, options.projectId) }
  if (options.uploaderId != null) HumanCheckHost(webCheck)
  ComposerContent(
    text = draft,
    onTextChange = { next ->
      if (next.isEmpty()) typedAt = 0
      val now = android.os.SystemClock.elapsedRealtime()
      if (next != draft && next.isNotBlank() && (typedAt == 0L || now - typedAt >= TYPING_INTERVAL_MS)) {
        typedAt = now
        onTyping?.invoke()
      }
      draft = next
    },
    onSubmit = onSend,
    options = ComposerOptions(
      messages = options.messages ?: CalmLensMessages.composer,
      placeholder = options.placeholder ?: messages["composerPlaceholder"],
      submitLabel = messages["send"],
      submittingLabel = messages["sending"],
      submitFailed = messages["sendFailed"],
      emptyMessage = messages["emptyMessage"],
      maxLength = options.maxLength,
      attachments = options.attachments,
      accept = options.accept,
      multiple = options.multiple,
      maxFiles = options.maxFiles,
      enabled = !disabled,
      inline = true,
      client = options.uploaderId?.let {
        {
          composerClient(
            it, options.token, options.getToken, options.tokenUrl, options.projectId, baseUrl, cdnBaseUrl, webCheck, transport,
          )
        }
      },
    ),
    modifier = Modifier.padding(horizontal = 12.dp).padding(bottom = 12.dp),
    filePicker = options.filePicker,
    onError = onError,
  )
}

/** The list grows up from the newest message, so it keeps the reader's place as others come and go. */
@Composable
private fun ChatLog(
  shown: List<ChatItem>,
  state: ChatState,
  callbacks: () -> ChatCallbacks,
  label: String,
  hasOlder: Boolean,
  onReport: ((ChatItem) -> Unit)?,
  imageLoader: CalmLensImageLoader,
  modifier: Modifier,
) {
  val style = LocalCalmLensStyle.current
  val messages = callbacks().messages
  val scope = rememberCoroutineScope()
  val list = rememberLazyListState()
  var newest by remember { mutableStateOf(shown.lastOrNull()?.id) }
  var unseen by remember { mutableStateOf(false) }

  LaunchedEffect(shown) {
    val last = shown.lastOrNull()
    if (last == null || last.id == newest) return@LaunchedEffect
    // How many arrived below the one that was newest: the list was at its end when it showed that one.
    val added = shown.size - 1 - shown.indexOfLast { it.id == newest }
    newest = last.id
    if (last.mine || list.firstVisibleItemIndex <= added) list.scrollToItem(0) else unseen = true
  }
  val atEnd by remember { derivedStateOf { list.firstVisibleItemIndex == 0 } }
  LaunchedEffect(atEnd) { if (atEnd) unseen = false }

  Box(modifier.fillMaxWidth()) {
    LazyColumn(
      state = list,
      reverseLayout = true,
      verticalArrangement = Arrangement.Top,
      contentPadding = PaddingValues(12.dp),
      modifier = Modifier.fillMaxSize().semantics { contentDescription = label },
    ) {
      itemsIndexed(shown.asReversed(), key = { _, item -> "message ${item.id}" }) { index, item ->
        ChatRow(item, shown.getOrNull(shown.size - 2 - index), state, callbacks, onReport, imageLoader)
      }
      if (shown.isEmpty()) {
        item("empty") {
          Text(
            messages["empty"],
            Modifier.fillMaxWidth().padding(vertical = 32.dp).testTag("chat.empty"),
            color = style.mutedColor(),
            textAlign = TextAlign.Center,
          )
        }
      }
      if (hasOlder) {
        item("older") {
          Box(Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
            TextButton(
              onClick = { scope.launch { state.loadOlder(callbacks()) } },
              enabled = !state.loadingOlder,
              modifier = Modifier.testTag("chat.older"),
            ) { Text(messages["loadOlder"]) }
          }
        }
      }
    }
    if (unseen) {
      Button(
        onClick = { scope.launch { list.animateScrollToItem(0) } },
        modifier = Modifier.align(Alignment.BottomCenter).padding(8.dp).testTag("chat.new-messages"),
        colors = style.buttonColors(),
      ) { Text(messages["newMessages"]) }
    }
  }
}

@Composable
private fun ChatRow(
  item: ChatItem,
  previous: ChatItem?,
  state: ChatState,
  callbacks: () -> ChatCallbacks,
  onReport: ((ChatItem) -> Unit)?,
  imageLoader: CalmLensImageLoader,
) {
  val style = LocalCalmLensStyle.current
  val messages = callbacks().messages
  val scope = rememberCoroutineScope()
  val tag = "chat.message.${item.id}"
  val zone = ZoneId.systemDefault()
  val day = item.sentAt?.atZone(zone)?.toLocalDate()
  val newDay = day != null && day != previous?.sentAt?.atZone(zone)?.toLocalDate()
  val grouped = !newDay && previous?.mine == item.mine && previous.author?.name == item.author?.name
  val name = if (item.mine) messages["you"] else item.author?.name ?: messages["them"]
  val avatar = if (item.mine) null else safeMediaUrl(item.author?.avatarUrl)
  val inset = if (avatar == null) 0.dp else AVATAR + 8.dp
  val canReact = !item.mine && callbacks().onReact != null && !(item.covered && item.id !in state.revealed)
  val reacting = canReact && state.reacting == item.id

  Column(
    Modifier.fillMaxWidth().padding(top = if (grouped) 4.dp else 12.dp).testTag(tag),
    horizontalAlignment = if (item.mine) Alignment.End else Alignment.Start,
    verticalArrangement = Arrangement.spacedBy(4.dp),
  ) {
    if (newDay) {
      Text(
        dayLabel(day, LocalDate.now(zone), messages),
        Modifier.fillMaxWidth().padding(vertical = 8.dp).semantics { heading() },
        color = style.mutedColor(),
        style = MaterialTheme.typography.labelMedium,
        textAlign = TextAlign.Center,
      )
    }
    if (!item.mine && !grouped && item.author != null) {
      // The message's own label starts with the name.
      Text(
        item.author.name,
        Modifier.padding(start = inset).clearAndSetSemantics {},
        color = style.mutedColor(),
        style = MaterialTheme.typography.labelMedium,
      )
    }
    Row(verticalAlignment = Alignment.Bottom, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      if (avatar != null) {
        Box(Modifier.size(AVATAR).clip(CircleShape).background(if (grouped) Color.Transparent else style.surfaceColor())) {
          if (!grouped) RemoteImage(avatar, null, imageLoader, Modifier.fillMaxSize(), contentScale = ContentScale.Crop)
        }
      }
      ChatBubble(item, name, tag, state, callbacks, imageLoader, Modifier.weight(1f, fill = false).widthIn(max = 300.dp))
      Row {
        if (canReact) {
          IconButton(
            onClick = { state.toggleReactions(item) },
            modifier = Modifier.testTag("$tag.react").semantics {
              contentDescription = messages.format("react", "name" to name)
              val toggle = {
                state.toggleReactions(item)
                true
              }
              if (reacting) collapse(action = toggle) else expand(action = toggle)
            },
          ) { Icon(CalmLensVectors.React, contentDescription = null, modifier = Modifier.size(16.dp), tint = style.mutedColor()) }
        }
        if (!item.mine && onReport != null) {
          IconButton(
            onClick = { onReport(item) },
            modifier = Modifier.testTag("$tag.report").semantics { contentDescription = messages.format("report", "name" to name) },
          ) { Icon(CalmLensVectors.Flag, contentDescription = null, modifier = Modifier.size(16.dp), tint = style.mutedColor()) }
        }
      }
    }
    if (reacting) {
      ChatReactionChoices(item, callbacks().reactionChoices, messages, tag, Modifier.padding(start = inset)) { emoji ->
        scope.launch { state.react(item, emoji, callbacks()) }
      }
    }
    if (item.reactions.isNotEmpty()) ChatReactions(item.reactions, messages, tag, Modifier.padding(start = inset))
    val note = if (item.covered && item.id !in state.revealed && !item.mine) null else item.statusText
    ChatMeta(item, note, state.errors[item.id], messages, tag, Modifier.padding(start = inset)) {
      if (item.mine && item.status == ChatItemStatus.FAILED && item.id !in state.errors && callbacks().onRetry != null) {
        TextButton(
          onClick = { scope.launch { state.retry(item, callbacks()) } },
          enabled = item.id !in state.busy,
          modifier = Modifier.testTag("$tag.retry"),
        ) { Text(messages["retry"]) }
      }
    }
  }
}

@Composable
private fun ChatReactionChoices(
  item: ChatItem,
  choices: List<ChatReactionChoice>,
  messages: CalmLensMessages,
  tag: String,
  modifier: Modifier,
  onChoose: (String) -> Unit,
) {
  val style = LocalCalmLensStyle.current
  FlowRow(modifier.semantics { contentDescription = messages["reactions"] }) {
    choices.forEachIndexed { index, choice ->
      val chosen = item.reacted(choice.emoji)
      Box(
        Modifier
          .defaultMinSize(48.dp, 48.dp)
          .clip(CircleShape)
          .then(if (chosen) Modifier.background(style.surfaceColor()).border(1.dp, style.accentColor(), CircleShape) else Modifier)
          .selectable(selected = chosen, role = Role.Button) { onChoose(choice.emoji) }
          .testTag("$tag.react.$index")
          .semantics { contentDescription = choice.label },
        contentAlignment = Alignment.Center,
      ) { Text(choice.emoji, Modifier.padding(4.dp).clearAndSetSemantics {}, fontSize = 20.sp) }
    }
  }
}

@Composable
private fun ChatReactions(reactions: List<ChatReaction>, messages: CalmLensMessages, tag: String, modifier: Modifier) {
  val style = LocalCalmLensStyle.current
  FlowRow(
    modifier.testTag("$tag.reactions").semantics(mergeDescendants = true) {
      contentDescription = messages["reactions"]
      stateDescription = reactions.joinToString { it.text }
    },
    horizontalArrangement = Arrangement.spacedBy(4.dp),
    verticalArrangement = Arrangement.spacedBy(4.dp),
  ) {
    for (reaction in reactions) {
      Text(
        reaction.text,
        Modifier
          .clip(CircleShape)
          .background(style.surfaceColor())
          .then(if (reaction.mine) Modifier.border(1.dp, style.accentColor(), CircleShape) else Modifier)
          .padding(horizontal = 8.dp, vertical = 2.dp),
        color = style.textColor(),
        style = MaterialTheme.typography.labelMedium,
      )
    }
  }
}

@Composable
private fun ChatBubble(
  item: ChatItem,
  name: String,
  tag: String,
  state: ChatState,
  callbacks: () -> ChatCallbacks,
  imageLoader: CalmLensImageLoader,
  modifier: Modifier,
) {
  val style = LocalCalmLensStyle.current
  val messages = callbacks().messages
  val scope = rememberCoroutineScope()
  val revealed = state.revealed[item.id]
  // A refused photo has nothing left to show but its status.
  if (item.mine && !item.covered && item.text.isNullOrEmpty() && item.attachments.none { safeMediaUrl(it.url) != null }) return
  Surface(
    modifier,
    shape = RoundedCornerShape(18.dp),
    color = if (item.mine) style.accentColor() else style.surfaceColor(),
    contentColor = if (item.mine) style.accentTextColor() else style.textColor(),
  ) {
    Column(Modifier.padding(horizontal = 12.dp, vertical = 8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
      if (item.covered && revealed == null) {
        Text(item.statusText ?: messages["covered"], Modifier.testTag("$tag.covered"))
        OutlinedButton(
          onClick = { scope.launch { state.reveal(item, callbacks()) } },
          enabled = item.id !in state.busy,
          modifier = Modifier.testTag("$tag.reveal"),
        ) { Text(messages["reveal"]) }
        return@Column
      }
      (revealed?.attachments ?: item.attachments).filter { safeMediaUrl(it.url) != null }.forEachIndexed { index, attachment ->
        ChatMedia(attachment, "$tag.attachment.$index", messages, imageLoader)
      }
      val text = revealed?.text ?: item.text
      if (!text.isNullOrEmpty()) {
        SelectionContainer {
          Text(text, Modifier.testTag("$tag.text").semantics { contentDescription = "$name: $text" })
        }
      }
    }
  }
}

@Composable
private fun ChatMedia(attachment: ChatAttachment, tag: String, messages: CalmLensMessages, imageLoader: CalmLensImageLoader) {
  val ratio = attachment.width?.let { width -> attachment.height?.takeIf { width > 0 && it > 0 }?.let { width.toFloat() / it } }
  when (attachment.type) {
    ChatAttachment.Type.IMAGE ->
      AttachedMedia(MediaKind.IMAGE, attachment.url, attachment.alt ?: messages["photo"], tag, imageLoader, Modifier.widthIn(max = 240.dp).heightIn(max = 320.dp), ratio)
    ChatAttachment.Type.VIDEO ->
      AttachedMedia(MediaKind.VIDEO, attachment.url, attachment.alt ?: messages["video"], tag, imageLoader, Modifier.widthIn(max = 240.dp).heightIn(max = 320.dp), ratio)
    ChatAttachment.Type.AUDIO -> AttachedMedia(MediaKind.AUDIO, attachment.url, attachment.alt ?: messages["audio"], tag, imageLoader)
    ChatAttachment.Type.FILE -> FileLink(attachment.name ?: messages["file"], attachment.url, tag)
  }
}

/** A file's name, which opens it in whichever app shows it. */
@Composable
internal fun FileLink(name: String, url: String, tag: String) {
  val links = LocalUriHandler.current
  Text(
    name,
    Modifier.testTag(tag).clickable(role = Role.Button) {
      // No app on the device opens this kind of file.
      runCatching { links.openUri(url) }
    },
    textDecoration = TextDecoration.Underline,
  )
}

@Composable
private fun ChatMeta(
  item: ChatItem,
  statusText: String?,
  error: String?,
  messages: CalmLensMessages,
  tag: String,
  modifier: Modifier,
  action: @Composable () -> Unit,
) {
  val style = LocalCalmLensStyle.current
  val context = LocalContext.current
  val note = when {
    error != null -> error
    !item.mine -> statusText?.ifEmpty { null }
    item.status == ChatItemStatus.SENT -> statusText ?: if (item.read) messages["read"] else null
    else -> statusText ?: messages[item.status.name.lowercase()]
  }
  val problem = error != null || item.status == ChatItemStatus.REFUSED || item.status == ChatItemStatus.FAILED
  Row(modifier, verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    if (item.sentAt != null) {
      Text(
        android.text.format.DateFormat.getTimeFormat(context).format(Date.from(item.sentAt)),
        color = style.mutedColor(),
        style = MaterialTheme.typography.labelSmall,
      )
    }
    if (note != null) {
      Text(
        note,
        Modifier.weight(1f, fill = false).testTag("$tag.status").semantics { if (problem) liveRegion = LiveRegionMode.Polite },
        color = if (problem) style.dangerColor() else style.mutedColor(),
        style = MaterialTheme.typography.labelSmall,
      )
    }
    action()
  }
}

private fun dayLabel(day: LocalDate, today: LocalDate, messages: CalmLensMessages): String = when (day) {
  today -> messages["today"]
  today.minusDays(1) -> messages["yesterday"]
  else -> DateTimeFormatter.ofLocalizedDate(FormatStyle.LONG).format(day)
}

private val AVATAR = 32.dp
private const val TYPING_INTERVAL_MS = 3_000L
