package com.calmlens.android

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.calmlens.ErrorCodes
import com.calmlens.Transport
import com.calmlens.app.AuthorRestriction
import com.calmlens.app.CalmLensCommentsClient
import com.calmlens.app.Comment
import com.calmlens.app.CommentLiveMessage
import com.calmlens.app.CommentThread
import com.calmlens.app.HumanCheck
import com.calmlens.app.RatingSummary
import com.calmlens.exception.CalmLensException
import java.util.Locale
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * A reviews section for a project with native apps on: aggregated star ratings, a 5→1 breakdown
 * histogram that filters reviews, photo and verified filters, sorting, an accessible 1–5 star
 * picker with optional headline and body, verified purchase badges, helpful votes, optional replies,
 * editing/deleting the viewer's own review, reports, live updates, and the project's human check.
 */
@Composable
public fun CalmLensReviews(
  thread: String,
  modifier: Modifier = Modifier,
  projectId: String? = null,
  token: String? = null,
  getToken: (suspend () -> String)? = null,
  tokenUrl: String? = null,
  namespace: String = "reviews",
  url: String? = null,
  title: String? = null,
  sort: String? = null,
  showTitle: Boolean = true,
  allowReplies: Boolean = true,
  baseUrl: String? = LocalCalmLensBaseUrl.current,
  cdnBaseUrl: String = LocalCalmLensCdnBaseUrl.current,
  messages: CalmLensMessages = CalmLensMessages.reviews,
  humanCheck: HumanCheck? = null,
  transport: Transport? = LocalCalmLensTransport.current,
  live: Boolean = true,
  liveTransport: CalmLensLiveTransport? = LocalCalmLensLiveTransport.current,
  imageLoader: CalmLensImageLoader = LocalCalmLensImageLoader.current,
  onReviewPosted: (Comment) -> Unit = {},
) {
  val resolvedProjectId = remember(projectId, token) {
    projectId ?: decodeClientTokenProjectId(token)
      ?: throw CalmLensException.of(ErrorCodes.SDK_INVALID_CONFIG, "projectId (or a static clct_ token) is required")
  }
  val webCheck = remember(cdnBaseUrl, resolvedProjectId) { WebViewHumanCheck(cdnBaseUrl, resolvedProjectId) }
  val client = remember(resolvedProjectId, namespace, baseUrl, transport, humanCheck) {
    CalmLensCommentsClient.builder(resolvedProjectId)
      .namespace(namespace)
      .baseUrl(baseUrl)
      .transport(transport)
      .humanCheck(humanCheck ?: webCheck)
      .build()
  }
  val currentOnReviewPosted by rememberUpdatedState(onReviewPosted)
  val state = remember(client, thread, sort) { ReviewsState(client, thread, url, title, sort) }
  val scope = rememberCoroutineScope()

  LaunchedEffect(state, url, title) {
    state.threadUrl = url
    state.threadTitle = title
  }
  LaunchedEffect(state, token, getToken, tokenUrl, transport, resolvedProjectId) {
    state.setTokenSource(token, getToken, tokenUrl, transport, resolvedProjectId)
    val resolved = when {
      token != null -> token
      getToken != null -> try { getToken() } catch (_: Throwable) { null }
      tokenUrl != null -> try { withContext(Dispatchers.IO) { fetchClientTokenFromUrl(transport, tokenUrl, resolvedProjectId) } } catch (_: Throwable) { null }
      else -> null
    }
    state.load(resolved)
  }
  LaunchedEffect(state, live, liveTransport) {
    if (live && liveTransport != null) state.listen(liveTransport)
  }

  val style = LocalCalmLensStyle.current
  Column(
    modifier = modifier.fillMaxWidth().background(style.background ?: Color.Transparent).padding(vertical = 4.dp),
    verticalArrangement = Arrangement.spacedBy(12.dp),
  ) {
    if (humanCheck == null) HumanCheckHost(webCheck)
    when {
      state.loadFailed -> {
        Text(messages["loadError"], color = style.dangerColor(), modifier = Modifier.testTag("reviews.load-failed"))
        Button(
          onClick = { scope.launch { state.retry() } },
          modifier = Modifier.testTag("reviews.retry"),
        ) { Text(messages["retry"]) }
      }
      state.thread == null -> {
        Text(messages["loading"], color = style.mutedColor(), modifier = Modifier.testTag("reviews.loading"))
      }
      else -> {
        val currentThread = state.thread!!
        ReviewsHeader(currentThread.ratingSummary(), state, messages, style) { star ->
          scope.launch { state.toggleRatingFilter(star) }
        }
        ReviewsToolbar(state, messages, style, scope)
        ReviewsComposerArea(currentThread, state, messages, style, showTitle, scope) { posted ->
          currentOnReviewPosted(posted)
        }
        state.statusMessage?.let { key ->
          Text(messages[key], color = style.mutedColor(), fontSize = 13.sp, modifier = Modifier.testTag("reviews.status"))
        }
        state.error?.let { code ->
          Text(messages.error(code), color = style.dangerColor(), fontSize = 13.sp, modifier = Modifier.testTag("reviews.error"))
        }
        if (state.reviews.isEmpty()) {
          Text(
            if (state.hasFilters) messages["noMatches"] else messages["empty"],
            color = style.mutedColor(),
            modifier = Modifier.testTag("reviews.empty"),
          )
        } else {
          state.reviews.forEach { review ->
            ReviewItem(review, currentThread, state, messages, style, showTitle, allowReplies, imageLoader, scope, currentOnReviewPosted)
          }
          if (state.nextCursor != null) {
            OutlinedButton(
              onClick = { scope.launch { state.loadMore() } },
              enabled = !state.busy,
              modifier = Modifier.testTag("reviews.load-more"),
            ) { Text(messages["loadMore"]) }
          }
        }
        if (currentThread.branding()) {
          val uriHandler = LocalUriHandler.current
          Text(
            messages["branding"],
            color = style.mutedColor(),
            fontSize = 12.sp,
            modifier = Modifier.testTag("reviews.branding").clickable { uriHandler.openUri("https://calmlens.com/comments") },
          )
        }
      }
    }
  }
}

