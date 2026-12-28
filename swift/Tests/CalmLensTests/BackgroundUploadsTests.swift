#if canImport(Darwin)
  import Foundation
  import Network
  import Testing

  @testable import CalmLens

  @Suite struct BackgroundUploadsTests {
    @Test func sendsTheFileAsAFormAndKeepsItsAsset() async throws {
      let app = try App(tokens: ["clct_one"])
      let file = try app.file(Data("the photo".utf8))
      let uploads = try app.launch()
      let upload = try await uploads.enqueue(try .file(file, contentType: "image/jpeg").withIdempotencyKey("key-1"))
      #expect(upload.id == "key-1")
      #expect(upload.status == .uploading)
      try FileManager.default.removeItem(at: file)

      let sent = try await app.system.next()
      #expect(sent.request.url?.absoluteString
        == "https://api.calmlens.test/v1/uploaders/upl_1/assets?wait=false&contentType=image%2Fjpeg&sizeInBytes=9")
      #expect(sent.request.value(forHTTPHeaderField: "Idempotency-Key") == "key-1")
      #expect(sent.request.value(forHTTPHeaderField: "Authorization") == "Bearer clct_one")
      #expect(sent.request.value(forHTTPHeaderField: "X-CalmLens-Upload") == "content")
      let form = try #require(sent.form)
      #expect(form.options == ["name": "photo.jpg"])
      #expect(form.file == Data("the photo".utf8))

      app.system.answer(sent, 200, asset("ast_1"))
      let done = try await uploads.finished("key-1")
      #expect(done.status == .uploaded)
      #expect(done.asset?.id == "ast_1")
      #expect(done.bytesSent == 9)
      #expect(try app.contentFiles() == [])
      // The client can check the upload with the token that started it.
      _ = try await app.client.retrieve("ast_1")
      #expect(app.api.requests.last?.header("Authorization") == "Bearer clct_one")

      await uploads.remove("key-1")
      #expect(await uploads.uploads() == [])
      #expect(try FileManager.default.contentsOfDirectory(atPath: app.root.path) == [])
    }

    @Test func aResultThatArrivesWhileTheAppIsGoneIsThereAtTheNextLaunch() async throws {
      let app = try App(tokens: ["clct_one"])
      let first = try app.launch()
      try await first.enqueue(.data(Data("a".utf8), name: "a.jpg", contentType: "image/jpeg").withIdempotencyKey("key-1"))
      let sent = try await app.system.next()

      app.relaunch(holding: [sent.label])
      let second = try app.launch()
      app.system.answer(sent, 200, asset("ast_1"))
      #expect(try await second.finished("key-1").asset?.id == "ast_1")

      app.relaunch(holding: [])
      let third = try app.launch()
      #expect(await third.uploads().map(\.asset?.id) == ["ast_1"])
      try await third.settled()
      #expect(app.system.started.isEmpty)
    }

    @Test func anUploadTheSystemDroppedIsSentAgainWithTheSameKeyAndToken() async throws {
      let app = try App(tokens: ["clct_one", "clct_two"])
      let first = try app.launch()
      try await first.enqueue(.data(Data("a".utf8), name: "a.jpg", contentType: "image/jpeg").withIdempotencyKey("key-1"))
      _ = try await app.system.next()

      app.relaunch(holding: [])
      _ = try app.launch()
      let again = try await app.system.next()
      #expect(again.request.value(forHTTPHeaderField: "Idempotency-Key") == "key-1")
      #expect(again.request.value(forHTTPHeaderField: "Authorization") == "Bearer clct_one")
      #expect(again.form?.file == Data("a".utf8))
    }

    @Test func aTransferTheSystemStillHoldsIsNotSentTwice() async throws {
      let app = try App(tokens: ["clct_one"])
      let first = try app.launch()
      try await first.enqueue(.data(Data("a".utf8), name: "a.jpg", contentType: "image/jpeg").withIdempotencyKey("key-1"))
      let sent = try await app.system.next()
      app.relaunch(holding: [sent.label])
      let second = try app.launch()
      try await second.settled()
      #expect(app.system.started.isEmpty)
    }

    @Test func enqueuingAKeyInProgressDoesNotStartASecondUpload() async throws {
      let app = try App(tokens: ["clct_one", "clct_two"])
      let uploads = try app.launch()
      let upload = AppUpload.data(Data("a".utf8), name: "a.jpg", contentType: "image/jpeg").withIdempotencyKey("key-1")
      async let one = uploads.enqueue(upload)
      async let two = uploads.enqueue(upload)
      #expect(try await [one.id, two.id] == ["key-1", "key-1"])
      let sent = try await app.system.next()
      app.system.answer(sent, 200, asset("ast_1"))
      _ = try await uploads.finished("key-1")
      #expect(try await uploads.enqueue(upload).asset?.id == "ast_1")
      #expect(app.system.started.isEmpty)
    }

    @Test func aRetryAfterALostConnectionWaitsAndKeepsItsKeyAndToken() async throws {
      let app = try App(tokens: ["clct_one", "clct_two"], retryBaseDelay: 60)
      let uploads = try app.launch()
      try await uploads.enqueue(.data(Data("a".utf8), name: "a.jpg", contentType: "image/jpeg").withIdempotencyKey("key-1"))
      let sent = try await app.system.next()
      app.system.finish(sent, TransferResult(failure: .networkConnectionLost, unanswered: true))
      let again = try await app.system.next()
      #expect(again.request.value(forHTTPHeaderField: "Idempotency-Key") == "key-1")
      #expect(again.request.value(forHTTPHeaderField: "Authorization") == "Bearer clct_one")
      #expect(try #require(again.notBefore).timeIntervalSinceNow > 30)
    }

    @Test func aTokenThatExpiredBeforeTheUploadStartedIsReplaced() async throws {
      let app = try App(tokens: ["clct_one", "clct_two"])
      let uploads = try app.launch()
      try await uploads.enqueue(.data(Data("a".utf8), name: "a.jpg", contentType: "image/jpeg").withIdempotencyKey("key-1"))
      let sent = try await app.system.next()
      app.system.answer(sent, 401, ["code": "client-token/expired", "message": "Expired"])
      let again = try await app.system.next()
      #expect(again.request.value(forHTTPHeaderField: "Authorization") == "Bearer clct_two")
      #expect(again.request.value(forHTTPHeaderField: "Idempotency-Key") == "key-1")
      app.system.answer(again, 200, asset("ast_1"))
      #expect(try await uploads.finished("key-1").status == .uploaded)
    }

    @Test func aFileThatMayHaveArrivedIsNotSentUnderANewToken() async throws {
      let app = try App(tokens: ["clct_one", "clct_two", "clct_three"])
      let uploads = try app.launch()
      let upload = AppUpload.data(Data("a".utf8), name: "a.jpg", contentType: "image/jpeg").withIdempotencyKey("key-1")
      try await uploads.enqueue(upload)
      let sent = try await app.system.next()
      app.system.finish(sent, TransferResult(failure: .networkConnectionLost, unanswered: true))
      app.system.answer(try await app.system.next(), 401, ["code": "client-token/expired", "message": "Expired"])
      let failed = try await uploads.finished("key-1")
      #expect(failed.error?.code == CalmLensError.uploadOutcomeUnknown)
      #expect(app.system.started.isEmpty)

      // Asking for the same key again still asks with the token that may have stored the file.
      try await uploads.enqueue(upload)
      let again = try await app.system.next()
      #expect(again.request.value(forHTTPHeaderField: "Authorization") == "Bearer clct_one")
    }

    @Test func aFileThatMayHaveArrivedIsSentUnderANewTokenWithTheSameExternalId() async throws {
      let old = clientToken(externalId: "photo-7", nonce: "a")
      let new = clientToken(externalId: "photo-7", nonce: "b")
      let app = try App(tokens: [old, new])
      let uploads = try app.launch()
      try await uploads.enqueue(.data(Data("a".utf8), name: "a.jpg", contentType: "image/jpeg").withIdempotencyKey("key-1"))
      app.system.finish(try await app.system.next(), TransferResult(failure: .networkConnectionLost, unanswered: true))
      app.system.answer(try await app.system.next(), 401, ["code": "client-token/expired", "message": "Expired"])
      #expect(try await app.system.next().request.value(forHTTPHeaderField: "Authorization") == "Bearer \(new)")
    }

    @Test func anExpiredUploadWaitsForItsOwnAuthorToSignInAgain() async throws {
      let app = try App(tokens: [clientToken(author: "ann", nonce: "a"), clientToken(author: "bob", nonce: "b")])
      let uploads = try app.launch()
      try await uploads.enqueue(.data(Data("a".utf8), name: "a.jpg", contentType: "image/jpeg").withIdempotencyKey("key-1"))
      app.system.answer(try await app.system.next(), 401, ["code": "client-token/expired", "message": "Expired"])
      try await uploads.settled()
      #expect(app.system.started.isEmpty)
      #expect(await uploads.uploads().map(\.status) == [.waiting])

      let token = clientToken(author: "ann", nonce: "c")
      await uploads.use(try CalmLensAppClient(uploaderId: "upl_1", getToken: { token }, baseURL: "https://api.calmlens.test/v1", transport: app.api))
      #expect(try await app.system.next().request.value(forHTTPHeaderField: "Authorization") == "Bearer \(token)")
    }

    @Test func aRefusalEndsTheUploadWithItsCode() async throws {
      let app = try App(tokens: ["clct_one"])
      let uploads = try app.launch()
      try await uploads.enqueue(.data(Data("a".utf8), name: "a.jpg", contentType: "image/jpeg").withIdempotencyKey("key-1"))
      app.system.answer(try await app.system.next(), 415, ["code": "upload/unsupported-type", "message": "No"])
      let failed = try await uploads.finished("key-1")
      #expect(failed.status == .failed)
      #expect(failed.error?.code == "upload/unsupported-type")
      #expect(try app.contentFiles() == [])
      #expect(app.system.started.isEmpty)
    }

    @Test func aLargeFileGoesInPartsAcrossLaunches() async throws {
      let app = try App(tokens: ["clct_one", "clct_two"], partSize: 4)
      let first = try app.launch()
      let file = try app.file(Data("aaaabbbbcc".utf8), name: "clip.mp4")
      try await first.enqueue(try .file(file, contentType: "video/mp4").withIdempotencyKey("key-1"))
      try FileManager.default.removeItem(at: file)
      let part1 = try await app.system.next()
      #expect(part1.request.url?.query
        == "wait=false&contentType=video%2Fmp4&sizeInBytes=4&partNumber=1&isFinal=false&totalSizeInBytes=10")
      #expect(part1.request.value(forHTTPHeaderField: "X-CalmLens-Upload") == "part")
      #expect(part1.form?.file == Data("aaaa".utf8))

      app.relaunch(holding: [part1.label])
      let second = try app.launch()
      app.system.answer(part1, 200, asset("ast_1", upload: "uploading", parts: 1))
      let part2 = try await app.system.next()
      #expect(part2.request.url?.absoluteString
        == "https://api.calmlens.test/v1/uploaders/upl_1/assets/ast_1/parts?partNumber=2&isFinal=false&sizeInBytes=4")
      #expect(part2.request.value(forHTTPHeaderField: "Idempotency-Key") == "key-1:part-2")
      #expect(part2.request.value(forHTTPHeaderField: "Authorization") == "Bearer clct_one")
      #expect(part2.body == Data("bbbb".utf8))
      app.system.answer(part2, 200, asset("ast_1", upload: "uploading", parts: 2))
      let part3 = try await app.system.next()
      #expect(part3.request.url?.query == "partNumber=3&isFinal=true&sizeInBytes=2")
      #expect(part3.body == Data("cc".utf8))
      app.system.answer(part3, 200, asset("ast_1"))
      #expect(try await second.finished("key-1").asset?.id == "ast_1")
      #expect(try app.contentFiles() == [])
    }

    @Test func writingTheNextPartKeepsTheOneBeingSent() throws {
      let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      defer { try? FileManager.default.removeItem(at: root) }
      let store = try BackgroundUploadStore(root: root)
      var record = BackgroundUploadRecord(id: "key-1", name: "clip.mp4", contentType: "video/mp4", size: 6, isText: false, maxPartSize: 4)
      try store.prepare(record, .data(Data("aaaabb".utf8), name: "clip.mp4", contentType: "video/mp4"))
      let first = store.body(record)
      let sent = try Data(contentsOf: first)
      record.part = 2
      try store.writeBody(record)
      #expect(try Data(contentsOf: store.body(record)) == Data("bb".utf8))
      #expect(try Data(contentsOf: first) == sent)
      store.deleteOtherBodies(record)
      #expect(!FileManager.default.fileExists(atPath: first.path))
    }

    @Test func partsTheAPIAlreadyHasAreSkipped() async throws {
      let app = try App(tokens: ["clct_one"], partSize: 4)
      let uploads = try app.launch()
      try await uploads.enqueue(.data(Data("aaaabbbbccccdd".utf8), name: "clip.mp4", contentType: "video/mp4").withIdempotencyKey("key-1"))
      app.system.answer(try await app.system.next(), 200, asset("ast_1", upload: "uploading", parts: 1))
      app.system.answer(try await app.system.next(), 409,
        ["code": "upload-part/invalid-number", "message": "Expected part 4", "details": ["expectedPartNumber": 4]])
      let last = try await app.system.next()
      #expect(last.request.url?.query == "partNumber=4&isFinal=true&sizeInBytes=2")
      #expect(last.body == Data("dd".utf8))

      // The final part's answer was lost: the upload is complete, and its asset is read back.
      app.system.answer(last, 409, ["code": "upload/not-open", "message": "Not open"])
      let done = try await uploads.finished("key-1")
      #expect(done.asset?.id == "ast_1")
      #expect(app.api.requests.last?.url.path == "/v1/uploaders/upl_1/assets/ast_1")
    }

    @Test func reportsProgressAndTheOutcome() async throws {
      let app = try App(tokens: ["clct_one"])
      let uploads = try app.launch()
      let updates = await uploads.updates()
      try await uploads.enqueue(.data(Data(count: 100), name: "a.jpg", contentType: "image/jpeg").withIdempotencyKey("key-1"))
      let sent = try await app.system.next()
      app.system.send(.progress(label: sent.label, sent: 200, expected: 400))
      app.system.answer(sent, 200, asset("ast_1"))
      var seen: [String] = []
      for await upload in updates {
        seen.append("\(upload.status) \(upload.bytesSent)/\(upload.totalBytes)")
        if upload.isFinished { break }
      }
      #expect(seen == ["uploading 0/100", "uploading 50/100", "uploaded 100/100"])
    }

    @Test func cancellingStopsTheTransferAndDeletesTheCopy() async throws {
      let app = try App(tokens: ["clct_one"])
      let uploads = try app.launch()
      try await uploads.enqueue(.data(Data("a".utf8), name: "a.jpg", contentType: "image/jpeg").withIdempotencyKey("key-1"))
      let sent = try await app.system.next()
      await uploads.cancel("key-1")
      #expect(app.system.cancelled == [sent.label])
      #expect(await uploads.uploads().map(\.status) == [.cancelled])
      #expect(try app.contentFiles() == [])
      app.system.finish(sent, TransferResult(failure: .cancelled))
      try await uploads.settled()
      #expect(app.system.started.isEmpty)
    }

    @Test func aTokenThatCannotBeFetchedLeavesNothingBehind() async throws {
      let app = try App(tokens: [])
      let uploads = try app.launch()
      await #expect { try await uploads.enqueue(.data(Data("a".utf8), name: "a.jpg", contentType: "image/jpeg")) } throws: {
        ($0 as? CalmLensError)?.code == CalmLensError.invalidConfig
      }
      #expect(await uploads.uploads() == [])
      #expect(try FileManager.default.contentsOfDirectory(atPath: app.root.path) == [])
    }

    @Test func theLaunchHandlerIsCalledOnceTheNextPartIsOnItsWay() async throws {
      let app = try App(tokens: ["clct_one"], partSize: 4)
      let first = try app.launch()
      try await first.enqueue(.data(Data("aaaabb".utf8), name: "clip.mp4", contentType: "video/mp4").withIdempotencyKey("key-1"))
      let part1 = try await app.system.next()

      app.relaunch(holding: [part1.label])
      let uploads = try app.launch()
      #expect(await !uploads.handleEvents(forSession: "another", completionHandler: { Issue.record("Called for another session") }))
      let system = app.system
      let startedParts = await withCheckedContinuation { continuation in
        Task { @MainActor in
          uploads.handleEvents(forSession: uploads.sessionIdentifier) { continuation.resume(returning: system.started.map(\.label)) }
          system.answer(part1, 200, asset("ast_1", upload: "uploading", parts: 1))
          system.send(.delivered)
        }
      }
      #expect(startedParts.count == 1)
    }

    @Test func aHumanCheckIsPassedBeforeTheUploadStarts() async throws {
      let app = try App(tokens: ["clct_one"], uploaderId: "upl_checked", humanCheck: HumanCheckClosure { required in
        #expect(required.mode == "invisible")
        return "turnstile"
      })
      let uploads = try app.launch()
      try await uploads.enqueue(.data(Data("a".utf8), name: "a.jpg", contentType: "image/jpeg"))
      #expect(try await app.system.next().request.value(forHTTPHeaderField: "x-calmlens-human-pass") == "clhp_1")
    }

    @Test func aTokenSignedToSkipTheHumanCheckUploadsWithoutIt() async throws {
      let claims = Data(#"{"v":1,"p":"proj_1","k":"clsk_test","e":4102444800000,"u":{"u":"upl_checked"},"h":true}"#.utf8).base64EncodedString()
        .replacingOccurrences(of: "=", with: "")
      let app = try App(tokens: ["clct_\(claims).signature"], uploaderId: "upl_checked", humanCheck: HumanCheckClosure { _ in
        Issue.record("The check ran")
        return "turnstile"
      })
      let uploads = try app.launch()
      try await uploads.enqueue(.data(Data("a".utf8), name: "a.jpg", contentType: "image/jpeg"))
      #expect(try await app.system.next().request.value(forHTTPHeaderField: "x-calmlens-human-pass") == nil)
    }

    #if os(macOS)
    /// The real background session, which runs in a system process, against a server on this machine.
    @Test func theSystemSendsTheFileInTheBackground() async throws {
      let server = try await LocalServer.start(answering: JSONValue.object(asset("ast_real")).jsonData)
      defer { server.stop() }
      let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      defer { try? FileManager.default.removeItem(at: root) }
      let client = try CalmLensAppClient(uploaderId: "upl_1", token: "clct_one", baseURL: "http://127.0.0.1:\(server.port)/v1")
      let identifier = "com.calmlens.tests.\(UUID().uuidString)"
      let uploads = CalmLensBackgroundUploads(client: client, sessionIdentifier: identifier, store: try BackgroundUploadStore(root: root),
        transfers: BackgroundSession(identifier: identifier, discretionary: false), settings: .init())
      let payload = Data((0..<300_000).map { UInt8(truncatingIfNeeded: $0 &* 31) })
      try await uploads.enqueue(.data(payload, name: "a.jpg", contentType: "image/jpeg").withIdempotencyKey("key-real"))
      let done = try await uploads.finished("key-real", within: 60)
      #expect(done.asset?.id == "ast_real")
      let request = try #require(server.requests.first)
      #expect(request.range(of: payload) != nil)
      #expect(request.range(of: Data("Idempotency-Key: key-real".utf8)) != nil)
      #expect(request.range(of: Data("Authorization: Bearer clct_one".utf8)) != nil)
    }

    /// The system repeats a transfer whose connection drops by itself, so its answer alone doesn't say
    /// whether an earlier try reached the API.
    @Test(arguments: [true, false]) func theSystemReportsATryThatWasSentAndNeverAnswered(readsBody: Bool) async throws {
      let server = try await LocalServer.start(answering: Data("{}".utf8), dropsFirst: readsBody ? .afterBody : .afterHeaders)
      defer { server.stop() }
      let body = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
      // Unread, it must be too large for the connection's buffers to take whole.
      try Data(count: readsBody ? 6_000_000 : 24_000_000).write(to: body)
      defer { try? FileManager.default.removeItem(at: body) }
      let session = BackgroundSession(identifier: "com.calmlens.tests.\(UUID().uuidString)", discretionary: false)
      var request = URLRequest(url: try #require(URL(string: "http://127.0.0.1:\(server.port)/")))
      request.httpMethod = "POST"
      session.start(request, body: body, label: "one", notBefore: nil)
      var result: TransferResult?
      for await event in session.events {
        if case .finished(_, let ended) = event {
          result = ended
          break
        }
      }
      #expect(try #require(result).unanswered == readsBody)
    }
    #endif

    @Test func aForegroundUploadThatStallsEndsWithATimeout() async throws {
      let server = try await LocalServer.start(answering: nil)
      defer { server.stop() }
      let client = try CalmLensAppClient(
        uploaderId: "upl_1", baseURL: "http://127.0.0.1:\(server.port)/v1", uploadTimeout: 1, maxRetries: 0)
      await #expect { try await client.create(.data(Data(count: 6_000_000), name: "a.jpg", contentType: "image/jpeg")) } throws: {
        ($0 as? CalmLensError)?.code == CalmLensError.timeout
      }
    }
  }

  private func asset(_ id: String, upload: String = "completed", parts: Int? = nil) -> [String: JSONValue] {
    var state: [String: JSONValue] = ["status": .string(upload)]
    if let parts { state["partsReceived"] = .number(Double(parts)) }
    return ["id": .string(id), "name": "a", "createdAt": 1, "upload": .object(state), "classification": ["status": "pending"]]
  }

  private func clientToken(externalId: String? = nil, author: String? = nil, nonce: String) -> String {
    var upload: [String: JSONValue] = ["u": "upl_1", "n": .string(nonce)]
    if let externalId { upload["x"] = .string(externalId) }
    var claims: [String: JSONValue] = ["v": 1, "p": "proj_1", "k": "key", "e": .number((Date().timeIntervalSince1970 + 600) * 1000),
      "u": .object(upload)]
    if let author { claims["a"] = ["u": .string(author)] }
    let body = JSONValue.object(claims).jsonData.base64EncodedString().replacingOccurrences(of: "+", with: "-")
      .replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
    return "clct_\(body).signature"
  }

  /// An app that can be launched again over the same files.
  private final class App: @unchecked Sendable {
    let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    private let files = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
    let api = CannedAPI()
    let client: CalmLensAppClient
    private(set) var system = FakeSystem()
    private let settings: CalmLensBackgroundUploads.Settings

    init(tokens: [String], partSize: Int? = nil, retryBaseDelay: TimeInterval = 0, uploaderId: String = "upl_1",
      humanCheck: (any HumanCheck)? = nil) throws
    {
      let tokens = TokenList(tokens)
      client = try CalmLensAppClient(
        uploaderId: uploaderId, getToken: { try tokens.next() }, baseURL: "https://api.calmlens.test/v1", humanCheck: humanCheck, transport: api)
      var settings = CalmLensBackgroundUploads.Settings()
      if let partSize { settings.partSize = partSize }
      settings.retryBaseDelay = retryBaseDelay
      settings.reconcileDelay = 0.1
      self.settings = settings
    }

    deinit {
      try? FileManager.default.removeItem(at: root)
      try? FileManager.default.removeItem(at: files)
    }

    func launch() throws -> CalmLensBackgroundUploads {
      CalmLensBackgroundUploads(client: client, sessionIdentifier: "session", store: try BackgroundUploadStore(root: root), transfers: system,
        settings: settings)
    }

    /// Ends the app's process; the system keeps the transfers `labels` name.
    func relaunch(holding labels: Set<String>) { system = FakeSystem(holding: labels) }

    func file(_ data: Data, name: String = "photo.jpg") throws -> URL {
      try FileManager.default.createDirectory(at: files, withIntermediateDirectories: true)
      let url = files.appendingPathComponent(name)
      try data.write(to: url)
      return url
    }

    /// The copies of files the uploads still keep.
    func contentFiles() throws -> [String] {
      try FileManager.default.subpathsOfDirectory(atPath: root.path).filter { $0.contains("/body-") || $0.hasSuffix("/source") }
    }
  }

  private final class TokenList: @unchecked Sendable {
    struct NoToken: Error {}
    private let lock = NSLock()
    private var tokens: [String]
    init(_ tokens: [String]) { self.tokens = tokens }
    func next() throws -> String {
      try lock.withLock {
        if tokens.isEmpty { throw NoToken() }
        return tokens.removeFirst()
      }
    }
  }

  private struct Transfer: Sendable {
    let request: URLRequest
    let body: Data
    let label: String
    let notBefore: Date?

    var form: (options: JSONValue?, file: Data)? {
      let type = request.value(forHTTPHeaderField: "Content-Type") ?? ""
      guard let range = type.range(of: "boundary=") else { return nil }
      let boundary = type[range.upperBound...]
      let gap = Data("\r\n\r\n".utf8)
      guard let first = body.range(of: gap), let middle = body.range(of: Data("\r\n--\(boundary)\r\n".utf8)),
        let second = body.range(of: gap, in: middle.upperBound..<body.endIndex),
        let end = body.range(of: Data("\r\n--\(boundary)--\r\n".utf8))
      else { return nil }
      return (JSONValue.parse(Data(body[first.upperBound..<middle.lowerBound])), Data(body[second.upperBound..<end.lowerBound]))
    }
  }

  /// The system's side of a background session. A transfer's file is read when it starts, as the system does.
  private final class FakeSystem: BackgroundTransfers, @unchecked Sendable {
    let events: AsyncStream<TransferEvent>
    private let continuation: AsyncStream<TransferEvent>.Continuation
    private let lock = NSLock()
    private var transfers: [Transfer] = []
    private var held: Set<String>
    private var stopped: [String] = []

    init(holding labels: Set<String> = []) {
      held = labels
      (events, continuation) = AsyncStream.makeStream()
    }

    /// The transfers started that `next()` hasn't taken.
    var started: [Transfer] { lock.withLock { transfers } }
    var cancelled: [String] { lock.withLock { stopped } }

    func start(_ request: URLRequest, body: URL, label: String, notBefore: Date?) {
      let transfer = Transfer(request: request, body: (try? Data(contentsOf: body)) ?? Data(), label: label, notBefore: notBefore)
      lock.withLock {
        transfers.append(transfer)
        _ = held.insert(label)
      }
    }

    func cancel(_ label: String) async { lock.withLock { stopped.append(label) } }
    func active() async -> Set<String> { lock.withLock { held } }

    func next() async throws -> Transfer {
      for _ in 0..<500 {
        if let transfer = lock.withLock({ transfers.isEmpty ? nil : transfers.removeFirst() }) { return transfer }
        try await Task.sleep(nanoseconds: 10_000_000)
      }
      throw TimedOut()
    }

    func send(_ event: TransferEvent) { continuation.yield(event) }

    func finish(_ transfer: Transfer, _ result: TransferResult) {
      lock.withLock { _ = held.remove(transfer.label) }
      send(.finished(label: transfer.label, result))
    }

    func answer(_ transfer: Transfer, _ status: Int, _ body: [String: JSONValue]) {
      finish(transfer, TransferResult(response: HTTPResponse(status: status, body: JSONValue.object(body).jsonData)))
    }
  }

  private struct TimedOut: Error {}

  /// The API for the requests the app makes itself.
  private final class CannedAPI: CalmLensTransport, @unchecked Sendable {
    private let lock = NSLock()
    private var received: [HTTPRequest] = []
    var requests: [HTTPRequest] { lock.withLock { received } }

    func send(_ request: HTTPRequest) async throws -> HTTPResponse {
      lock.withLock { received.append(request) }
      let body: [String: JSONValue]
      switch request.url.path {
      case "/v1/uploaders/upl_checked/theme": body = ["projectId": "proj_1", "humanCheck": "invisible"]
      case "/v1/projects/proj_1/human-check": body = ["pass": "clhp_1", "expiresAt": .number((Date().timeIntervalSince1970 + 600) * 1000)]
      default: body = asset(request.url.lastPathComponent)
      }
      return HTTPResponse(status: 200, body: JSONValue.object(body).jsonData)
    }
  }

  extension CalmLensBackgroundUploads {
    fileprivate func finished(_ id: String, within seconds: Int = 5) async throws -> BackgroundUpload {
      for _ in 0..<(seconds * 100) {
        if let upload = uploads().first(where: { $0.id == id }), upload.isFinished { return upload }
        try await Task.sleep(nanoseconds: 10_000_000)
      }
      throw TimedOut()
    }

    /// Long enough for the uploads of earlier launches to be checked, and events handled.
    fileprivate func settled() async throws { try await Task.sleep(nanoseconds: 500_000_000) }
  }

  /// Reads each request whole and answers it, or without an answer never reads any of it.
  private final class LocalServer: @unchecked Sendable {
    /// When to close the first connection without answering.
    enum Drop { case afterHeaders, afterBody }


    private let listener: NWListener
    private let answer: Data?
    private var drops: Drop?
    private let lock = NSLock()
    private var received: [Data] = []
    private var connections: [NWConnection] = []
    private(set) var port: UInt16 = 0
    var requests: [Data] { lock.withLock { received } }

    private init(answer: Data?, drops: Drop?) throws {
      listener = try NWListener(using: .tcp, on: .any)
      self.answer = answer
      self.drops = drops
    }

    static func start(answering answer: Data?, dropsFirst drops: Drop? = nil) async throws -> LocalServer {
      let server = try LocalServer(answer: answer, drops: drops)
      server.port = await withCheckedContinuation { continuation in
        server.listener.stateUpdateHandler = { [listener = server.listener] state in
          if case .ready = state { continuation.resume(returning: listener.port?.rawValue ?? 0) }
        }
        server.listener.newConnectionHandler = { [weak server] connection in server?.serve(connection) }
        server.listener.start(queue: .global())
      }
      return server
    }

    func stop() {
      listener.cancel()
      for connection in lock.withLock({ connections }) { connection.cancel() }
    }

    private func drop(_ when: Drop) -> Bool {
      lock.withLock {
        guard drops == when else { return false }
        drops = nil
        return true
      }
    }

    private func serve(_ connection: NWConnection) {
      lock.withLock { connections.append(connection) }
      connection.start(queue: .global())
      if answer != nil { read(connection, Data()) }
    }

    private func read(_ connection: NWConnection, _ buffer: Data) {
      connection.receive(minimumIncompleteLength: 1, maximumLength: 65536) { [self] data, _, isComplete, error in
        let buffer = buffer + (data ?? Data())
        if let end = buffer.range(of: Data("\r\n\r\n".utf8)) {
          let length = String(decoding: buffer[..<end.lowerBound], as: UTF8.self).split(separator: "\r\n")
            .first { $0.lowercased().hasPrefix("content-length:") }
            .flatMap { Int($0.split(separator: ":")[1].trimmingCharacters(in: .whitespaces)) } ?? 0
          if drop(.afterHeaders) { return connection.cancel() }
          if buffer.count >= end.upperBound + length {
            if drop(.afterBody) { return connection.cancel() }
            lock.withLock { received.append(buffer) }
            let body = answer ?? Data()
            let head = "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: \(body.count)\r\nConnection: close\r\n\r\n"
            connection.send(content: Data(head.utf8) + body, completion: .contentProcessed { _ in connection.cancel() })
            return
          }
        }
        if isComplete || error != nil { return connection.cancel() }
        read(connection, buffer)
      }
    }
  }
#endif
