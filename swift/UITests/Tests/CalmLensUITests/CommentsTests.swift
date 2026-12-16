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

    await model.load("clct_user")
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

    await model.load("clct_user")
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
    await unrestrictedModel.load("clct_user")
    let unrestrictedView = CommentsContent(model: unrestrictedModel, messages: .comments)
    #expect((try? unrestrictedView.inspect().find(viewWithAccessibilityIdentifier: "comment.post_own.edit")) != nil)

    let restrictedModel = CommentsModel(projectId: "proj_1", thread: "article-1", baseURL: "https://api.example/v1",
      humanCheck: NoHumanCheck(), transport: OwnCommentTransport(restricted: true))
    await restrictedModel.load("clct_user")
    let restrictedView = CommentsContent(model: restrictedModel, messages: .comments)
    #expect((try? restrictedView.inspect().find(viewWithAccessibilityIdentifier: "comment.post_own.edit")) == nil)
    #expect((try? restrictedView.inspect().find(viewWithAccessibilityIdentifier: "comment.post_own.delete")) != nil)
  }

  @Test func retryReinvokesGetTokenAndStaticTokenStillWorks() async throws {
    actor TokenBox {
      var tokens: [String]
      var calls = 0
      init(_ tokens: [String]) { self.tokens = tokens }
      func next() -> String? {
        calls += 1
        return tokens.isEmpty ? nil : tokens.removeFirst()
      }
      func callCount() -> Int { calls }
    }

    struct TokenGateTransport: CalmLensTransport {
      func send(_ request: HTTPRequest) async throws -> HTTPResponse {
        if request.url.lastPathComponent == "sso" {
          let body = try #require(request.body.flatMap { JSONValue.parse($0)?.object })
          let token = body["token"]?.string
          if token == "clct_expired" {
            return HTTPResponse(status: 401, headers: ["content-type": "application/json"],
              body: Data(#"{"code":"client-token/expired","message":"Expired"}"#.utf8))
          }
          let sso = #"{"session":"sess_fresh","expiresAt":1800000000000,"author":{"authorId":"athr_1","name":"Ada","avatarUrl":null}}"#
          return HTTPResponse(status: 200, headers: ["content-type": "application/json"], body: Data(sso.utf8))
        }
        let page = """
        {
          "thread": {
            "threadId": "thr_1",
            "status": "open",
            "postCount": 0,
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
          "posts": [],
          "nextCursor": null
        }
        """
        return HTTPResponse(status: 200, headers: ["content-type": "application/json"], body: Data(page.utf8))
      }
    }

    let box = TokenBox(["clct_expired", "clct_fresh"])
    let model = CommentsModel(projectId: "proj_1", thread: "article-1", baseURL: "https://api.example/v1", humanCheck: NoHumanCheck(),
      transport: TokenGateTransport())
    await model.run(nil, getToken: { await box.next() }, live: false)

    #expect(model.loadFailed)
    #expect(!model.signedIn)
    #expect(await box.callCount() == 1)

    let view = CommentsContent(model: model, messages: .comments)
    let retryButton = try view.inspect().find(viewWithAccessibilityIdentifier: "comments.retry").button()
    try retryButton.tap()
    for _ in 0..<50 where model.loadFailed || !model.signedIn {
      try await Task.sleep(nanoseconds: 10_000_000)
    }

    #expect(!model.loadFailed)
    #expect(model.signedIn)
    #expect(model.authorToken == "clct_fresh")
    #expect(await box.callCount() == 2)

    let staticModel = CommentsModel(projectId: "proj_1", thread: "article-1", baseURL: "https://api.example/v1", humanCheck: NoHumanCheck(),
      transport: TokenGateTransport())
    await staticModel.run("clct_expired", live: false)
    #expect(staticModel.loadFailed)
    await staticModel.retry()
    #expect(staticModel.loadFailed)
    #expect(staticModel.authorToken == "clct_expired")
  }

  @Test func sessionInvalidRefreshesViaGetTokenAndRetriesAction() async throws {
    actor RefreshTransport: CalmLensTransport {
      var postAttempts = 0
      var ssoTokens: [String] = []

      func send(_ request: HTTPRequest) async throws -> HTTPResponse {
        if request.url.lastPathComponent == "sso" {
          let body = try JSONValue.parse(request.body ?? Data())?.object
          let token = body?["token"]?.string ?? ""
          ssoTokens.append(token)
          let session = token == "clct_initial" ? "sess_old" : "sess_new"
          let sso = #"{"session":"\#(session)","expiresAt":1800000000000,"author":{"authorId":"athr_1","name":"Ada","avatarUrl":null}}"#
          return HTTPResponse(status: 200, headers: ["content-type": "application/json"], body: Data(sso.utf8))
        }
        if request.method == "POST", request.url.lastPathComponent == "posts" {
          postAttempts += 1
          if request.header("Authorization") == "Bearer sess_old" {
            return HTTPResponse(status: 401, headers: ["content-type": "application/json"],
              body: Data(#"{"code":"author/session-invalid","message":"Session invalid"}"#.utf8))
          }
          let post = """
          {
            "id": "post_refreshed",
            "parentId": null,
            "depth": 0,
            "author": { "authorId": "athr_1", "name": "Ada", "avatarUrl": null },
            "body": "Hello again",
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
          """
          return HTTPResponse(status: 201, headers: ["content-type": "application/json"], body: Data(post.utf8))
        }
        let page = """
        {
          "thread": {
            "threadId": "thr_1",
            "status": "open",
            "postCount": 0,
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
          "posts": [],
          "nextCursor": null
        }
        """
        return HTTPResponse(status: 200, headers: ["content-type": "application/json"], body: Data(page.utf8))
      }
    }

    actor Counter {
      var tokens = ["clct_initial", "clct_refreshed"]
      func next() -> String? { tokens.isEmpty ? nil : tokens.removeFirst() }
    }

    let transport = RefreshTransport()
    let counter = Counter()
    let model = CommentsModel(projectId: "proj_1", thread: "article-1", baseURL: "https://api.example/v1", humanCheck: NoHumanCheck(),
      transport: transport)
    await model.run(nil, getToken: { await counter.next() }, live: false)

    #expect(model.signedIn)
    model.draft = "Hello again"
    let posted = await model.post()

    #expect(posted?.id == "post_refreshed")
    #expect(model.signedIn)
    #expect(model.error == nil)
    #expect(model.draft.isEmpty)
    #expect(model.comments.map(\.id) == ["post_refreshed"])
    #expect(await transport.ssoTokens == ["clct_initial", "clct_refreshed"])
    #expect(await transport.postAttempts == 2)
  }

  @Test func restrictedAuthorCannotLikeCommentsAndSortAttachUseAccentTint() async throws {
    struct LikeTransport: CalmLensTransport {
      let restricted: Bool
      func send(_ request: HTTPRequest) async throws -> HTTPResponse {
        if request.url.lastPathComponent == "sso" {
          let sso = #"{"session":"sess_1","expiresAt":1800000000000,"author":{"authorId":"athr_1","name":"Ada","avatarUrl":null}}"#
          return HTTPResponse(status: 200, headers: ["content-type": "application/json"], body: Data(sso.utf8))
        }
        let restrictionJSON = restricted ? #"{"status":"suspended","until":4102444800000}"# : "null"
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
              "attachmentUploaderId": "upl_attach",
              "sort": "newest",
              "theme": { "colorScheme": "light", "light": { "primary": "#5b4cf5", "surface": null } },
              "branding": false
            }
          },
          "posts": [
            {
              "id": "post_other",
              "parentId": null,
              "depth": 0,
              "author": { "authorId": "athr_2", "name": "Grace", "avatarUrl": null },
              "body": "Hello",
              "attachments": [],
              "status": "published",
              "featured": false,
              "likes": 2,
              "liked": false,
              "own": false,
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
      humanCheck: NoHumanCheck(), transport: LikeTransport(restricted: false))
    await unrestrictedModel.load("clct_user")
    let unrestrictedView = CommentsContent(model: unrestrictedModel, messages: .comments)
    let enabledLike = try unrestrictedView.inspect().find(viewWithAccessibilityIdentifier: "comment.post_other.like")
    #expect(!enabledLike.isDisabled())
    _ = try unrestrictedView.inspect().find(viewWithAccessibilityIdentifier: "comments.sort")
    _ = try unrestrictedView.inspect().find(viewWithAccessibilityIdentifier: "comments.attach")

    let restrictedModel = CommentsModel(projectId: "proj_1", thread: "article-1", baseURL: "https://api.example/v1",
      humanCheck: NoHumanCheck(), transport: LikeTransport(restricted: true))
    await restrictedModel.load("clct_user")
    let restrictedView = CommentsContent(model: restrictedModel, messages: .comments)
    let disabledLike = try restrictedView.inspect().find(viewWithAccessibilityIdentifier: "comment.post_other.like")
    #expect(disabledLike.isDisabled())
  }
}
#endif