@Composable
private fun ReviewsHeader(
  summary: RatingSummary,
  state: ReviewsState,
  messages: CalmLensMessages,
  style: CalmLensStyle,
  onSelectStar: (Int) -> Unit,
) {
  Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.testTag("reviews.summary")) {
    Text(messages["title"], fontWeight = FontWeight.SemiBold, fontSize = 18.sp, color = style.textColor(), modifier = Modifier.testTag("reviews.title"))
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
      val avgText = formatReviewAverage(summary.average())
      Text(avgText, fontWeight = FontWeight.Bold, fontSize = 28.sp, color = style.textColor(), modifier = Modifier.testTag("reviews.average"))
      Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        StarRow(
          rating = summary.average(),
          label = if (summary.count() > 0L) messages.format("ratingValueLabel", "rating" to avgText) else messages["noRatings"],
          style = style,
        )
        Text(
          if (summary.count() == 1L) messages.format("reviewCountOne", "count" to summary.count())
          else messages.format("reviewCount", "count" to summary.count()),
          fontSize = 13.sp,
          color = style.mutedColor(),
          modifier = Modifier.testTag("reviews.count"),
        )
      }
    }
    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
      for (star in 5 downTo 1) {
        val count = summary.countFor(star)
        val fraction = if (summary.count() > 0L) count.toFloat() / summary.count().toFloat() else 0f
        val active = state.filterRating == star
        val label = if (star == 1) messages.format("starLabelOne", "count" to star) else messages.format("starLabelMany", "count" to star)
        Row(
          verticalAlignment = Alignment.CenterVertically,
          horizontalArrangement = Arrangement.spacedBy(8.dp),
          modifier = Modifier
            .fillMaxWidth()
            .clickable(role = Role.Button) { onSelectStar(star) }
            .semantics {
              contentDescription = "$label, $count"
              selected = active
            }
            .testTag("reviews.histogram.$star"),
        ) {
          Text(label, fontSize = 12.sp, color = if (active) style.accentColor() else style.textColor(), modifier = Modifier.padding(end = 4.dp))
          Box(
            modifier = Modifier
              .weight(1f)
              .height(8.dp)
              .clip(CircleShape)
              .background(style.borderColor().copy(alpha = 0.4f)),
          ) {
            Box(
              modifier = Modifier
                .fillMaxWidth(fraction.coerceIn(0f, 1f))
                .height(8.dp)
                .clip(CircleShape)
                .background(if (active) style.accentColor() else style.accentColor().copy(alpha = 0.75f)),
            )
          }
          Text(count.toString(), fontSize = 12.sp, color = style.mutedColor())
        }
      }
    }
  }
}

