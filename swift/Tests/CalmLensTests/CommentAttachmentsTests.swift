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
