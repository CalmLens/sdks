#if canImport(SwiftUI)
import Foundation
import Testing

@testable import CalmLens
@testable import CalmLensUI

/// Photos the editor sends as background uploads, which outlive the view that started them.
@MainActor @Suite struct BackgroundPhotosTests {
  @Test func aReopenedEditorShowsAnUnfinishedUploadAndAddsItOnce() async throws {
    let phone = try Phone()
    let first = phone.editor()
    first.pick()
    let sent = try await phone.system.next()
    first.close()

    let second = phone.editor()
    await second.model.uploads.restore()
    #expect(second.model.uploads.items.map(\.stage) == [.uploading])
    #expect(second.model.uploads.items.map(\.file.name) == ["photo.jpg"])
    phone.system.answer(sent, "ast_1")
    try await until { second.added == ["ast_1"] }
    try await phone.untilForgotten()

    let third = phone.editor()
    await third.model.uploads.restore()
    #expect(third.model.uploads.items.isEmpty)
    #expect(first.added.isEmpty)
    #expect(third.added.isEmpty)
  }

  @Test func aPhotoThatFinishedWhileTheEditorWasClosedIsAddedWhenItOpens() async throws {
    let phone = try Phone()
    let first = phone.editor()
    first.pick()
    let sent = try await phone.system.next()
    first.close()
    phone.system.answer(sent, "ast_1")
    try await until { await phone.uploads.uploads().map(\.status) == [.uploaded] }
    #expect(first.added.isEmpty)

    let second = phone.editor()
    await second.model.uploads.restore()
    try await until { second.added == ["ast_1"] }
    try await phone.untilForgotten()
  }

  @Test func closingTheEditorWhileAPhotoIsHandedOverStillSendsIt() async throws {
    let phone = try Phone()
    let editor = phone.editor()
    editor.pick()
    editor.close()
    let sent = try await phone.system.next()
    #expect(phone.system.cancelled.isEmpty)

    await editor.model.uploads.restore()
    phone.system.answer(sent, "ast_1")
    try await until { editor.added == ["ast_1"] }
  }