@Composable
private fun ReviewsToolbar(
  state: ReviewsState,
  messages: CalmLensMessages,
  style: CalmLensStyle,
  scope: kotlinx.coroutines.CoroutineScope,
) {
  var sortOpen by remember { mutableStateOf(false) }
  FlowRow(
    modifier = Modifier.fillMaxWidth(),
    horizontalArrangement = Arrangement.spacedBy(8.dp),
    verticalArrangement = Arrangement.spacedBy(8.dp),
  ) {
    ReviewFilterChip(messages["withMedia"], state.filterWithMedia, style, "reviews.filter.media") {
      scope.launch { state.toggleMediaFilter() }
    }
    ReviewFilterChip(messages["verifiedOnly"], state.filterVerified, style, "reviews.filter.verified") {
      scope.launch { state.toggleVerifiedFilter() }
    }
    if (state.hasFilters) {
      TextButton(
        onClick = { scope.launch { state.clearFilters() } },
        modifier = Modifier.testTag("reviews.filter.clear"),
      ) { Text(messages["clearFilters"], color = style.accentColor()) }
    }
    Box {
      val currentSort = state.order ?: "newest"
      val sortLabel = when (currentSort) {
        "top" -> messages["sortTop"]
        "highest" -> messages["sortHighest"]
        "lowest" -> messages["sortLowest"]
        else -> messages["sortNewest"]
      }
      OutlinedButton(
        onClick = { sortOpen = true },
        enabled = !state.busy,
        modifier = Modifier.testTag("reviews.sort"),
      ) { Text("${messages["sortLabel"]}: $sortLabel") }
      DropdownMenu(expanded = sortOpen, onDismissRequest = { sortOpen = false }) {
        listOf(
          "newest" to messages["sortNewest"],
          "top" to messages["sortTop"],
          "highest" to messages["sortHighest"],
          "lowest" to messages["sortLowest"],
        ).forEach { (value, label) ->
          DropdownMenuItem(
            text = { Text(label) },
            onClick = {
              sortOpen = false
              scope.launch { state.sort(value) }
            },
          )
        }
      }
    }
  }
}

@Composable
private fun ReviewFilterChip(
  label: String,
  active: Boolean,
  style: CalmLensStyle,
  tag: String,
  onClick: () -> Unit,
) {
  Box(
    modifier = Modifier
      .clip(CircleShape)
      .background(if (active) style.accentColor() else style.surfaceColor())
      .border(1.dp, if (active) style.accentColor() else style.borderColor(), CircleShape)
      .clickable(role = Role.Button, onClick = onClick)
      .semantics { selected = active }
      .padding(horizontal = 12.dp, vertical = 6.dp)
      .testTag(tag),
  ) {
    Text(label, fontSize = 13.sp, color = if (active) style.accentTextColor() else style.textColor())
  }
}

@Composable
private fun ReviewsComposerArea(
  thread: CommentThread,
  state: ReviewsState,
  messages: CalmLensMessages,
  style: CalmLensStyle,
  showTitle: Boolean,
  scope: kotlinx.coroutines.CoroutineScope,
  onReviewPosted: (Comment) -> Unit,
) {
  when {
    !thread.isOpen() -> Text(messages["closed"], color = style.mutedColor(), modifier = Modifier.testTag("reviews.closed"))
    state.signedIn && state.restriction != null -> Text(
      if (state.restriction?.status() == "banned") messages["restrictedBanned"] else messages["restrictedSuspended"],
      color = style.mutedColor(),
      modifier = Modifier.testTag("reviews.restricted"),
    )
    !state.signedIn -> Text(
      messages["signInToReview"],
      color = style.mutedColor(),
      fontSize = 13.sp,
      modifier = Modifier.testTag("reviews.sign-in-prompt"),
    )
    state.editingReview != null -> ReviewForm(true, state, messages, style, showTitle, scope, onReviewPosted)
    state.viewerReview != null -> {
      val own = state.viewerReview!!
      Row(
        modifier = Modifier
          .fillMaxWidth()
          .clip(RoundedCornerShape(style.cornerRadius()))
          .background(style.surfaceColor())
          .border(1.dp, style.borderColor(), RoundedCornerShape(style.cornerRadius()))
          .padding(12.dp)
          .testTag("reviews.own-banner"),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
      ) {
        Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
          Text(messages["yourReview"], fontWeight = FontWeight.SemiBold, color = style.textColor())
          own.rating()?.let { rating ->
            StarRow(rating.toDouble(), messages.format("ratingValueLabel", "rating" to rating), style, 14.dp)
          }
        }
        OutlinedButton(
          onClick = { state.startEditReview(own) },
          modifier = Modifier.testTag("reviews.edit-own"),
        ) { Text(messages["editYourReview"]) }
      }
    }
    else -> ReviewForm(false, state, messages, style, showTitle, scope, onReviewPosted)
  }
}

