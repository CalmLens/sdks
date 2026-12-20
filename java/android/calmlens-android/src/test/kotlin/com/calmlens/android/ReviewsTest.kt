package com.calmlens.android

import com.calmlens.Transport
import com.calmlens.app.CalmLensCommentsClient
import com.calmlens.app.CommentLiveMessage
import com.calmlens.app.RatingSummary
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.nio.charset.StandardCharsets

class ReviewsTest {
  private fun reviewJson(id: String, title: String = "Solid", body: String = "Works well", rating: Int = 5, verified: Boolean = true) =
    """{"id":"$id","parentId":null,"depth":0,"author":{"authorId":"u1","name":"Sam","avatarUrl":null},"title":"$title","body":"$body","rating":$rating,"verified":$verified,"attachments":[],"status":"published","featured":false,"likes":0,"liked":false,"own":true,"replyCount":0,"createdAt":1700000000000,"editedAt":null,"replies":[]}"""

  private fun pageJson(posts: String, count: Int, avg: Double, viewer: String = "null") =
    """{"thread":{"threadId":"thr_1","status":"open","postCount":$count,"ratingSummary":{"count":$count,"average":$avg,"counts":{"1":0,"2":0,"3":0,"4":0,"5":$count}},"settings":{"signIn":{"sso":true,"email":false},"reactions":true,"sort":"newest","theme":{},"branding":true}},"posts":[$posts],"nextCursor":null,"restriction":null,"viewerReview":$viewer}"""

  @Test fun loadsSummaryPostsEditsFiltersAndHandlesLiveRating() = runBlocking {
    val requests = mutableListOf<String>()
    var postedOnce = false
    var currentTitle = "Great"
    var currentBody = "Love it"
    var currentRating = 5
    val transport = Transport { request ->
      val path = request.uri().path
      val query = request.uri().query ?: ""
      val method = request.method()
      requests.add("$method $path?$query")
      val rev = reviewJson("rev_1", title = currentTitle, body = currentBody, rating = currentRating, verified = true)
      val (status, json) = when {
        method == "POST" && path.endsWith("/sessions/sso") ->
          200 to """{"session":"sess_1","expiresAt":1900000000000,"author":{"authorId":"u1","name":"Sam","avatar":null,"email":null,"replyEmails":false,"publishedPosts":0,"createdAt":1,"lastSeenAt":1}}"""
        method == "GET" && path.endsWith("/posts") && query.contains("verified=true") ->
          200 to pageJson(rev, 1, currentRating.toDouble())
        method == "GET" && path.endsWith("/posts") ->
          200 to pageJson(if (postedOnce) rev else "", if (postedOnce) 1 else 0, if (postedOnce) currentRating.toDouble() else 0.0, if (postedOnce) rev else "null")
        method == "POST" && path.endsWith("/posts") -> {
          postedOnce = true
          201 to rev
        }
        method == "PATCH" && path.endsWith("/posts/rev_1") -> {
          currentTitle = "Updated"
          currentBody = "Still great"
          currentRating = 4
          200 to reviewJson("rev_1", title = currentTitle, body = currentBody, rating = currentRating, verified = true)
        }
        method == "GET" && path.endsWith("/post-counts") ->
          200 to """{"counts":{"sku-1":2,"sku-2":0},"ratings":{"sku-1":{"count":2,"average":4.5,"counts":{"1":0,"2":0,"3":0,"4":1,"5":1}}}}"""
        else -> 404 to """{"code":"misc/not-found"}"""
      }
      Transport.Response(status, mapOf("content-type" to listOf("application/json")), json.toByteArray(StandardCharsets.UTF_8))
    }

    val client = CalmLensCommentsClient.builder("proj_1").namespace("reviews").baseUrl("https://api.calmlens.test/v1").transport(transport).build()
    val state = ReviewsState(client, "sku-1")
    state.load("clct_test")
    assertTrue(state.signedIn)
    assertEquals(0L, state.thread!!.ratingSummary().count())

    state.draftBody = "Love it"
    assertNull(state.postReview())
    assertEquals("ratingRequired", state.error)

    state.draftRating = 5
    state.draftTitle = "Great"
    val created = state.postReview()
    assertNotNull(created)
    assertEquals("rev_1", created!!.id())
    assertTrue(created.verified())
    assertEquals(5.0, state.thread!!.ratingSummary().average(), 0.001)

    state.startEditReview(created)
    state.editRating = 4
    state.editTitle = "Updated"
    state.editBody = "Still great"
    state.saveEdit()
    assertEquals("Updated", state.viewerReview!!.title())
    assertEquals(4, state.viewerReview!!.rating())

    state.toggleVerifiedFilter()
    assertTrue(requests.any { it.startsWith("GET ") && it.contains("verified=true") })

    val liveMsg = CommentLiveMessage.parse("""{"type":"rating","ratingSummary":{"count":3,"average":4.3,"counts":{"1":0,"2":0,"3":1,"4":1,"5":1}}}""")
    assertNotNull(liveMsg)
    state.receive(liveMsg!!)
    assertEquals(3L, state.thread!!.ratingSummary().count())
    assertEquals(4.3, state.thread!!.ratingSummary().average(), 0.001)

    val summaries = client.reviewSummaries(listOf("sku-1", "sku-2"))
    assertEquals(2L, summaries["sku-1"]!!.count())
    assertEquals(4.5, summaries["sku-1"]!!.average(), 0.001)
    assertEquals(RatingSummary.EMPTY, summaries["sku-2"])
  }
}
