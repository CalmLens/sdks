#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
import Foundation
import SwiftUI
import Testing
import ViewInspector

@testable import CalmLens
@testable import CalmLensUI

@MainActor @Suite struct CommentsTests {
  private struct NoHumanCheck: HumanCheck {
    func run(_ required: HumanCheckRequired) async throws -> String { "pass" }
  }

  private actor OverlappingTransport: CalmLensTransport {
    enum Mode {
      case cancelOnTaskCancel
      case holdAndFailAfterReplaced
    }

    let mode: Mode
    private var anonymousStartedContinuation: CheckedContinuation<Void, Never>?
    private var anonymousStarted = false
    private var heldContinuation: CheckedContinuation<HTTPResponse, any Error>?

    init(mode: Mode) {
      self.mode = mode
    }

    func waitForAnonymousRequest() async {
      if anonymousStarted { return }
      await withCheckedContinuation { continuation in
        anonymousStartedContinuation = continuation
      }
    }

    func releaseHeldAnonymousFailure() {
      heldContinuation?.resume(
        returning: HTTPResponse(
          status: 400, headers: ["content-type": "application/json"],
          body: Data(#"{"code":"validation/invalid-request","message":"bad"}"#.utf8)))
      heldContinuation = nil
    }

    func send(_ request: HTTPRequest) async throws -> HTTPResponse {
      if request.url.lastPathComponent == "sso" {
        let ssoBody = #"{"session":"sess_1","expiresAt":1800000000000,"author":{"authorId":"athr_1","name":"Ada","avatarUrl":null}}"#
        return HTTPResponse(status: 200, headers: ["content-type": "application/json"], body: Data(ssoBody.utf8))
      }

      let isSignedIn = request.header("Authorization") == "Bearer sess_1"
      if !isSignedIn {
        anonymousStarted = true
        anonymousStartedContinuation?.resume()
        anonymousStartedContinuation = nil

        switch mode {
        case .cancelOnTaskCancel:
          return try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { continuation in
              heldContinuation = continuation
            }
          } onCancel: {
            Task { await self.cancelHeld() }
          }
        case .holdAndFailAfterReplaced:
          return try await withCheckedThrowingContinuation { continuation in
            heldContinuation = continuation
          }
        }
      }

      return HTTPResponse(status: 200, headers: ["content-type": "application/json"], body: Data(Self.pageJSON(postId: "post_signed_in").utf8))
    }

    private func cancelHeld() {
      heldContinuation?.resume(throwing: CancellationError())
      heldContinuation = nil
    }

    private static func pageJSON(postId: String) -> String {
      """
      {
        "thread": {
          "threadId": "thr_1",
          "status": "open",
          "postCount": 1,
          "settings": {
            "signIn": { "sso": true, "email": false },
            "reactions": true,
            "avatarUploaderId": null,
            "attachmentUploaderId": null,
            "sort": "newest",
            "theme": { "colorScheme": "auto" },
            "branding": false
          }
        },
        "posts": [
          {
            "id": "\(postId)",
            "parentId": null,
            "depth": 0,
            "author": { "authorId": "athr_1", "name": "Ada", "avatarUrl": null },
            "body": "Hello",
            "attachments": [],
            "status": "published",
            "featured": false,
            "likes": 0,
            "liked": false,
            "own": false,
            "replyCount": 0,
            "createdAt": 1765000000000,
            "editedAt": null
          }
        ],
        "nextCursor": null
      }
      """
    }
  }

  private struct FailingTransport: CalmLensTransport {
    func send(_ request: HTTPRequest) async throws -> HTTPResponse {
      HTTPResponse(status: 500, headers: ["content-type": "application/json"], body: Data(#"{"code":"internal/error","message":"boom"}"#.utf8))
    }
  }

  @Test func cancellingInFlightLoadWhenAuthorTokenResolvesDoesNotSetLoadFailed() async throws {
    let transport = OverlappingTransport(mode: .cancelOnTaskCancel)
    let model = CommentsModel(projectId: "proj_1", thread: "article-1", baseURL: "https://api.example/v1", humanCheck: NoHumanCheck(),
      transport: transport)

    let initialTask = Task { await model.load(nil) }
    await transport.waitForAnonymousRequest()
    initialTask.cancel()

    await model.load("clat_user")
    await initialTask.value

    #expect(!model.loadFailed)
    #expect(model.signedIn)
    #expect(model.thread?.threadId == "thr_1")
    #expect(model.comments.map(\.id) == ["post_signed_in"])
  }

  @Test func staleGenerationFailureAfterOverlappingLoadDoesNotOverwriteState() async throws {
    let transport = OverlappingTransport(mode: .holdAndFailAfterReplaced)
    let model = CommentsModel(projectId: "proj_1", thread: "article-1", baseURL: "https://api.example/v1", humanCheck: NoHumanCheck(),
      transport: transport)

    let staleTask = Task { await model.load(nil) }
    await transport.waitForAnonymousRequest()

    await model.load("clat_user")
    await transport.releaseHeldAnonymousFailure()
    await staleTask.value

    #expect(!model.loadFailed)
    #expect(model.signedIn)
    #expect(model.thread?.threadId == "thr_1")
    #expect(model.comments.map(\.id) == ["post_signed_in"])
  }

  @Test func nonCancelledCurrentGenerationFailureSetsLoadFailed() async {
    let model = CommentsModel(projectId: "proj_1", thread: "article-1", baseURL: "https://api.example/v1", humanCheck: NoHumanCheck(),
      transport: FailingTransport())

    await model.load(nil)

    #expect(model.loadFailed)
    #expect(model.thread == nil)
  }

  @Test func restrictedAuthorCannotEditOwnCommentButCanDelete() async throws {
    struct OwnCommentTransport: CalmLensTransport {
      let restricted: Bool
      func send(_ request: HTTPRequest) async throws -> HTTPResponse {
        if request.url.lastPathComponent == "sso" {
          let sso = #"{"session":"sess_1","expiresAt":1800000000000,"author":{"authorId":"athr_1","name":"Ada","avatarUrl":null}}"#
          return HTTPResponse(status: 200, headers: ["content-type": "application/json"], body: Data(sso.utf8))
        }
        let restrictionJSON = restricted ? #"{"status":"banned","until":null}"# : "null"
        let page = """
        {
          "thread": {
            "threadId": "thr_1",
            "status": "open",
            "postCount": 1,
            "settings": {
              "signIn": { "sso": true, "email": false },
              "reactions": true,
              "avatarUploaderId": null,
              "attachmentUploaderId": null,
              "sort": "newest",
              "theme": { "colorScheme": "auto" },
              "branding": false
            }
          },
          "posts": [
            {
              "id": "post_own",
              "parentId": null,
              "depth": 0,
              "author": { "authorId": "athr_1", "name": "Ada", "avatarUrl": null },
              "body": "Mine",
              "attachments": [],
              "status": "published",
              "featured": false,
              "likes": 0,
              "liked": false,
              "own": true,
              "replyCount": 0,
              "createdAt": 1765000000000,
              "editedAt": null
            }
          ],
          "nextCursor": null,
          "restriction": \(restrictionJSON)
        }
        """
        return HTTPResponse(status: 200, headers: ["content-type": "application/json"], body: Data(page.utf8))
      }
    }

    let unrestrictedModel = CommentsModel(projectId: "proj_1", thread: "article-1", baseURL: "https://api.example/v1",
      humanCheck: NoHumanCheck(), transport: OwnCommentTransport(restricted: false))
    await unrestrictedModel.load("clat_user")
    let unrestrictedView = CommentsContent(model: unrestrictedModel, messages: .comments)
    #expect((try? unrestrictedView.inspect().find(viewWithAccessibilityIdentifier: "comment.post_own.edit")) != nil)

    let restrictedModel = CommentsModel(projectId: "proj_1", thread: "article-1", baseURL: "https://api.example/v1",
      humanCheck: NoHumanCheck(), transport: OwnCommentTransport(restricted: true))
    await restrictedModel.load("clat_user")
    let restrictedView = CommentsContent(model: restrictedModel, messages: .comments)
    #expect((try? restrictedView.inspect().find(viewWithAccessibilityIdentifier: "comment.post_own.edit")) == nil)
    #expect((try? restrictedView.inspect().find(viewWithAccessibilityIdentifier: "comment.post_own.delete")) != nil)
  }
}
#endif