@Composable
private fun ReviewForm(
  isEditing: Boolean,
  state: ReviewsState,
  messages: CalmLensMessages,
  style: CalmLensStyle,
  showTitle: Boolean,
  scope: kotlinx.coroutines.CoroutineScope,
  onReviewPosted: (Comment) -> Unit,
) {
  Column(
    modifier = Modifier
      .fillMaxWidth()
      .clip(RoundedCornerShape(style.cornerRadius()))
      .background(style.surfaceColor())
      .border(1.dp, style.borderColor(), RoundedCornerShape(style.cornerRadius()))
      .padding(12.dp),
    verticalArrangement = Arrangement.spacedBy(8.dp),
  ) {
    Text(messages[if (isEditing) "editYourReview" else "writeReview"], fontWeight = FontWeight.SemiBold, color = style.textColor())
    StarPicker(
      rating = if (isEditing) state.editRating else state.draftRating,
      onSelect = { if (isEditing) state.editRating = it else state.draftRating = it },
      messages = messages,
      style = style,
      tagPrefix = if (isEditing) "reviews.edit.star" else "reviews.star",
    )
    if (showTitle) {
      OutlinedTextField(
        value = if (isEditing) state.editTitle else state.draftTitle,
        onValueChange = { if (isEditing) state.editTitle = it else state.draftTitle = it },
        label = { Text(messages["titleLabel"]) },
        placeholder = { Text(messages["titlePlaceholder"]) },
        singleLine = true,
        modifier = Modifier.fillMaxWidth().testTag(if (isEditing) "reviews.edit.title" else "reviews.title-input"),
      )
    }
    OutlinedTextField(
      value = if (isEditing) state.editBody else state.draftBody,
      onValueChange = { if (isEditing) state.editBody = it else state.draftBody = it },
      label = { Text(messages["bodyLabel"]) },
      placeholder = { Text(messages["bodyPlaceholder"]) },
      minLines = 3,
      modifier = Modifier.fillMaxWidth().testTag(if (isEditing) "reviews.edit.body" else "reviews.composer"),
    )
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      if (isEditing) {
        Button(
          onClick = { scope.launch { state.saveEdit() } },
          enabled = !state.busy,
          colors = ButtonDefaults.buttonColors(containerColor = style.accentColor(), contentColor = style.accentTextColor()),
          modifier = Modifier.testTag("reviews.edit.save"),
        ) { Text(messages["saveChanges"]) }
        TextButton(
          onClick = { state.cancelEdit() },
          modifier = Modifier.testTag("reviews.edit.cancel"),
        ) { Text(messages["cancel"]) }
      } else {
        Button(
          onClick = {
            scope.launch {
              val posted = state.postReview() ?: return@launch
              onReviewPosted(posted)
            }
          },
          enabled = !state.busy,
          colors = ButtonDefaults.buttonColors(containerColor = style.accentColor(), contentColor = style.accentTextColor()),
          modifier = Modifier.testTag("reviews.post"),
        ) { Text(messages["submit"]) }
      }
    }
  }
}

@Composable
private fun StarRow(
  rating: Double,
  label: String,
  style: CalmLensStyle,
  size: androidx.compose.ui.unit.Dp = 16.dp,
) {
  val filled = Math.round(rating).toInt()
  Row(
    horizontalArrangement = Arrangement.spacedBy(2.dp),
    modifier = Modifier.clearAndSetSemantics { contentDescription = label },
  ) {
    for (star in 1..5) {
      val isFilled = star <= filled
      Icon(
        imageVector = if (isFilled) CalmLensVectors.StarFilled else CalmLensVectors.Star,
        contentDescription = null,
        tint = if (isFilled) style.accentColor() else style.accentColor().copy(alpha = 0.35f),
        modifier = Modifier.size(size),
      )
    }
  }
}

