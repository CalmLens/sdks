import Foundation
import Testing

@testable import CalmLens

struct CommentAttachmentsTests {
  @Test func decodesCommentAttachmentsAndThreadAttachmentUploaderId() throws {
    let json = JSONValue.object([
      "thread": [
        "threadId": "cthr_1",
        "status": "open",
        "commentCount": 1,
        "settings": [
          "signIn": ["sso": true, "email": false],
          "reactions": true,
          "avatarUploaderId": .null,
          "attachmentUploaderId": "upl_attach",
          "sort": "newest",
          "theme": ["colorScheme": "auto"],
          "branding": false,
        ],
      ],
      "comments": [
        [
          "id": "cmt_1",
          "parentId": .null,
          "depth": 0,
          "author": ["id": "cmtr_1", "name": "Ada", "avatarUrl": .null],
          "body": "Look",
          "attachments": [
            [
              "assetId": "asset_img",
              "type": "image",
              "url": "https://cdn.example/v1/assets/proj/asset_img/rendered",
              "previewUrl": "https://cdn.example/v1/assets/proj/asset_img/preview",
            ],
            [
              "assetId": "asset_vid",
              "type": "video",
              "url": "https://cdn.example/v1/assets/proj/asset_vid/rendered",
              "previewUrl": "https://cdn.example/v1/assets/proj/asset_vid/preview",
            ],
          ],
          "status": "published",
          "featured": false,
          "likes": 0,
          "liked": false,
          "own": false,
          "replyCount": 0,
          "createdAt": 1_765_000_000_000,
          "editedAt": .null,
        ],
      ],
      "nextCursor": .null,
    ])
    let page = try CommentPage(json.object!)
    #expect(page.thread.attachmentUploaderId == "upl_attach")
    #expect(page.comments.first?.attachments == [
      CommentAttachment(
        assetId: "asset_img",
        type: "image",
        url: "https://cdn.example/v1/assets/proj/asset_img/rendered",
        previewURL: "https://cdn.example/v1/assets/proj/asset_img/preview"
      ),
      CommentAttachment(
        assetId: "asset_vid",
        type: "video",
        url: "https://cdn.example/v1/assets/proj/asset_vid/rendered",
        previewURL: "https://cdn.example/v1/assets/proj/asset_vid/preview"
      ),
    ])

    let liveJSON = #"{"type":"comment","comment":{"id":"cmt_2","parentId":null,"depth":0,"author":{"id":"cmtr_1","name":"Ada","avatarUrl":null},"body":"Live","attachments":[{"assetId":"asset_live","type":"image","url":"https://cdn.example/rendered","previewUrl":"https://cdn.example/preview"}],"status":"published","featured":false,"likes":0,"liked":false,"own":false,"replyCount":0,"createdAt":1765000000000,"editedAt":null}}"#
    guard case .comment(let liveComment) = CommentLiveMessage(json: liveJSON) else {
      Issue.record("Expected live comment message")
      return
    }
    #expect(liveComment.attachments.map(\.assetId) == ["asset_live"])
  }
}

private actor BundleTransport: CalmLensTransport {
  var requests: [HTTPRequest] = []
  func send(_ request: HTTPRequest) async throws -> HTTPResponse {
    requests.append(request)
    let body: String
    switch request.url.lastPathComponent {
    case "comment-attachments": body = #"{"bundleId":"b_1","uploaderId":"upl_attach","tokens":["first","second"]}"#
    case "assets": body = #"{"id":"ast_1","name":"file","upload":{"status":"completed"},"classification":{"status":"pending"}}"#
    default: body = #"{"id":"cmt_1","author":{"id":"cmtr_1","name":"Reader"},"body":"Look","status":"published","createdAt":1}"#
    }
    return HTTPResponse(status: 201, headers: ["Content-Type": "application/json"], body: Data(body.utf8))
  }
}

@Test func uploadsBeforePostingAnAttachedReply() async throws {
  let transport = BundleTransport()
  let client = try CalmLensCommentsClient(projectId: "proj_1", session: "reader", transport: transport)
  let reply = try await client.post(thread: "news", parentId: "cmt_parent", body: "Look", attachments: [
    .data(Data([1]), name: "cat.jpg", contentType: "image/jpeg"),
    .data(Data([2]), name: "dog.mp4", contentType: "video/mp4"),
  ])
  #expect(reply.id == "cmt_1")
  let requests = await transport.requests
  #expect(requests.map { $0.url.lastPathComponent } == ["comment-attachments", "assets", "assets", "comments"])
  #expect(requests.map { $0.headers["Authorization"] } == ["Bearer reader", "Bearer first", "Bearer second", "Bearer reader"])
  let data = try #require(requests.last?.body)
  let posted = try #require(JSONSerialization.jsonObject(with: data) as? [String: Any])
  #expect(posted["bundleId"] as? String == "b_1")
  #expect(posted["parentId"] as? String == "cmt_parent")
}