  @Test func removingAnUploadingPhotoCancelsIt() async throws {
    let phone = try Phone()
    let first = phone.editor()
    first.pick()
    let sent = try await phone.system.next()
    first.close()

    let second = phone.editor()
    await second.model.uploads.restore()
    second.model.uploads.remove(try #require(second.model.uploads.items.first).id)
    try await phone.untilForgotten()
    #expect(phone.system.cancelled == [sent.label])
    #expect(second.model.uploads.items.isEmpty)
  }

  @Test func someoneElseDoesNotSeeTheUploads() async throws {
    let phone = try Phone()
    let first = phone.editor()
    first.pick()
    let sent = try await phone.system.next()
    first.close()

    for author in ["bob", nil] {
      phone.person.author = author
      let other = phone.editor()
      await other.model.uploads.restore()
      #expect(other.model.uploads.items.isEmpty)
      other.close()
    }

    phone.person.author = "ann"
    let again = phone.editor()
    await again.model.uploads.restore()
    phone.system.answer(sent, "ast_1")
    try await until { again.added == ["ast_1"] }
  }

  @Test func aRefusedPhotoCanBeTriedAgain() async throws {
    let phone = try Phone()
    let editor = phone.editor()
    editor.pick()
    phone.system.refuse(try await phone.system.next(), 415, "upload/unsupported-type")
    try await until { editor.model.uploads.items.map(\.errorCode) == ["upload/unsupported-type"] }

    editor.model.uploads.retry(try #require(editor.model.uploads.items.first).id)
    phone.system.answer(try await phone.system.next(), "ast_1")
    try await until { editor.added == ["ast_1"] }
  }

  @Test func aSessionNamesItsUploaderAndAPI() throws {
    for baseURL in [nil, "https://api.example.test/v1"] {
      let identifier = PhotoUploadSessions.identifier(uploaderId: "upl_1", baseURL: baseURL)
      let found = try #require(PhotoUploadSessions.uploader(identifier))
      #expect(found.uploaderId == "upl_1")
      #expect(found.baseURL == baseURL)
    }
    #expect(!CalmLensPhotoEditor.handleBackgroundEvents(forSession: "com.calmlens.uploads.upl_1") {})
  }
}

private struct TimedOut: Error {}

@MainActor private func until(_ condition: () async -> Bool) async throws {
  for _ in 0..<500 {
    if await condition() { return }
    try await Task.sleep(nanoseconds: 10_000_000)
  }
  throw TimedOut()
}

/// A phone whose photo editors share the uploader's background uploads.
@MainActor private final class Phone {
  let system = FakeSystem()
  let person = Person()
  let client: CalmLensAppClient
  let uploads: CalmLensBackgroundUploads
  private let root = FileManager.default.temporaryDirectory.appendingPathComponent("photos-\(UUID().uuidString)", isDirectory: true)

  init() throws {
    client = try CalmLensAppClient(uploaderId: "upl_1", getToken: { [person] in person.token() }, transport: NoAPI())
    uploads = CalmLensBackgroundUploads(client: client, sessionIdentifier: "photos", store: try BackgroundUploadStore(root: root),
      transfers: system, settings: .init())
  }

  deinit { try? FileManager.default.removeItem(at: root) }

  func editor() -> Editor { Editor(client, uploads) }

  func untilForgotten() async throws { try await until { await uploads.uploads().isEmpty } }
}

@MainActor private final class Editor {
  let model: PhotoEditorModel
  private(set) var added: [String] = []
  private var configuration = PhotoEditorConfiguration(photos: [], maxPhotos: 6, disabled: false, messages: .photos, uploaderMessages: .uploader)

  init(_ client: CalmLensAppClient, _ uploads: CalmLensBackgroundUploads) {
    model = PhotoEditorModel(client: client)
    model.uploads.background = uploads
    configuration.onAdd = { [weak self] in self?.added.append($0.assetId) }
    model.sync(configuration)
  }

  func pick() { model.add([PickedFile(name: "photo.jpg", contentType: "image/jpeg", data: Data("photo".utf8))], configuration) }
  func close() { model.uploads.detach() }
}

/// Who is signed in: the author the app's server signs tokens for.
private final class Person: @unchecked Sendable {
  private let lock = NSLock()
  private var name: String? = "ann"
  var author: String? {
    get { lock.withLock { name } }
    set { lock.withLock { name = newValue } }
  }

  func token() -> String {
    var claims: [String: JSONValue] = ["v": 1, "p": "proj_1", "k": "key", "e": .number((Date().timeIntervalSince1970 + 600) * 1000),
      "u": ["u": "upl_1", "n": .string(UUID().uuidString)]]
    if let author { claims["a"] = ["u": .string(author)] }
    let body = JSONValue.object(claims).jsonData.base64EncodedString().replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    return "clct_\(body).signature"
  }
}

private struct NoAPI: CalmLensTransport {
  func send(_ request: HTTPRequest) async throws -> HTTPResponse { HTTPResponse(status: 404) }
}

/// The system's side of the background session.
private final class FakeSystem: BackgroundTransfers, @unchecked Sendable {
  struct Transfer: Sendable { let label: String }

  let events: AsyncStream<TransferEvent>
  private let continuation: AsyncStream<TransferEvent>.Continuation
  private let lock = NSLock()
  private var started: [Transfer] = []
  private var held: Set<String> = []
  private var stopped: [String] = []
  var cancelled: [String] { lock.withLock { stopped } }

  init() { (events, continuation) = AsyncStream.makeStream() }

  func start(_ request: URLRequest, body: URL, label: String, notBefore: Date?) {
    lock.withLock {
      started.append(Transfer(label: label))
      _ = held.insert(label)
    }
  }

  func cancel(_ label: String) async { lock.withLock { stopped.append(label) } }
  func active() async -> Set<String> { lock.withLock { held } }

  /// Waits on the main actor, which every suite shares: the editor gets a turn between checks, however busy it is.
  @MainActor func next() async throws -> Transfer {
    for _ in 0..<500 {
      if let transfer = lock.withLock({ started.isEmpty ? nil : started.removeFirst() }) { return transfer }
      try await Task.sleep(nanoseconds: 10_000_000)
    }
    throw TimedOut()
  }

  func answer(_ transfer: Transfer, _ assetId: String) {
    finish(transfer, 200, ["id": .string(assetId), "name": "photo.jpg", "upload": ["status": "completed"], "classification": ["status": "completed"]])
  }

  func refuse(_ transfer: Transfer, _ status: Int, _ code: String) {
    finish(transfer, status, ["code": .string(code), "message": "No"])
  }

  private func finish(_ transfer: Transfer, _ status: Int, _ body: [String: JSONValue]) {
    lock.withLock { _ = held.remove(transfer.label) }
    continuation.yield(.finished(label: transfer.label, TransferResult(response: HTTPResponse(status: status, body: JSONValue.object(body).jsonData))))
  }
}
#endif
