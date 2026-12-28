#if canImport(Darwin)
  import Foundation

  /// A file ``CalmLensBackgroundUploads`` is uploading, or has finished with.
  public struct BackgroundUpload: Sendable, Equatable, Identifiable {
    public enum Status: String, Sendable, Codable {
      /// Waiting to be sent, or to be sent again.
      case waiting
      /// Handed to the system, which sends it when there is a connection.
      case uploading
      /// CalmLens has the file: `asset` is set.
      case uploaded
      /// It won't be sent again: `error` says why.
      case failed
      case cancelled
    }

    /// The upload's idempotency key.
    public let id: String
    public let name: String
    public let contentType: String
    public let status: Status
    /// How much of the file has been sent.
    public let bytesSent: Int64
    public let totalBytes: Int64
    /// The asset as it was when the upload finished. ``CalmLensAppClient/retrieve(_:)`` checks its decision.
    public let asset: UploadedAsset?
    public let error: CalmLensError?

    /// Whether the upload ended, whatever came of it.
    public var isFinished: Bool { status == .uploaded || status == .failed || status == .cancelled }
  }

  /// Uploads files that carry on while the app is suspended, or after the system ends it, and whose
  /// results are here the next time it runs.
  ///
  /// Create one for each uploader as the app launches, in `application(_:didFinishLaunchingWithOptions:)`,
  /// and keep it: a background session belongs to one object at a time. When someone force quits the
  /// app, iOS cancels its transfers; those uploads start again when the app is next opened.
  public actor CalmLensBackgroundUploads {
    /// The identifier of the background `URLSession`, which iOS passes to
    /// `application(_:handleEventsForBackgroundURLSession:completionHandler:)`.
    public nonisolated let sessionIdentifier: String
    private var client: CalmLensAppClient
    private let transfers: any BackgroundTransfers
    private let store: BackgroundUploadStore
    private let settings: Settings
    private var records: [String: BackgroundUploadRecord] = [:]
    /// How much of each upload's current part has been sent.
    private var partBytesSent: [String: Int64] = [:]
    private var observers: [UUID: AsyncStream<BackgroundUpload>.Continuation] = [:]
    /// Transfers that ended and whose next step isn't decided yet.
    private var working = 0
    private var delivered = false
    private var launchHandlers: [@MainActor () -> Void] = []
    /// Uploads that need a token only another client, or another person's sign-in, can give.
    private var held: Set<String> = []

    /// Thrown by a client that can't fetch tokens: its uploads wait for one that can.
    package static let noTokens = CalmLensError(code: "sdk/no-token-provider", message: "Nothing can fetch a client token yet")

    struct Settings: Sendable {
      /// The largest request: an image's stays under the API's limit for one, and other files go in
      /// fewer, larger parts than in the foreground, since the app has to be woken between them.
      var imagePartSize = CalmLensAppClient.defaultPartSizeBytes
      var partSize = 32 * 1024 * 1024
      var maxFailures = 6
      var retryBaseDelay: TimeInterval = 5
      /// How long after launch the system may take to report the transfers that ended without the app.
      var reconcileDelay: TimeInterval = 5
      /// iOS allows about 30 seconds after waking the app.
      var wakeLimit: TimeInterval = 20
      /// How long a finished upload is kept when nothing removes it.
      var keepFinished: TimeInterval = 7 * 86_400
    }

    private static let identifiers = SessionIdentifiers()

    /// - Parameters:
    ///   - client: the uploader's client, whose `getToken` or `tokenURL` also fetches a new token when
    ///     one expires before its upload starts
    ///   - sessionIdentifier: names the background session, the same at every launch; one for the
    ///     uploader by default
    ///   - isDiscretionary: lets the system wait for Wi-Fi and power before sending
    public init(client: CalmLensAppClient, sessionIdentifier: String? = nil, isDiscretionary: Bool = false) throws {
      let identifier = sessionIdentifier ?? "com.calmlens.uploads.\(client.uploaderId)"
      let store = try BackgroundUploadStore(
        root: try CalmLensBackgroundUploads.folder().appendingPathComponent(CdnUrls.encodeComponent(identifier), isDirectory: true))
      guard CalmLensBackgroundUploads.identifiers.claim(identifier) else {
        throw CalmLensError.config("A CalmLensBackgroundUploads for the session \(identifier) exists already: keep one and share it")
      }
      self.init(client: client, sessionIdentifier: identifier, store: store,
        transfers: BackgroundSession(identifier: identifier, discretionary: isDiscretionary), settings: Settings())
    }

    init(client: CalmLensAppClient, sessionIdentifier: String, store: BackgroundUploadStore, transfers: any BackgroundTransfers,
      settings: Settings)
    {
      self.client = client
      self.sessionIdentifier = sessionIdentifier
      self.store = store
      self.transfers = transfers
      self.settings = settings
      for record in store.load(keepFinished: settings.keepFinished) { records[record.id] = record }
      let earlier = records.values.filter { !$0.isFinished }
      let kept = records.values.filter { $0.assetId != nil }
      Task {
        for record in kept { await client.keepToken(record.token, for: record.assetId!) }
        for await event in transfers.events { await self.receive(event) }
      }
      Task { await self.resume(earlier) }
    }

    private static func folder() throws -> URL {
      try FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
        .appendingPathComponent("CalmLens/BackgroundUploads", isDirectory: true)
    }

    /// The identifiers of the sessions this app has made, in this launch and earlier ones.
    package static func storedSessions() -> [String] {
      guard let names = try? FileManager.default.contentsOfDirectory(atPath: folder().path) else { return [] }
      return names.compactMap(\.removingPercentEncoding)
    }

    // MARK: For the views

    /// Uses `client`, of the same uploader and API, for tokens and checks from now on, and sends the uploads
    /// that were waiting for one.
    package func use(_ client: CalmLensAppClient) async {
      self.client = client
      for record in records.values { if let assetId = record.assetId { await client.keepToken(record.token, for: assetId) } }
      let waiting = held
      held = []
      for id in waiting { if let record = records[id], !record.isFinished, !record.inFlight { await send(record) } }
    }

    /// The uploads of the author the client's next token names: none when it names no one, as they may be
    /// someone else's. Fetches a token only when there are uploads to tell apart.
    package func uploadsOfCurrentAuthor() async throws -> [BackgroundUpload] {
      guard let latest = records.values.max(by: { $0.createdAt < $1.createdAt }) else { return [] }
      let token = try await client.newToken(for: AppUpload(name: latest.name, contentType: latest.contentType, size: latest.size))
      guard let author = ClientTokenCodec.author(from: token) else { return [] }
      return uploads().filter { records[$0.id]?.author == author }
    }

    /// Waits for an upload to finish and returns its asset, or throws why it has none.
    package func outcome(of id: String, onProgress: @Sendable (Int64, Int64) -> Void) async throws -> UploadedAsset {
      let cancelled = CalmLensError(code: CalmLensError.cancelled, message: "The upload was cancelled")
      guard records[id] != nil else { throw cancelled }
      for await upload in updates() where upload.id == id {
        onProgress(upload.bytesSent, upload.totalBytes)
        guard upload.isFinished else { continue }
        if let asset = upload.asset { return asset }
        throw upload.error ?? cancelled
      }
      throw cancelled
    }

    package func retrieve(_ assetId: String) async throws -> UploadedAsset { try await client.retrieve(assetId) }

    /// Cancels an upload if it is still going, and forgets it.
    package func forget(_ id: String) async {
      await cancel(id)
      remove(id)
    }

    /// Cancels and forgets every upload.
    package func clear() async { for id in Array(records.keys) { await forget(id) } }

    // MARK: Uploads

    /// Copies the file, starts its upload and returns: the upload no longer needs the original or the app
    /// to be running. Keep the original until the upload succeeds if you may want to try again.
    ///
    /// The upload's idempotency key (``AppUpload/withIdempotencyKey(_:)``) is its `id`. Enqueuing a key
    /// that is uploading, or uploaded, returns that upload; one that failed or was cancelled starts again.
    /// Throws when the file can't be read or a client token can't be fetched.
    @discardableResult
    public func enqueue(_ upload: AppUpload) async throws -> BackgroundUpload {
      let id = upload.idempotencyKey ?? Connection.newIdempotencyKey()
      guard id.range(of: "^[\\x21-\\x7e]([\\x20-\\x7e]{0,238}[\\x21-\\x7e])?$", options: .regularExpression) != nil else {
        throw CalmLensError.argument("An upload's idempotency key is 1 to 240 printable ASCII characters")
      }
      let earlier = records[id]
      if let earlier, earlier.status != .failed, earlier.status != .cancelled { return snapshot(earlier) }

      var record = BackgroundUploadRecord(
        id: id, name: upload.name, contentType: upload.contentType, size: upload.size, isText: upload.isText,
        maxPartSize: upload.contentType.lowercased().hasPrefix("image/") ? settings.imagePartSize : settings.partSize)
      if let earlier, earlier.outcomeUnknown {
        // The file may be stored under that token: only it can say.
        record.token = earlier.token
        record.author = earlier.author
        record.outcomeUnknown = true
      }
      records[id] = record
      do {
        try store.prepare(record, upload)
        // While the app is in front: neither can be counted on once it isn't.
        if record.token == nil { try await renewToken(&record) }
        if !ClientTokenCodec.skipsHumanCheck(record.token) { try await client.passHumanCheckAhead() }
      } catch {
        store.deleteFiles(record)
        if records[id]?.folder == record.folder { records[id] = earlier }
        if let error = error as? CalmLensError { throw error }
        throw CalmLensError.argument("The file couldn't be read: \(error.localizedDescription)")
      }
      guard let current = records[id], current.folder == record.folder, !current.isFinished else {
        store.deleteFiles(record)
        throw CalmLensError(code: CalmLensError.cancelled, message: "The upload was cancelled")
      }
      if let earlier { store.deleteFiles(earlier) }
      await send(record)
      return snapshot(records[id] ?? record)
    }

    /// The uploads in progress, and those that finished and haven't been removed, oldest first.
    public func uploads() -> [BackgroundUpload] {
      records.values.sorted { ($0.createdAt, $0.id) < ($1.createdAt, $1.id) }.map(snapshot)
    }

    /// Every upload as it is now, then each one again whenever it changes.
    public func updates() -> AsyncStream<BackgroundUpload> {
      let (stream, continuation) = AsyncStream<BackgroundUpload>.makeStream()
      let observer = UUID()
      for upload in uploads() { continuation.yield(upload) }
      observers[observer] = continuation
      continuation.onTermination = { [weak self] _ in Task { await self?.stopObserving(observer) } }
      return stream
    }

    /// Stops an upload and deletes its copy of the file. A file CalmLens already has isn't deleted there.
    public func cancel(_ id: String) async {
      guard var record = records[id], !record.isFinished else { return }
      let label = record.label
      finish(&record, .cancelled)
      await transfers.cancel(label)
    }

    /// Forgets a finished upload, once the app has kept what it needs. Finished uploads are otherwise
    /// kept for 7 days.
    public func remove(_ id: String) {
      guard let record = records[id], record.isFinished else { return }
      records[id] = nil
      partBytesSent[id] = nil
      held.remove(id)
      store.deleteFiles(record)
    }

    /// Call from `application(_:handleEventsForBackgroundURLSession:completionHandler:)`. Returns false,
    /// without keeping the handler, when the identifier is another session's. The handler is called once
    /// the uploads that finished are recorded and any next parts are on their way.
    @MainActor
    @discardableResult
    public func handleEvents(forSession identifier: String, completionHandler: @escaping () -> Void) -> Bool {
      guard identifier == sessionIdentifier else { return false }
      let handler = CompletionHandler(call: completionHandler)
      Task { await self.awaitDelivery { handler.call() } }
      return true
    }

    // MARK: Events

    private func receive(_ event: TransferEvent) {
      switch event {
      case .progress(let label, let sent, let expected):
        guard let record = record(label), record.label == label, !record.isFinished, expected > 0 else { return }
        let part = Int64(record.partLength)
        let bytes = min(part, Int64(Double(max(0, sent)) / Double(expected) * Double(part)))
        if partBytesSent[record.id] != bytes {
          partBytesSent[record.id] = bytes
          publish(record)
        }
      case .finished(let label, let result):
        guard let record = record(label), !record.isFinished else { return }
        let isCurrent = record.label == label && record.inFlight
        // A transfer that was given up on, and sent again, may still say that it worked.
        let arrived = result.response.map { (200..<300).contains($0.status) } == true && record.isSamePart(label)
        guard isCurrent || arrived else { return }
        working += 1
        Task {
          if !isCurrent { await transfers.cancel(record.label) }
          await self.settle(record, result)
          self.working -= 1
          self.finishLaunch()
        }
      case .delivered:
        delivered = true
        finishLaunch()
      }
    }

    private func awaitDelivery(_ handler: @escaping @MainActor () -> Void) {
      launchHandlers.append(handler)
      finishLaunch()
      Task {
        try? await Task.sleep(nanoseconds: UInt64(settings.wakeLimit * 1_000_000_000))
        self.finishLaunch(force: true)
      }
    }

    /// Tells iOS the app is done with the events it was woken for.
    private func finishLaunch(force: Bool = false) {
      guard !launchHandlers.isEmpty, force || (delivered && working == 0) else { return }
      delivered = false
      let handlers = launchHandlers
      launchHandlers = []
      Task { @MainActor in for handler in handlers { handler() } }
    }

    /// Decides what follows a transfer that ended.
    private func settle(_ ended: BackgroundUploadRecord, _ result: TransferResult) async {
      guard var record = records[ended.id], record.label == ended.label, !record.isFinished else { return }
      if result.unanswered { record.outcomeUnknown = true }
      guard let response = result.response else {
        let failure = result.failure ?? .unknown
        let error = failure == .timedOut
          ? CalmLensError(code: CalmLensError.timeout, message: "The upload timed out")
          : CalmLensError(code: CalmLensError.transportError, message: "The upload could not be sent: \(URLError(failure).localizedDescription)")
        // Cancelled by the system, as when someone force quits the app: nothing to wait for.
        return await sendAgain(&record, after: error, delay: failure == .cancelled ? 0 : nil)
      }
      if (200..<300).contains(response.status) {
        do {
          let body = try Connection.parseObject(response)
          return await advance(&record, try UploadedAsset(body), body)
        } catch {
          return finish(&record, .failed, error: error as? CalmLensError)
        }
      }
      let refusal = Connection.refusal(response, retryAfter: response.header("Retry-After").flatMap(TimeInterval.init))
      record.inFlight = false
      switch refusal.code {
      case "client-token/expired" where record.renewals < 3:
        record.renewals += 1
        record.tokenRefused = true
        save(record)
        await sendWithNewToken(record)
      case CalmLensError.humanCheckRequired where record.humanChecks < 3:
        record.humanChecks += 1
        save(record)
        do {
          try await client.passHumanCheck(refusal)
        } catch {
          guard var current = unchanged(record) else { return }
          return finish(&current, .failed, error: error as? CalmLensError ?? refusal)
        }
        if let current = unchanged(record) { await send(current) }
      case "upload-part/invalid-number":
        // The API already has the parts before the one it expects: their responses were lost.
        guard let expected = refusal.details["expectedPartNumber"]?.int, expected > record.part, expected <= record.partCount else {
          return finish(&record, .failed, error: refusal)
        }
        await sendPart(expected, of: &record)
      case "upload/not-open" where record.part > 1 && record.part == record.partCount:
        // The final part already arrived and completed the upload.
        save(record)
        do {
          let headers = record.token.map { ["Authorization": "Bearer \($0)"] } ?? [:]
          let body = try await client.connection.json(
            "GET", client.uploadsPath + "/" + CdnUrls.id(record.assetId ?? ""), headers: headers, retryable: true)
          _ = try UploadedAsset(body)
          guard var current = unchanged(record) else { return }
          finish(&current, .uploaded, body: body)
        } catch {
          guard var current = unchanged(record) else { return }
          await sendAgain(&current, after: error as? CalmLensError ?? refusal)
        }
      default:
        // The API may still be working on it, or a proxy may have answered for it.
        if refusal.code == "idempotency/request-in-progress" || response.status >= 500 { record.outcomeUnknown = true }
        if refusal.isRetryable {
          await sendAgain(&record, after: refusal, delay: refusal.retryAfter)
        } else {
          finish(&record, .failed, error: refusal)
        }
      }
    }

    private func advance(_ record: inout BackgroundUploadRecord, _ asset: UploadedAsset, _ body: [String: JSONValue]) async {
      record.assetId = asset.id
      if record.part == record.partCount || asset.uploadStatus == "completed" {
        finish(&record, .uploaded, body: body)
        await client.keepToken(record.token, for: asset.id)
        return
      }
      var next = record.part + 1
      // The API answers part 1 of an upload it has seen with the parts it has.
      if let received = asset.partsReceived, received >= next, received < record.partCount { next = received + 1 }
      record.failures = 0
      record.renewals = 0
      record.outcomeUnknown = false
      await client.keepToken(record.token, for: asset.id)
      guard var current = records[record.id], current.label == record.label, !current.isFinished else { return }
      current = record
      await sendPart(next, of: &current)
    }

    private func sendPart(_ part: Int, of record: inout BackgroundUploadRecord) async {
      record.part = part
      do {
        try store.writeBody(record)
      } catch {
        return finish(&record, .failed,
          error: CalmLensError.argument("The next part of the file couldn't be written: \(error.localizedDescription)"))
      }
      await send(record)
    }

    // MARK: Sending

    /// Hands the record's current part to the system, with a new token first when its own has expired.
    private func send(_ record: BackgroundUploadRecord, notBefore: Date? = nil) async {
      if record.needsToken { return await sendWithNewToken(record, notBefore: notBefore) }
      await hand(record, notBefore)
    }

    private func hand(_ record: BackgroundUploadRecord, _ notBefore: Date?) async {
      let pass = await client.humanPassHeaders()
      guard var current = records[record.id], current.folder == record.folder, !current.isFinished else { return }
      current = record
      current.attempt += 1
      current.inFlight = true
      current.status = .uploading
      partBytesSent[current.id] = 0
      guard let request = request(current, pass) else {
        return finish(&current, .failed, error: CalmLensError.argument("The upload's URL is invalid"))
      }
      let body = store.body(current)
      guard FileManager.default.fileExists(atPath: body.path) else {
        return finish(&current, .failed, error: CalmLensError.argument("The upload's copy of the file is gone"))
      }
      // Recorded first: an upload the system has and the app forgot couldn't be told from a new one.
      guard save(current) else {
        return finish(&current, .failed, error: CalmLensError.argument("The upload couldn't be recorded on this device"))
      }
      store.deleteOtherBodies(current)
      transfers.start(request, body: body, label: current.label, notBefore: notBefore)
      publish(current)
    }

    private func sendAgain(_ record: inout BackgroundUploadRecord, after error: CalmLensError, delay: TimeInterval? = nil) async {
      record.failures += 1
      record.inFlight = false
      if record.failures > settings.maxFailures { return finish(&record, .failed, error: error) }
      let wait = delay ?? min(900, settings.retryBaseDelay * pow(2, Double(record.failures - 1)))
      save(record)
      await send(record, notBefore: wait > 0 ? Date(timeIntervalSinceNow: wait) : nil)
    }

    private func sendWithNewToken(_ record: BackgroundUploadRecord, notBefore: Date? = nil) async {
      var renewed = record
      let asked = client
      do {
        try await renewToken(&renewed)
      } catch {
        guard var current = unchanged(record) else { return }
        let error = error as? CalmLensError ?? CalmLensError.config("The client token couldn't be fetched")
        if error == CalmLensBackgroundUploads.noTokens {
          // A view brought its client meanwhile.
          if asked !== client { return await sendWithNewToken(current, notBefore: notBefore) }
          current.inFlight = false
          current.status = .waiting
          held.insert(current.id)
          save(current)
          return publish(current)
        }
        // Your server may be out of reach for now, but what it or the SDK decided won't change.
        guard error.code != CalmLensError.uploadOutcomeUnknown, current.failures < settings.maxFailures else {
          return finish(&current, .failed, error: error)
        }
        current.failures += 1
        current.inFlight = false
        current.status = .waiting
        save(current)
        publish(current)
        let waiting = current
        let delay = min(900, settings.retryBaseDelay * pow(2, Double(current.failures - 1)))
        Task {
          try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
          if let current = self.unchanged(waiting), !current.inFlight { await self.sendWithNewToken(current) }
        }
        return
      }
      // Not checked against this device's clock again, which may be wrong: the API says if it has expired.
      if unchanged(record) != nil { await hand(renewed, notBefore) }
    }

    /// Fetches a client token for the upload. The API keeps idempotency keys apart by token, so under a
    /// new one a file that already arrived would be stored again: when that can't be ruled out, only a
    /// token with the same external ID, which the API gives to one asset, may send it. A token for another
    /// author never does: someone else has signed in, and the file isn't theirs.
    private func renewToken(_ record: inout BackgroundUploadRecord) async throws {
      let externalId = ClientTokenCodec.externalId(from: record.token)
      let mayBeStored = record.outcomeUnknown && record.partCount == 1
      let unknown = CalmLensError(
        code: CalmLensError.uploadOutcomeUnknown,
        message: "The file may have been uploaded, and its client token expired before CalmLens could be asked")
      if mayBeStored && externalId == nil { throw unknown }
      let token = try await client.newToken(for: AppUpload(name: record.name, contentType: record.contentType, size: record.size))
      let author = ClientTokenCodec.author(from: token)
      if record.token != nil && author != record.author { throw CalmLensBackgroundUploads.noTokens }
      if mayBeStored && ClientTokenCodec.externalId(from: token) != externalId { throw unknown }
      record.token = token
      record.author = author
      record.tokenRefused = false
    }

    private func request(_ record: BackgroundUploadRecord, _ pass: [String: String]) -> URLRequest? {
      var path = client.uploadsPath
      var headers = ["Accept": "application/json", "User-Agent": Connection.userAgent, "Content-Type": record.bodyContentType]
      if let token = record.token { headers["Authorization"] = "Bearer \(token)" }
      if record.part == 1 {
        headers.merge(pass) { $1 }
        headers["Idempotency-Key"] = record.id
        path += "?wait=false"
        if !record.isText {
          path += "&contentType=\(CdnUrls.encodeComponent(record.contentType))&sizeInBytes=\(record.partLength)"
          headers["X-CalmLens-Upload"] = record.partCount == 1 ? "content" : "part"
          if record.partCount > 1 { path += "&partNumber=1&isFinal=false&totalSizeInBytes=\(record.size)" }
        }
      } else {
        guard let assetId = record.assetId, let id = try? CdnUrls.id(assetId) else { return nil }
        headers["Idempotency-Key"] = "\(record.id):part-\(record.part)"
        headers["X-CalmLens-Upload"] = "part"
        path += "/\(id)/parts?partNumber=\(record.part)&isFinal=\(record.part == record.partCount)&sizeInBytes=\(record.partLength)"
      }
      guard let url = URL(string: client.connection.baseURL + path) else { return nil }
      var request = URLRequest(url: url, timeoutInterval: 120)
      request.httpMethod = "POST"
      for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
      return request
    }

    /// Sends again the uploads of earlier launches that the system no longer has.
    private func resume(_ earlier: [BackgroundUploadRecord]) async {
      guard !earlier.isEmpty else { return }
      for record in earlier where !record.inFlight {
        if let current = unchanged(record) { await send(current) }
      }
      try? await Task.sleep(nanoseconds: UInt64(settings.reconcileDelay * 1_000_000_000))
      let active = await transfers.active()
      for record in earlier where record.inFlight && !active.contains(record.label) {
        guard var current = unchanged(record), current.inFlight else { continue }
        // Nothing says how far it got.
        current.outcomeUnknown = true
        current.inFlight = false
        save(current)
        await send(current)
      }
    }

    // MARK: Records

    /// The upload a transfer's label names.
    private func record(_ label: String) -> BackgroundUploadRecord? {
      let folder = label.prefix { $0 != "/" }
      return records.values.first { $0.folder == folder }
    }

    /// The upload as it is now, unless it ended or was sent again since `record` was read.
    private func unchanged(_ record: BackgroundUploadRecord) -> BackgroundUploadRecord? {
      guard let current = records[record.id], current.label == record.label, !current.isFinished else { return nil }
      return current
    }

    @discardableResult
    private func save(_ record: BackgroundUploadRecord) -> Bool {
      records[record.id] = record
      return store.save(record)
    }

    private func finish(_ record: inout BackgroundUploadRecord, _ status: BackgroundUpload.Status, body: [String: JSONValue]? = nil,
      error: CalmLensError? = nil)
    {
      record.status = status
      record.inFlight = false
      record.finishedAt = Date().timeIntervalSince1970
      record.asset = body.map { JSONValue.object($0).jsonData }
      record.error = error.map(BackgroundUploadRecord.Failure.init)
      // Kept to check the asset, or to ask what became of a file that may have arrived.
      if status != .uploaded && !record.outcomeUnknown { record.token = nil }
      partBytesSent[record.id] = nil
      save(record)
      store.deleteContent(record)
      publish(record)
    }

    private func snapshot(_ record: BackgroundUploadRecord) -> BackgroundUpload {
      let sent = record.status == .uploaded ? record.size : (record.part - 1) * record.partSize + Int(partBytesSent[record.id] ?? 0)
      return BackgroundUpload(
        id: record.id, name: record.name, contentType: record.contentType, status: record.status, bytesSent: Int64(sent),
        totalBytes: Int64(record.size), asset: record.uploadedAsset, error: record.error?.error)
    }

    private func publish(_ record: BackgroundUploadRecord) {
      let upload = snapshot(record)
      for observer in observers.values { observer.yield(upload) }
    }

    private func stopObserving(_ observer: UUID) { observers[observer] = nil }
  }

  /// UIKit's completion handler, which is only called on the main actor.
  private struct CompletionHandler: @unchecked Sendable {
    let call: () -> Void
  }

  /// The background sessions this process has, which must not be created twice.
  private final class SessionIdentifiers: @unchecked Sendable {
    private let lock = NSLock()
    private var claimed: Set<String> = []

    func claim(_ identifier: String) -> Bool { lock.withLock { claimed.insert(identifier).inserted } }
  }
#endif
