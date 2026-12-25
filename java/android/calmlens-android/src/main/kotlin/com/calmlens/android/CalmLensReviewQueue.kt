package com.calmlens.android

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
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
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import java.time.Instant
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch

/** A decision a reviewer can make. */
public enum class ReviewQueueDecision(
  /** The decision as the CalmLens API has it. */
  public val value: String,
  internal val messageKey: String,
) {
  ALLOWED("allowed", "decideAllowed"),
  LIMITED("limited", "decideLimited"),
  AGE_RESTRICTED("age-restricted", "decideAgeRestricted"),
  BLOCKED("blocked", "decideBlocked"),
}

/** Something waiting for a decision in a [CalmLensReviewQueue]. */
public data class ReviewQueueItem(
  /** Your ID for the item, such as its asset ID. */
  public val id: String,
  public val type: Type,
  public val text: String? = null,
  /** Where the reviewer's device gets the file: a signed asset URL from your server. */
  public val url: String? = null,
  public val name: String? = null,
  public val alt: String? = null,
  public val author: String? = null,
  public val queuedAt: Instant? = null,
  /** Why it's in the queue: `sampled`, `uncertain`, `reported`, `held` or your own text. */
  public val reason: String? = null,
  /** What whoever reported it said. */
  public val reportNote: String? = null,
  /** What moderation found, in words a reviewer reads. */
  public val categories: List<String> = emptyList(),
  /**
   * The decision as it stands: `allowed`, `limited`, `age-restricted`, `blocked` or `purged`.
   * Changing it needs a note.
   */
  public val decision: String? = null,
  /** Earlier posts the item answers, oldest first. */
  public val context: List<Post> = emptyList(),
) {
  public enum class Type { TEXT, IMAGE, VIDEO, AUDIO, FILE }

  /** An earlier post the item answers. */
  public data class Post(public val text: String, public val author: String? = null)
}

/** Some of the queue, and where the rest starts. */
public data class ReviewQueuePage(
  public val items: List<ReviewQueueItem>,
  /** Passed back to `load` for the next page. Leave it out on the last one. */
  public val nextCursor: String? = null,
)

/** What a reviewer decided. */
public data class ReviewQueueVerdict(
  public val decision: ReviewQueueDecision,
  /** The reviewer's note, or an empty string. */
  public val note: String,
)

/**
 * Shows your reviewers one waiting item at a time, and records what they decide. It reads and
 * decides through your server, so no API key reaches the device.
 *
 * Test tags follow the SDK's UI contract: `queue.title`, `queue.text`, `queue.reveal`,
 * `queue.media`, `queue.note`, `queue.error`, `queue.decide.<decision>`, `queue.skip`,
 * `queue.retry` and `queue.refresh`.
 *
 * @param load reads waiting items from your server, oldest first, from a cursor or the start. Check
 *   there that the caller is a reviewer
 * @param onDecide records a decision through your server. An exception keeps the item and shows its message
 * @param decisions the decisions reviewers can make
 * @param coverMedia covers pictures and videos until the reviewer chooses to look
 * @param noteMaxLength the longest note, in characters. CalmLens keeps up to 1,499
 */
@Composable
public fun CalmLensReviewQueue(
  load: suspend (cursor: String?) -> ReviewQueuePage,
  onDecide: suspend (ReviewQueueItem, ReviewQueueVerdict) -> Unit,
  modifier: Modifier = Modifier,
  decisions: List<ReviewQueueDecision> = ReviewQueueDecision.entries,
  coverMedia: Boolean = true,
  noteMaxLength: Int = 1499,
  messages: CalmLensMessages = CalmLensMessages.queue,
  imageLoader: CalmLensImageLoader = LocalCalmLensImageLoader.current,
  onError: ((Exception) -> Unit)? = null,
) {
  val style = LocalCalmLensStyle.current
  val options by rememberUpdatedState(QueueOptions(load, onDecide, noteMaxLength, messages, onError))
  val state = remember { QueueState { options } }
  val scope = rememberCoroutineScope()
  LaunchedEffect(state) { state.load() }

  Column(
    modifier.fillMaxWidth().background(style.background ?: Color.Transparent).padding(16.dp)
      .semantics { contentDescription = messages["label"] },
    verticalArrangement = Arrangement.spacedBy(16.dp),
  ) {
    val item = state.items.firstOrNull()
    val loadError = state.loadError
    when {
      item != null -> {
        Row(verticalAlignment = Alignment.CenterVertically) {
          QueueTitle(
            messages.format(if (state.cursor == null) "waiting" else "waitingMore", "count" to state.items.size),
            Modifier.weight(1f),
          )
          if (state.items.size > 1) {
            TextButton(
              onClick = { scope.launch { state.skip() } },
              enabled = state.deciding == null,
              modifier = Modifier.testTag("queue.skip"),
            ) { Text(messages["skip"]) }
          }
        }
        ReviewItem(item, state, decisions, coverMedia, messages, rememberDeviceImageLoader(imageLoader)) {
          scope.launch { state.decide(item, it) }
        }
      }
      state.loading -> QueueTitle(messages["loading"])
      loadError != null -> {
        QueueTitle(loadError)
        QueueAgain("retry", messages) { scope.launch { state.reload() } }
      }
      else -> {
        QueueTitle(messages["emptyTitle"])
        Text(messages["empty"], Modifier.testTag("queue.empty"), color = style.mutedColor())
        QueueAgain("refresh", messages) { scope.launch { state.reload() } }
      }
    }
  }
}