@Composable
private fun StarPicker(
  rating: Int,
  onSelect: (Int) -> Unit,
  messages: CalmLensMessages,
  style: CalmLensStyle,
  tagPrefix: String,
) {
  Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
    for (star in 1..5) {
      val label = if (star == 1) messages.format("starLabelOne", "count" to star) else messages.format("starLabelMany", "count" to star)
      val isFilled = star <= rating
      Icon(
        imageVector = if (isFilled) CalmLensVectors.StarFilled else CalmLensVectors.Star,
        contentDescription = label,
        tint = if (isFilled) style.accentColor() else style.accentColor().copy(alpha = 0.35f),
        modifier = Modifier
          .size(28.dp)
          .clickable(role = Role.RadioButton) { onSelect(star) }
          .semantics { selected = rating == star }
          .testTag("$tagPrefix.$star"),
      )
    }
  }
}

@Composable
private fun ReviewItem(
  review: Comment,
  thread: CommentThread,
  state: ReviewsState,
  messages: CalmLensMessages,
  style: CalmLensStyle,
  showTitle: Boolean,
  allowReplies: Boolean,
  imageLoader: CalmLensImageLoader,
  scope: kotlinx.coroutines.CoroutineScope,
  onReviewPosted: (Comment) -> Unit,
) {
  val id = review.id()
  Column(
    verticalArrangement = Arrangement.spacedBy(6.dp),
    modifier = Modifier.fillMaxWidth().padding(vertical = 6.dp).testTag("review.$id"),
  ) {
    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
      Text(review.authorName(), fontWeight = FontWeight.SemiBold, color = style.textColor(), modifier = Modifier.testTag("review.$id.author"))
      if (review.verified()) {
        Text(
          messages["verified"],
          fontSize = 11.sp,
          color = style.accentColor(),
          modifier = Modifier
            .clip(CircleShape)
            .background(style.accentColor().copy(alpha = 0.14f))
            .padding(horizontal = 6.dp, vertical = 2.dp)
            .testTag("review.$id.verified"),
        )
      }
      if (review.featured()) Text(messages["featured"], fontSize = 11.sp, color = style.accentColor())
      if (review.editedAt() != null) Text(messages["edited"], fontSize = 11.sp, color = style.mutedColor())
    }
    review.rating()?.let { rating ->
      StarRow(rating.toDouble(), messages.format("ratingValueLabel", "rating" to rating), style, 14.dp)
    }
    if (showTitle && !review.title().isNullOrBlank() && review.status() != "removed" && review.status() != "deleted") {
      Text(review.title()!!, fontWeight = FontWeight.SemiBold, color = style.textColor(), modifier = Modifier.testTag("review.$id.title"))
    }
    val text = when (review.status()) {
      "removed" -> messages["removedPlaceholder"]
      "deleted" -> messages["deletedPlaceholder"]
      else -> review.body() ?: ""
    }
    Text(
      text,
      color = if (review.status() == "removed" || review.status() == "deleted") style.mutedColor() else style.textColor(),
      modifier = Modifier.testTag("review.$id.body"),
    )
    if (review.status() != "removed" && review.status() != "deleted") {
      FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        if (thread.reactions()) {
          TextButton(
            onClick = { scope.launch { state.toggleHelpful(review) } },
            enabled = state.signedIn && state.restriction == null && !review.own(),
            modifier = Modifier.testTag("review.$id.helpful"),
          ) {
            Text(
              if (review.likes() > 0) messages.format("helpfulCount", "count" to review.likes()) else messages["helpful"],
            )
          }
        }
        if (allowReplies && state.signedIn && state.restriction == null && thread.isOpen() && review.depth() == 0) {
          TextButton(onClick = { state.replyingTo = id }, modifier = Modifier.testTag("review.$id.reply")) {
            Text(messages["reply"])
          }
        }
        if (review.own() && review.depth() == 0 && state.restriction == null) {
          TextButton(onClick = { state.startEditReview(review) }, modifier = Modifier.testTag("review.$id.edit")) {
            Text(messages["edit"])
          }
        }
        if (review.own()) {
          TextButton(onClick = { state.confirmingDelete = id }, modifier = Modifier.testTag("review.$id.delete")) {
            Text(messages["delete"], color = style.dangerColor())
          }
        } else if (state.signedIn) {
          TextButton(
            onClick = { scope.launch { state.report(id) } },
            enabled = id !in state.reported,
            modifier = Modifier.testTag("review.$id.report"),
          ) { Text(messages["report"]) }
        }
      }
    }
    if (state.confirmingDelete == id) {
      Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(messages["deleteConfirm"])
        TextButton(onClick = { scope.launch { state.delete(id) } }, modifier = Modifier.testTag("review.$id.confirm-delete")) {
          Text(messages["delete"], color = style.dangerColor())
        }
        TextButton(onClick = { state.confirmingDelete = null }) { Text(messages["cancel"]) }
      }
    }
    if (id in state.reported) {
      Text(messages["reportSubmitted"], fontSize = 12.sp, color = style.mutedColor())
    }
    if (state.replyingTo == id) {
      Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
        OutlinedTextField(
          value = state.replyBody,
          onValueChange = { state.replyBody = it },
          placeholder = { Text(messages["replyPlaceholder"]) },
          modifier = Modifier.fillMaxWidth().testTag("review.$id.reply-input"),
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
          Button(
            onClick = {
              scope.launch {
                val posted = state.postReply(id) ?: return@launch
                onReviewPosted(posted)
              }
            },
            enabled = state.replyBody.trim().isNotEmpty() && !state.busy,
            modifier = Modifier.testTag("review.$id.reply-submit"),
          ) { Text(messages["postReply"]) }
          TextButton(onClick = { state.replyingTo = null }) { Text(messages["cancel"]) }
        }
      }
    }
    if (allowReplies) {
      review.replies().forEach { reply ->
        Box(modifier = Modifier.padding(start = 16.dp)) {
          ReviewItem(reply, thread, state, messages, style, false, false, imageLoader, scope, onReviewPosted)
        }
      }
    }
  }
}

