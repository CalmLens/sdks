#if canImport(SwiftUI)
import Foundation
import Testing

@testable import CalmLens
@testable import CalmLensUI

private final class ReviewsFakeTransport: CalmLensTransport, @unchecked Sendable {
  private let lock = NSLock()
  var requests: [(method: String, path: String, query: String, body: String)] = []
  var handler: (String, String, String, String) -> (Int, String)

  init(_ handler: @escaping (String, String, String, String) -> (Int, String)) {
    self.handler = handler
  }

  func send(_ request: HTTPRequest) async throws -> HTTPResponse {
    let body = request.body.flatMap { String(data: $0, encoding: .utf8) } ?? ""
    let query = request.url.query ?? ""
    lock.withLock {
      requests.append((request.method, request.url.path, query, body))
    }
    let (status, json) = handler(request.method, request.url.path, query, body)
    return HTTPResponse(status: status, headers: ["content-type": "application/json"], body: Data(json.utf8))
  }
}

private struct ReviewsNoopHumanCheck: HumanCheck {
  func run(_ required: HumanCheckRequired) async throws -> String { "tok_ok" }
}

private func reviewJSON(id: String, title: String? = "Solid", body: String = "Works well", rating: Int = 5, verified: Bool = true) -> String {
  let titleJSON = title.map { "\"\($0)\"" } ?? "null"
  return """
  {"id":"\(id)","parentId":null,"depth":0,"author":{"authorId":"u1","name":"Sam","avatarUrl":null},"title":\(titleJSON),"body":"\(body)","rating":\(rating),"verified":\(verified),"attachments":[],"status":"published","featured":false,"likes":0,"liked":false,"own":true,"replyCount":0,"createdAt":1700000000000,"editedAt":null,"replies":[]}
  """
}

private func pageJSON(posts: String, count: Int = 1, avg: Double = 5.0, viewer: String = "null") -> String {
  return """
  {"thread":{"threadId":"thr_1","status":"open","postCount":\(count),"ratingSummary":{"count":\(count),"average":\(avg),"counts":{"1":0,"2":0,"3":0,"4":0,"5":\(count)}},"settings":{"signIn":{"sso":true,"email":false},"reactions":true,"sort":"newest","theme":{},"branding":true}},"posts":[\(posts)],"nextCursor":null,"restriction":null,"viewerReview":\(viewer)}
  """
}

@MainActor @Suite struct ReviewsTests {
  @Test func loadsSummaryPostsEditsFiltersAndHandlesLiveRating() async throws {
    var postedOnce = false
    var currentTitle = "Great"
    var currentBody = "Love it"
    var currentRating = 5
    let transport = ReviewsFakeTransport { method, path, query, body in
      if method == "POST" && path.hasSuffix("/sessions/sso") {
        return (200, """
        {"session":"sess_1","expiresAt":1900000000000,"author":{"authorId":"u1","name":"Sam","avatar":null,"email":null,"replyEmails":false,"publishedPosts":0,"createdAt":1,"lastSeenAt":1}}
        """)
      }
      if method == "GET" && path.hasSuffix("/posts") {
        let rev = reviewJSON(id: "rev_1", title: currentTitle, body: currentBody, rating: currentRating, verified: true)
        if query.contains("verified=true") {
          return (200, pageJSON(posts: rev, count: 1, avg: Double(currentRating)))
        }
        return (200, pageJSON(
          posts: postedOnce ? rev : "",
          count: postedOnce ? 1 : 0,
          avg: postedOnce ? Double(currentRating) : 0,
          viewer: postedOnce ? rev : "null"
        ))
      }
      if method == "POST" && path.hasSuffix("/posts") {
        postedOnce = true
        return (201, reviewJSON(id: "rev_1", title: currentTitle, body: currentBody, rating: currentRating, verified: true))
      }
      if method == "PATCH" && path.hasSuffix("/posts/rev_1") {
        currentTitle = "Updated"
        currentBody = "Still great"
        currentRating = 4
        return (200, reviewJSON(id: "rev_1", title: currentTitle, body: currentBody, rating: currentRating, verified: true))
      }
      if method == "GET" && path.hasSuffix("/post-counts") {
        return (200, """
        {"counts":{"sku-1":2,"sku-2":0},"ratings":{"sku-1":{"count":2,"average":4.5,"counts":{"1":0,"2":0,"3":0,"4":1,"5":1}}}}
        """)
      }
      return (404, "{\"code\":\"misc/not-found\"}")
    }

    let model = ReviewsModel(
      projectId: "proj_1",
      thread: "sku-1",
      namespace: "reviews",
      baseURL: "https://api.calmlens.test/v1",
      humanCheck: ReviewsNoopHumanCheck(),
      transport: transport
    )
    await model.run("clct_test", live: false)
    #expect(model.signedIn)
    #expect(model.thread?.ratingSummary.count == 0)

    // Validation requires a 1-5 rating.
    model.draftBody = "Love it"
    #expect(await model.postReview() == nil)
    #expect(model.error == "ratingRequired")

    model.draftRating = 5
    model.draftTitle = "Great"
    let created = await model.postReview()
    #expect(created?.id == "rev_1")
    #expect(created?.verified == true)
    #expect(model.viewerReview?.id == "rev_1")
    #expect(model.thread?.ratingSummary.average == 5.0)

    // Edit own review.
    model.startEditReview(created!)
    model.editRating = 4
    model.editTitle = "Updated"
    model.editBody = "Still great"
    await model.saveEdit()
    #expect(model.viewerReview?.title == "Updated")
    #expect(model.viewerReview?.rating == 4)

    // Filter by verified sends verified=true.
    await model.toggleVerifiedFilter()
    #expect(transport.requests.contains { $0.method == "GET" && $0.query.contains("verified=true") })

    // Live rating message updates aggregate immediately.
    let liveMsg = CommentLiveMessage(json: """
    {"type":"rating","ratingSummary":{"count":3,"average":4.3,"counts":{"1":0,"2":0,"3":1,"4":1,"5":1}}}
    """)
    if let liveMsg { model.receive(liveMsg) }
    #expect(model.thread?.ratingSummary.count == 3)
    #expect(model.thread?.ratingSummary.average == 4.3)

    // reviewSummaries batches post-counts?ratings=true.
    let client = try CalmLensCommentsClient(projectId: "proj_1", namespace: "reviews", baseURL: "https://api.calmlens.test/v1", transport: transport)
    let summaries = try await client.reviewSummaries(threads: ["sku-1", "sku-2"])
    #expect(summaries["sku-1"]?.count == 2)
    #expect(summaries["sku-1"]?.average == 4.5)
    #expect(summaries["sku-2"] == .empty)
  }
}
#endif