private class QueueOptions(
  val load: suspend (String?) -> ReviewQueuePage,
  val onDecide: suspend (ReviewQueueItem, ReviewQueueVerdict) -> Unit,
  val noteMaxLength: Int,
  val messages: CalmLensMessages,
  val onError: ((Exception) -> Unit)?,
)

private class QueueState(private val options: () -> QueueOptions) {
  val items = mutableStateListOf<ReviewQueueItem>()
  var cursor by mutableStateOf<String?>(null)
    private set
  var loading by mutableStateOf(true)
    private set
  var loadError by mutableStateOf<String?>(null)
    private set
  var deciding by mutableStateOf<ReviewQueueDecision?>(null)
    private set
  var note by mutableStateOf("")
    private set
  var error by mutableStateOf<String?>(null)
    private set
  var revealed by mutableStateOf(false)

  /** Decided here, in case a page read at the same time still has them. */
  private val decided = mutableSetOf<String>()

  suspend fun load() {
    loading = true
    loadError = null
    try {
      val page = options().load(cursor)
      val known = items.mapTo(HashSet(decided)) { it.id }
      items += page.items.filter { it.id !in known }
      cursor = page.nextCursor
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      val messages = options().messages
      loadError = failureText(e, messages, messages["loadFailed"])
      options().onError?.invoke(e)
    } finally {
      loading = false
    }
  }

  /** Reads the queue again from the start. */
  suspend fun reload() {
    if (loading) return
    items.clear()
    cursor = null
    startItem()
    load()
  }

  private fun startItem() {
    note = ""
    error = null
    revealed = false
  }

  /** Shows the next item, and reads more when few are left. */
  private suspend fun advance() {
    startItem()
    if (cursor != null && items.size < READ_AHEAD && !loading) load()
  }

  fun write(text: String) {
    note = text.take(options().noteMaxLength)
    error = null
  }

  suspend fun decide(item: ReviewQueueItem, decision: ReviewQueueDecision) {
    if (deciding != null) return
    val trimmed = note.trim()
    val messages = options().messages
    if (item.decision != null && item.decision != decision.value && trimmed.isEmpty()) {
      error = messages["noteRequired"]
      return
    }
    deciding = decision
    error = null
    try {
      options().onDecide(item, ReviewQueueVerdict(decision, trimmed))
    } catch (e: CancellationException) {
      throw e
    } catch (e: Exception) {
      error = failureText(e, messages, messages["decideFailed"])
      options().onError?.invoke(e)
      return
    } finally {
      deciding = null
    }
    decided += item.id
    items.removeAll { it.id == item.id }
    advance()
  }

  suspend fun skip() {
    if (deciding != null || items.isEmpty()) return
    items.add(items.removeAt(0))
    advance()
  }

  private companion object {
    /** How few items are left before the next page is read. */
    const val READ_AHEAD = 3
  }
}

@Composable
private fun QueueTitle(text: String, modifier: Modifier = Modifier) {
  Text(
    text,
    modifier.testTag("queue.title").semantics {
      heading()
      liveRegion = LiveRegionMode.Polite
    },
    color = LocalCalmLensStyle.current.textColor(),
    style = MaterialTheme.typography.titleMedium,
  )
}

@Composable
private fun QueueAgain(key: String, messages: CalmLensMessages, onClick: () -> Unit) {
  OutlinedButton(onClick, Modifier.testTag("queue.$key")) { Text(messages[key]) }
}