internal fun formatReviewAverage(average: Double): String =
  if (average == 0.0) "0" else String.format(Locale.ROOT, "%.1f", Math.round(average * 10.0) / 10.0)

internal class ReviewsState(
  private val client: CalmLensCommentsClient,
  private val threadKey: String,
  internal var threadUrl: String? = null,
  internal var threadTitle: String? = null,
  initialSort: String? = null,
) {
  var thread by mutableStateOf<CommentThread?>(null)
  val reviews = mutableStateListOf<Comment>()
  var viewerReview by mutableStateOf<Comment?>(null)
  var nextCursor by mutableStateOf<String?>(null)
  var loadFailed by mutableStateOf(false)
  var signedIn by mutableStateOf(false)
  var order by mutableStateOf(initialSort)
  var filterRating by mutableStateOf<Int?>(null)
  var filterWithMedia by mutableStateOf(false)
  var filterVerified by mutableStateOf(false)
  var draftRating by mutableIntStateOf(0)
  var draftTitle by mutableStateOf("")
  var draftBody by mutableStateOf("")
  var editingReview by mutableStateOf<Comment?>(null)
  var editRating by mutableIntStateOf(0)
  var editTitle by mutableStateOf("")
  var editBody by mutableStateOf("")
  var replyingTo by mutableStateOf<String?>(null)
  var replyBody by mutableStateOf("")
  var confirmingDelete by mutableStateOf<String?>(null)
  val reported = mutableStateListOf<String>()
  var busy by mutableStateOf(false)
  var error by mutableStateOf<String?>(null)
  var statusMessage by mutableStateOf<String?>(null)
  var restriction by mutableStateOf<AuthorRestriction?>(null)

  val hasFilters: Boolean get() = filterRating != null || filterWithMedia || filterVerified

  private var authorToken: String? = null
  private var staticToken: String? = null
  private var getToken: (suspend () -> String)? = null
  private var tokenUrl: String? = null
  private var tokenTransport: Transport? = null
  private var tokenProjectId: String? = null

  fun setTokenSource(token: String?, getToken: (suspend () -> String)?, tokenUrl: String?, transport: Transport?, projectId: String?) {
    staticToken = token
    this.getToken = getToken
    this.tokenUrl = tokenUrl
    tokenTransport = transport
    tokenProjectId = projectId
  }

  private suspend fun resolveDynamicToken(): String? {
    getToken?.let { return try { it() } catch (_: Throwable) { null } }
    val url = tokenUrl
    val pid = tokenProjectId
    if (url != null && pid != null) {
      return try { withContext(Dispatchers.IO) { fetchClientTokenFromUrl(tokenTransport, url, pid) } } catch (_: Throwable) { null }
    }
    return null
  }

  suspend fun retry() {
    val next = if (getToken != null || tokenUrl != null) resolveDynamicToken() else (staticToken ?: authorToken)
    load(next)
  }

  suspend fun load(token: String?) {
    if (authorToken != token) {
      signedIn = false
      viewerReview = null
      editingReview = null
      authorToken = token
      client.setSession(null)
    }
    loadFailed = false
    error = null
    try {
      val page = withContext(Dispatchers.IO) {
        if (token != null && !client.isSignedIn) client.signIn(token)
        client.list(threadKey, order, null, null, filterRating, filterWithMedia, filterVerified)
      }
      signedIn = client.isSignedIn
      thread = page.thread()
      reviews.clear()
      reviews.addAll(page.posts())
      viewerReview = page.viewerReview()
      nextCursor = page.nextCursor()
      restriction = page.restriction()
    } catch (_: Throwable) {
      loadFailed = true
    }
  }

  private suspend fun reloadFiltered() {
    if (busy) return
    busy = true
    try {
      val page = attempt { client.list(threadKey, order, null, null, filterRating, filterWithMedia, filterVerified) } ?: return
      thread = page.thread()
      reviews.clear()
      reviews.addAll(page.posts())
      viewerReview = page.viewerReview()
      nextCursor = page.nextCursor()
      restriction = page.restriction()
    } finally {
      busy = false
    }
  }

  suspend fun sort(value: String) {
    order = value
    reloadFiltered()
  }

  suspend fun toggleRatingFilter(star: Int) {
    filterRating = if (filterRating == star) null else star
    reloadFiltered()
  }

  suspend fun toggleMediaFilter() {
    filterWithMedia = !filterWithMedia
    reloadFiltered()
  }

  suspend fun toggleVerifiedFilter() {
    filterVerified = !filterVerified
    reloadFiltered()
  }

  suspend fun clearFilters() {
    filterRating = null
    filterWithMedia = false
    filterVerified = false
    reloadFiltered()
  }

  suspend fun loadMore() {
    val cursor = nextCursor ?: return
    if (busy) return
    busy = true
    try {
      val page = attempt { client.list(threadKey, order, cursor, null, filterRating, filterWithMedia, filterVerified) } ?: return
      thread = page.thread()
      val seen = reviews.map { it.id() }.toSet()
      reviews.addAll(page.posts().filter { it.id() !in seen })
      nextCursor = page.nextCursor()
    } finally {
      busy = false
    }
  }

  suspend fun postReview(): Comment? {
    if (busy) return null
    if (draftRating !in 1..5) {
      error = "ratingRequired"
      return null
    }
    val body = draftBody.trim()
    if (body.isEmpty()) return null
    val title = draftTitle.trim().ifEmpty { null }
    busy = true
    statusMessage = null
    try {
      val posted = attempt { client.post(threadKey, null, body, title, draftRating, emptyList(), threadUrl, threadTitle) } ?: return null
      if (posted.status() == "removed") {
        statusMessage = "reviewRemoved"
        return posted
      }
      draftRating = 0
      draftTitle = ""
      draftBody = ""
      viewerReview = posted
      statusMessage = if (posted.status() == "pending") "reviewPending" else "reviewSubmitted"
      load(authorToken)
      return posted
    } finally {
      busy = false
    }
  }

  fun startEditReview(review: Comment) {
    editingReview = review
    editRating = review.rating() ?: 0
    editTitle = review.title() ?: ""
    editBody = review.body() ?: ""
    error = null
  }

  fun cancelEdit() {
    editingReview = null
    error = null
  }

  suspend fun saveEdit() {
    val target = editingReview ?: return
    if (busy) return
    if (editRating !in 1..5) {
      error = "ratingRequired"
      return
    }
    val body = editBody.trim()
    if (body.isEmpty()) return
    busy = true
    try {
      val updated = attempt { client.edit(target.id(), body, editTitle, editRating) } ?: return
      editingReview = null
      if (viewerReview?.id() == updated.id()) viewerReview = updated
      statusMessage = "reviewUpdated"
      load(authorToken)
    } finally {
      busy = false
    }
  }

  suspend fun postReply(parentId: String): Comment? {
    if (busy) return null
    val body = replyBody.trim()
    if (body.isEmpty()) return null
    busy = true
    try {
      val posted = attempt { client.post(threadKey, parentId, body, null, null, emptyList(), threadUrl, threadTitle) } ?: return null
      replyBody = ""
      replyingTo = null
      replace(parentId) { it.withReplies(it.replies() + posted, it.replyCount() + if (isVisible(posted)) 1 else 0) }
      return posted
    } finally {
      busy = false
    }
  }

  suspend fun toggleHelpful(review: Comment) {
    val liked = !review.liked()
    val likes = attempt { client.setLiked(review.id(), liked) } ?: return
    replace(review.id()) { it.withLikes(likes, liked) }
  }

  suspend fun delete(id: String) {
    attempt { client.delete(id) } ?: return
    confirmingDelete = null
    if (viewerReview?.id() == id) viewerReview = null
    reviews.removeAll { it.id() == id }
    load(authorToken)
  }

  suspend fun report(id: String) {
    attempt { client.report(id, null) } ?: return
    if (id !in reported) reported.add(id)
  }

  suspend fun listen(transport: CalmLensLiveTransport) {
    var wait = 1_000L
    while (currentCoroutineContext().isActive) {
      if (thread != null) {
        val texts = Channel<String>(Channel.UNLIMITED)
        val opened = System.currentTimeMillis()
        var received = false
        val connection = try {
          transport.connect(client.liveUrl(threadKey), mapOf("User-Agent" to "calmlens-android"), object : CalmLensLiveTransport.Listener {
            override fun onMessage(text: String) { texts.trySend(text) }
            override fun onClosed() { texts.close() }
          })
        } catch (_: RuntimeException) {
          null
        }
        if (connection != null) {
          try {
            for (text in texts) {
              val message = CommentLiveMessage.parse(text) ?: continue
              received = true
              receive(message)
            }
          } finally {
            connection.close()
          }
        }
        if (received || System.currentTimeMillis() - opened >= 30_000L) wait = 1_000L
      }
      delay(wait)
      wait = minOf(wait * 2, 30_000L)
    }
  }

  fun receive(message: CommentLiveMessage) {
    when (message.type()) {
      "count" -> thread = thread?.let { withThread(it, postCount = message.postCount()) }
      "rating" -> thread = thread?.let { withThread(it, ratingSummary = message.ratingSummary()) }
      "thread" -> thread = thread?.let { withThread(it, status = message.status()) }
      "removed" -> {
        val id = message.postId()
        reviews.removeAll { it.id() == id }
        if (viewerReview?.id() == id) viewerReview = null
      }
      "post" -> {
        val arrived = message.post()
        val index = reviews.indexOfFirst { it.id() == arrived.id() }
        if (index >= 0) {
          val shown = reviews[index]
          reviews[index] = Comment(
            arrived.id(), arrived.parentId(), arrived.depth(), arrived.authorId(), arrived.authorName(), arrived.authorAvatarUrl(),
            arrived.title(), arrived.body(), arrived.rating(), arrived.verified(), arrived.attachments(), arrived.status(),
            arrived.featured(), arrived.likes(), shown.liked(), shown.own(), arrived.replyCount(), arrived.createdAt(),
            arrived.editedAt(), shown.replies(),
          )
        } else if (arrived.parentId() == null && isVisible(arrived)) {
          reviews.add(0, arrived)
        }
      }
    }
  }

  private fun replace(id: String, change: (Comment) -> Comment) {
    val updated = reviews.map { item ->
      if (item.id() == id) change(item) else item.withReplies(item.replies().map { r -> if (r.id() == id) change(r) else r }, item.replyCount())
    }
    reviews.clear()
    reviews.addAll(updated)
  }

  private fun withThread(
    thread: CommentThread,
    status: String = thread.status(),
    postCount: Long = thread.postCount(),
    ratingSummary: RatingSummary = thread.ratingSummary(),
  ) = CommentThread(
    thread.threadId(), status, postCount, ratingSummary, thread.ssoSignIn(), thread.emailSignIn(),
    thread.reactions(), thread.avatarUploaderId(), thread.attachmentUploaderId(), thread.sort(), thread.theme(), thread.branding(),
  )

  private suspend fun <T> attempt(block: () -> T): T? {
    error = null
    return try {
      withContext(Dispatchers.IO) { block() }
    } catch (failure: CalmLensException) {
      if (failure.code == ErrorCodes.AUTHOR_RESTRICTED) {
        restriction = AuthorRestriction("suspended", null)
      } else {
        error = failure.code
      }
      null
    } catch (_: Throwable) {
      error = ErrorCodes.SDK_TRANSPORT_ERROR
      null
    }
  }

  private companion object {
    fun isVisible(comment: Comment) = comment.status() == "published" || comment.status() == "limited"
  }
}