@Composable
private fun ReviewItem(
  item: ReviewQueueItem,
  state: QueueState,
  decisions: List<ReviewQueueDecision>,
  coverMedia: Boolean,
  messages: CalmLensMessages,
  imageLoader: CalmLensImageLoader,
  onDecide: (ReviewQueueDecision) -> Unit,
) {
  val style = LocalCalmLensStyle.current
  if (item.context.isNotEmpty()) {
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
      Text(messages["context"], color = style.mutedColor(), style = MaterialTheme.typography.labelLarge)
      item.context.forEachIndexed { index, post ->
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
          post.author?.let { Text(it, color = style.textColor(), fontWeight = FontWeight.SemiBold) }
          Text(post.text, Modifier.testTag("queue.context.$index"), color = style.textColor())
        }
      }
    }
  }
  ReviewContent(item, covered = coverMedia && !state.revealed, messages, imageLoader) { state.revealed = true }
  ReviewFacts(item, messages)
  OutlinedTextField(
    value = state.note,
    onValueChange = state::write,
    modifier = Modifier.fillMaxWidth().testTag("queue.note"),
    label = { Text(messages["note"]) },
    supportingText = if (item.decision == null) null else ({ Text(messages["noteHint"]) }),
    minLines = 2,
    maxLines = 6,
  )
  state.error?.let { ProblemText(it, "queue.error") }
  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    Text(messages["decide"], color = style.mutedColor(), style = MaterialTheme.typography.labelLarge)
    for (pair in decisions.chunked(2)) {
      Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        for (decision in pair) {
          OutlinedButton(
            onClick = { onDecide(decision) },
            enabled = state.deciding == null,
            modifier = Modifier.weight(1f).testTag("queue.decide.${decision.value}"),
          ) { Text(messages[decision.messageKey], textAlign = TextAlign.Center) }
        }
      }
    }
  }
}

@Composable
private fun ReviewContent(
  item: ReviewQueueItem,
  covered: Boolean,
  messages: CalmLensMessages,
  imageLoader: CalmLensImageLoader,
  onReveal: () -> Unit,
) {
  val style = LocalCalmLensStyle.current
  val url = safeMediaUrl(item.url)
  val label = item.alt ?: item.name ?: messages["openFile"]
  val visual = item.type == ReviewQueueItem.Type.IMAGE || item.type == ReviewQueueItem.Type.VIDEO
  when {
    item.type == ReviewQueueItem.Type.TEXT && item.text != null -> SelectionContainer {
      Text(
        item.text,
        Modifier.fillMaxWidth().background(style.surfaceColor(), RoundedCornerShape(style.cornerRadius())).padding(12.dp).testTag("queue.text"),
        color = style.textColor(),
      )
    }
    url == null -> Notice { Text(messages["noPreview"], Modifier.testTag("queue.no-preview"), color = style.mutedColor()) }
    visual && covered -> Notice {
      Text(messages["covered"], Modifier.testTag("queue.covered"), color = style.mutedColor(), textAlign = TextAlign.Center)
      OutlinedButton(onReveal, Modifier.testTag("queue.reveal")) { Text(messages["reveal"]) }
    }
    visual -> AttachedMedia(
      if (item.type == ReviewQueueItem.Type.IMAGE) MediaKind.IMAGE else MediaKind.VIDEO, url, label, "queue.media", imageLoader,
      Modifier.heightIn(max = 480.dp),
    )
    item.type == ReviewQueueItem.Type.AUDIO -> AttachedMedia(MediaKind.AUDIO, url, label, "queue.media", imageLoader)
    else -> Notice { FileLink(messages["openFile"], url, "queue.file") }
  }
}

@Composable
private fun Notice(content: @Composable () -> Unit) {
  val style = LocalCalmLensStyle.current
  Column(
    Modifier.fillMaxWidth().background(style.surfaceColor(), RoundedCornerShape(style.cornerRadius())).padding(24.dp),
    horizontalAlignment = Alignment.CenterHorizontally,
    verticalArrangement = Arrangement.spacedBy(10.dp),
  ) { content() }
}

@Composable
private fun ReviewFacts(item: ReviewQueueItem, messages: CalmLensMessages) {
  val style = LocalCalmLensStyle.current
  val facts = listOf(
    Triple("author", messages["author"], item.author),
    Triple("reason", messages["reason"], item.reason?.let(messages::get)),
    Triple("report-note", messages["reportNote"], item.reportNote),
    Triple("categories", messages["categories"], item.categories.joinToString(", ")),
    Triple("current", messages["current"], item.decision?.let(messages::get)),
    Triple("queued", messages["queued"], item.queuedAt?.let { formatTime(it.toEpochMilli()) }),
  ).filter { !it.third.isNullOrEmpty() }
  if (facts.isEmpty()) return
  Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
    for ((id, label, value) in facts) {
      Column {
        Text(label, color = style.mutedColor(), style = MaterialTheme.typography.labelMedium)
        Text(value.orEmpty(), Modifier.testTag("queue.$id"), color = style.textColor())
      }
    }
  }
}
