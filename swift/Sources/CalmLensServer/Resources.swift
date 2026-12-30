import Foundation

extension AssetsRetrieveOptions {
  /// Hold the request for a decision for one to thirty whole seconds.
  public init(waitDuration: Duration, includeTrashed: Bool? = nil) throws {
    let parts = waitDuration.components
    guard parts.attoseconds == 0, (1...30).contains(parts.seconds) else {
      throw CalmLensError.argument("Use whole seconds from 1 to 30")
    }
    self.init(waitFor: .decision, waitTimeout: Int(parts.seconds), includeTrashed: includeTrashed)
  }
}

extension CalmLensServerClient {
  /// Uploads, moderation and management of assets.
  public struct Assets: Sendable {
    let client: ClientCore
    /// The longest idempotency key of an upload sent in parts: each part's key adds `:part-<n>`.
    public static let maxSplitIdempotencyKeyLength = 240
    /// The classification statuses of a settled asset: `completed` (with its decision) or `failed`.
    public static let settledStatuses: Set<String> = ["completed", "failed"]
    /// Seconds ``waitForDecision(_:timeout:requestOptions:)`` waits by default.
    public static let defaultDecisionTimeout: TimeInterval = 60
    /// The longest a retrieve asks the API to hold its answer for a decision, in seconds.
    public static let maxDecisionWait = 30
    /// A held retrieve waits for its response at least its `waitTimeout` plus this many seconds.
    public static let heldResponseTimeoutMargin: TimeInterval = 10
    static let pollFirstDelay: TimeInterval = 0.5
    static let pollFactor = 1.5
    static let pollMaxDelay: TimeInterval = 2
  }

  /// Text moderation.
  public struct Text: Sendable { let client: ClientCore }
  /// Folders that organise assets.
  public struct Folders: Sendable { let client: ClientCore }
  /// The project's event feed.
  public struct Events: Sendable { let client: ClientCore }
  /// Named transforms of a project's images.
  public struct Lenses: Sendable { let client: ClientCore }
  /// The people who post content, as your app names them.
  public struct Authors: Sendable { let client: ClientCore }
  /// The projects content comes from.
  public struct Projects: Sendable { let client: ClientCore }
  /// Custom domains that serve the project's content.
  public struct Domains: Sendable { let client: ClientCore }
  /// Pages that show files, collect them, or both, without an account.
  public struct SharedPages: Sendable { let client: ClientCore }
  /// Discussion threads.
  public struct Threads: Sendable { let client: ClientCore }
  /// Discussion posts.
  public struct Posts: Sendable { let client: ClientCore }
  /// Lists of hashes that block or allow matching content.
  public struct HashLists: Sendable { let client: ClientCore }
  /// Moderation policies.
  public struct Policies: Sendable { let client: ClientCore }
  /// Uploaders: the rules browser uploads follow.
  public struct Uploaders: Sendable { let client: ClientCore }
  /// Discussion imports for this project.
  public struct Discussions: Sendable { let client: ClientCore }
  /// The project's metadata fields.
  public struct MetadataFields: Sendable { let client: ClientCore }
}

// MARK: Uploads

/// The bytes of an upload, with their MIME type.
public struct UploadContent: Sendable {
  enum Source: Sendable {
    case text(String)
    case bytes(Data)
    case base64(String)
    case file(URL)
    case stream(StreamBox, sizeInBytes: Int?)
  }

  let source: Source
  /// The MIME type, such as `image/png`; which types are accepted is the API's to say.
  public let type: String
  /// The SHA-256 checksum of these bytes, in hexadecimal: the API refuses bytes that don't have it
  /// (`upload/checksum-mismatch`). Not for text.
  public var sha256: String?
  /// With ``UploadSource/part(_:partNumber:isFinal:totalSizeInBytes:)``, the SHA-256 checksum of the
  /// whole file, in hexadecimal, checked once every part has arrived.
  public var totalSha256: String?
  /// With ``UploadSource/part(_:partNumber:isFinal:totalSizeInBytes:)``, take the later parts in any
  /// order and several at once. It needs `totalSizeInBytes`, and every part but the last the size of
  /// the first.
  public var parallelParts = false

  init(source: Source, type: String) {
    self.source = source
    self.type = type
  }

  /// Text, sent as a JSON body (`text/plain` unless you say otherwise).
  public static func text(_ text: String, type: String = "text/plain") -> UploadContent { .init(source: .text(text), type: type) }
  /// Bytes in memory.
  public static func bytes(_ data: Data, type: String) -> UploadContent { .init(source: .bytes(data), type: type) }
  /// Base64 text, or a `data:` URL.
  public static func base64(_ text: String, type: String) -> UploadContent { .init(source: .base64(text), type: type) }
  /// A file, read in parts when it is larger than the client's `partSizeBytes`.
  public static func file(_ url: URL, type: String) -> UploadContent { .init(source: .file(url), type: type) }
  /// A stream, read once as the request is sent: it is never split into parts or retried. Pass
  /// `sizeInBytes` when you know it, for the API to check before reading.
  public static func stream(_ stream: InputStream, type: String, sizeInBytes: Int? = nil) -> UploadContent {
    .init(source: .stream(StreamBox(stream), sizeInBytes: sizeInBytes), type: type)
  }
}

/// A stream an upload reads once.
final class StreamBox: @unchecked Sendable {
  private let lock = NSLock()
  private var stream: InputStream?

  init(_ stream: InputStream) { self.stream = stream }

  func take() throws -> InputStream {
    guard let stream = lock.withLock({ () -> InputStream? in
      defer { self.stream = nil }
      return self.stream
    }) else { throw CalmLensError.argument("The upload's stream was already read", code: ErrorCodes.uploadPayloadInvalid) }
    return stream
  }

  // Custom transports implementing the original Data-only protocol.
  func readAll() throws -> Data {
    let stream = try take()
    stream.open()
    defer { stream.close() }
    var data = Data()
    var buffer = [UInt8](repeating: 0, count: 65_536)
    while true {
      let count = stream.read(&buffer, maxLength: buffer.count)
      if count < 0 { throw CalmLensError.argument("The upload's stream failed: \(stream.streamError?.localizedDescription ?? "unknown")") }
      if count == 0 { break }
      data.append(buffer, count: count)
    }
    return data
  }
}

/// What an upload sends: a whole file, the first part of an upload in parts, or a URL for CalmLens to fetch.
public enum UploadSource: Sendable {
  /// A whole file. Content larger than the client's `partSizeBytes` is sent in parts.
  case content(UploadContent)
  /// The first part of an upload in parts; send the rest with ``CalmLensServerClient/Assets/uploadPart(_:_:partNumber:isFinal:wait:requestOptions:)``.
  case part(UploadContent, partNumber: Int = 1, isFinal: Bool = false, totalSizeInBytes: Int? = nil)
  /// A web page or file CalmLens fetches.
  case url(String)
}

/// One sub-asset of ``CalmLensServerClient/Assets/createBundle(_:subAssets:requestOptions:)``: content or a
/// URL, with its own fields. A sub-asset takes its bundle's folder and visibility and has no `externalId`
/// of its own, so it leaves those unset.
public struct BundleSubAsset: Sendable {
  public var source: UploadSource
  public var options: AssetsCreateOptions

  public init(_ source: UploadSource, _ options: AssetsCreateOptions) {
    self.source = source
    self.options = options
  }
}

/// Upload bytes that can be read whole or by range.
struct UploadBytes: Sendable {
  let size: Int
  let read: @Sendable (_ offset: Int, _ length: Int) throws -> Data

  static func of(_ content: UploadContent, multipart: Bool) throws -> UploadBytes {
    switch content.source {
    case .text(let text): return memory(Data(text.utf8))
    case .bytes(let data): return memory(data)
    case .base64(let text): return memory(try decodeBase64(text, multipart: multipart))
    case .stream: throw CalmLensError.argument("A one-shot stream cannot be read by range", code: ErrorCodes.uploadPayloadInvalid)
    case .file(let url):
      let size: Int
      do {
        size = (try FileManager.default.attributesOfItem(atPath: url.path)[.size] as? NSNumber)?.intValue ?? 0
      } catch {
        throw CalmLensError.argument("Cannot read \(url.lastPathComponent): \(error.localizedDescription)", code: ErrorCodes.uploadPayloadInvalid)
      }
      return UploadBytes(size: size) { offset, length in
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        try handle.seek(toOffset: UInt64(offset))
        return try handle.read(upToCount: length) ?? Data()
      }
    }
  }

  static func memory(_ data: Data) -> UploadBytes {
    UploadBytes(size: data.count) { offset, length in data.subdata(in: (data.startIndex + offset)..<(data.startIndex + offset + length)) }
  }

  func all() throws -> Data { try read(0, size) }

  static func decodeBase64(_ text: String, multipart: Bool) throws -> Data {
    var raw = text.components(separatedBy: ";base64,").last ?? ""
    raw.removeAll { $0.isWhitespace }
    if multipart && raw.count % 4 != 0 {
      throw CalmLensError.argument("Split bytes before base64-encoding each part", code: ErrorCodes.uploadPayloadInvalid)
    }
    raw += String(repeating: "=", count: (4 - raw.count % 4) % 4)
    guard let data = Data(base64Encoded: raw) else { throw CalmLensError.argument("Invalid base64", code: ErrorCodes.uploadPayloadInvalid) }
    return data
  }
}

extension CalmLensServerClient.Assets {
  /// Uploads content and returns without waiting for its decision, with `classification.status`
  /// `queued`. Watch for `asset.allowed`, `asset.blocked` and the other decision events, or retrieve
  /// the asset later.
  ///
  /// Text is sent as a JSON body; other content as `multipart/form-data`, the asset's fields in its
  /// `options` part, then the file. The request carries an `Idempotency-Key` (generated unless
  /// ``RequestOptions/idempotencyKey`` gives one), so a retried upload never creates a second
  /// asset. Content larger than the client's `partSizeBytes` that the client can read again is sent
  /// in parts, each carrying `<key>:part-<n>` and retried on its own; calling again with the same
  /// key (at most 240 characters) resumes an interrupted upload.
  ///
  /// With `returnExisting`, when an asset already has this `externalId`, returns that asset instead of
  /// being refused with `asset/duplicate-external-id`. Nothing is uploaded, moderated or charged for,
  /// and the asset isn't changed. Uploads sent at the same moment return the same asset. Needs
  /// `externalId`, and `assets:read` in the asset's folder.
  public func create(_ source: UploadSource, _ options: AssetsCreateOptions, requestOptions: RequestOptions = .init()) async throws -> Asset {
    try await client.call("assets.create", requestOptions) { requestOptions in
      try await submit(source, try fields(options), requestOptions: requestOptions, wait: false)
    }
  }

  /// Opens a bundle, when `options.type` is ``AssetsCreateOptions/AssetsCreateOptionsType/bundle``:
  /// an asset with no content of its own whose sub-assets CalmLens moderates together, giving the bundle
  /// one decision. Upload each sub-asset with `parentId` set to the bundle's ID, then complete it with
  /// ``completeBundle(_:requestOptions:)``, or do all three with
  /// ``createBundle(_:subAssets:requestOptions:)``. A bundle not completed within an hour expires.
  public func create(_ options: AssetsCreateOptions, requestOptions: RequestOptions = .init()) async throws -> Asset {
    try await client.call("assets.create", requestOptions) { requestOptions in
      guard options.type != nil else {
        throw CalmLensError.argument("Supply exactly one of content, part, or url", code: ErrorCodes.uploadPayloadInvalid)
      }
      var requestOptions = requestOptions
      requestOptions.idempotencyKey = requestOptions.idempotencyKey ?? UUID().uuidString.lowercased()
      return try await expectAsset(
        client.request(
          "POST", try projectAssets(), query: [("wait", "false")], body: .json(.object(try fields(options))),
          requestOptions: requestOptions, idempotent: true))
    }
  }

  /// Creates a bundle, uploads each of `subAssets` in order as one of its sub-assets and completes it, so
  /// CalmLens moderates the sub-assets together and gives the bundle one decision. `options` are the
  /// bundle's own fields, as ``create(_:requestOptions:)`` takes them. Returns the completed bundle,
  /// still `pending`; its sub-assets are its children (``listChildren(_:_:requestOptions:)``). A failed
  /// step throws and sends nothing more, leaving the bundle open until it expires an hour after it
  /// was created. With an ``RequestOptions/idempotencyKey``, the steps send `<key>:bundle`,
  /// `<key>:part-<n>` (from 1) and `<key>:complete`, so the whole call can be retried safely;
  /// otherwise each step generates its own.
  /// - Parameter subAssets: 1 to 20 sub-assets, uploaded in order.
  public func createBundle(_ options: AssetsCreateOptions, subAssets: [BundleSubAsset], requestOptions: RequestOptions = .init()) async throws -> Asset {
    try await client.call("assets.createBundle", requestOptions) { requestOptions in
      guard !subAssets.isEmpty else { throw CalmLensError.argument("subAssets must list at least one sub-asset") }
      for subAsset in subAssets {
        if case .part = subAsset.source { throw CalmLensError.argument("A bundle sub-asset is content or a URL, not an upload in parts") }
      }
      let key = requestOptions.idempotencyKey
      func step(_ suffix: String) -> RequestOptions {
        var options = requestOptions
        options.idempotencyKey = key.map { "\($0):\(suffix)" }
        return options
      }
      var bundleOptions = options
      bundleOptions.type = .bundle
      bundleOptions.parentId = nil
      bundleOptions.overwrite = nil
      let bundle = try await ClientCore.$operation.withValue("assets.create") { try await create(bundleOptions, requestOptions: step("bundle")) }
      for (index, subAsset) in subAssets.enumerated() {
        var subAssetFields = try fields(subAsset.options)
        subAssetFields["parentId"] = .string(bundle.id)
        _ = try await ClientCore.$operation.withValue("assets.create") {
          try await submit(subAsset.source, subAssetFields, requestOptions: step("part-\(index + 1)"), wait: false)
        }
      }
      return try await ClientCore.$operation.withValue("assets.completeBundle") {
        try await completeBundle(bundle.id, requestOptions: step("complete"))
      }
    }
  }

  /// Uploads content and waits for the moderation decision where the content type supports it.
  /// Documents, webprojects, audio, video, large text and files sent in parts finish in the background:
  /// they return `queued` or `processing`, with no decision yet. Show an asset to everyone only when
  /// `classification.moderation.decision` is `allowed` or `limited`.
  public func classify(_ source: UploadSource, _ options: AssetsCreateOptions, requestOptions: RequestOptions = .init()) async throws -> Asset {
    try await client.call("assets.classify", requestOptions) { requestOptions in
      try await submit(source, try fields(options), requestOptions: requestOptions, wait: true)
    }
  }

  /// Uploads a later part of an upload started with ``create(_:_:requestOptions:)`` and ``UploadSource/part(_:partNumber:isFinal:totalSizeInBytes:)``.
  /// Part numbers start at 2. Whether the final part waits for the decision was chosen when the
  /// upload started; pass `wait` only to override it.
  public func uploadPart(_ assetId: String, _ part: UploadContent, partNumber: Int, isFinal: Bool = false, wait: Bool? = nil,
    requestOptions: RequestOptions = .init()) async throws -> Asset
  {
    try await client.call("assets.uploadPart", requestOptions) { requestOptions in
      _ = try PathSegment.encode(assetId)
      try Self.checkMultipartOptions(part, first: false)
      if case .stream(let box, let size) = part.source {
        return try await sendPart(assetId, partNumber, isFinal, Data(), wait, requestOptions, sha256: part.sha256, source: .stream(Data(), box, Data()), size: size)
      }
      if case .file(let url) = part.source {
        let size = try UploadBytes.of(part, multipart: true).size
        return try await sendPart(assetId, partNumber, isFinal, Data(), wait, requestOptions,
          sha256: part.sha256, source: .file(Data(), url, Data()), size: size)
      }
      let bytes = try UploadBytes.of(part, multipart: true).all()
      return try await sendPart(assetId, partNumber, isFinal, bytes, wait, requestOptions, sha256: part.sha256)
    }
  }

  /// Retrieves an asset. With `waitFor: .decision` the API holds its answer until the asset's
  /// classification completes or fails, for up to `waitTimeout` seconds (30 by default), then
  /// returns it as it is; the request then waits for its response at least `waitTimeout` plus 10
  /// seconds, whatever the client's `timeout`. An asset in the trash is `asset/not-found` unless
  /// `includeTrashed` asks for it.
  public func retrieve(_ assetId: String, _ options: AssetsRetrieveOptions = .init(), requestOptions: RequestOptions = .init()) async throws
    -> Asset
  {
    try await client.call("assets.retrieve", requestOptions) { requestOptions in
      var query: [(String, String)] = []
      if let waitFor = options.waitFor { query.append(("waitFor", waitFor.rawValue)) }
      if let waitTimeout = options.waitTimeout { query.append(("waitTimeout", String(waitTimeout))) }
      if let includeTrashed = options.includeTrashed { query.append(("includeTrashed", String(includeTrashed))) }
      for (key, value) in options.additionalFields.sorted(by: { $0.key < $1.key }) { query.append((key, ClientCore.queryText(value))) }
      var requestOptions = requestOptions
      if options.waitFor != nil || options.waitTimeout != nil {
        requestOptions.timeout = max(
          requestOptions.timeout ?? client.timeout, TimeInterval(options.waitTimeout ?? Self.maxDecisionWait) + Self.heldResponseTimeoutMargin)
      }
      return try await getAsset(assetId, query: query, requestOptions: requestOptions)
    }
  }

  /// Waits until an asset is settled, its `classification.status` `completed` (with its decision) or
  /// `failed`, and returns it. Each check asks the API to hold its answer until the decision is made,
  /// for the whole seconds left, at most 30; a check that comes back pending sooner is followed by a
  /// wait of 0.5 seconds, then 1.5 times longer each time, up to 2 seconds. With `timeout: 0` it
  /// checks once. Webhooks report decisions without polling.
  /// - Parameter timeout: seconds to wait for a decision, 60 by default.
  /// - Throws: `sdk/timeout` when the asset isn't settled in time; `details` holds `assetId` and the
  ///   last `classificationStatus` and `moderationDecision`.
  public func waitForDecision(_ assetId: String, timeout: TimeInterval = defaultDecisionTimeout, requestOptions: RequestOptions = .init())
    async throws -> Asset
  {
    try await client.call("assets.waitForDecision", requestOptions) { requestOptions in
      guard timeout.isFinite, timeout >= 0 else { throw CalmLensError.argument("timeout must be a non-negative number of seconds") }
      _ = try PathSegment.encode(assetId)
      return try await pollForDecision(assetId, timeout: timeout, requestOptions: requestOptions)
    }
  }

  /// Upload a new version under an existing external ID.
  public func createVersion(_ source: UploadSource, _ options: AssetsCreateOptions, requestOptions: RequestOptions = .init()) async throws -> Asset {
    guard case .value(let id) = options.externalId, !id.isEmpty else {
      throw CalmLensError.argument("An external ID is required")
    }
    var replacement = options
    replacement.overwrite = .value(true)
    return try await create(source, replacement, requestOptions: requestOptions)
  }

  /// Wait for the chosen representation to be prepared, independently of viewer access.
  public func waitForDelivery(_ assetId: String, resource: DeliveryResource, timeout: TimeInterval = defaultDecisionTimeout, requestOptions: RequestOptions = .init()) async throws -> Asset {
    try await client.call("assets.waitForDelivery", requestOptions) { requestOptions in
      guard timeout.isFinite, timeout >= 0 else { throw CalmLensError.argument("Invalid timeout") }
      _ = try PathSegment.encode(assetId)
      return try await pollForDecision(assetId, timeout: timeout, requestOptions: requestOptions, resource: resource)
    }
  }

  // MARK: Internals

  func getAsset(_ assetId: String, query: [(String, String)] = [], requestOptions: RequestOptions) async throws -> Asset {
    let path = "/assets/\(try PathSegment.encode(assetId))"
    let (json, data, last) = try await client.request("GET", path, query: query, requestOptions: requestOptions)
    return try client.decode(Asset.self, json: json, data: data, last: last, operation: "assets.retrieve")
  }

  private func pollForDecision(_ assetId: String, timeout: TimeInterval, requestOptions: RequestOptions, resource: DeliveryResource? = nil) async throws -> Asset {
    let clock = client.clock
    let started = clock.now()
    let deadline = started + timeout
    var delay = Self.pollFirstDelay
    var processing: String?
    var moderation: String?
    let callDeadline = ClientCore.deadline
    func expired() -> CalmLensError {
      CalmLensError(
        code: CalmLensError.timeout, message: "Asset \(assetId) was not settled after \(((clock.now() - started) * 1000).rounded() / 1000)s",
        details: [
          "assetId": .string(assetId), "classificationStatus": processing.map(JSONValue.string) ?? .null,
          "moderationDecision": moderation.map(JSONValue.string) ?? .null,
        ])
    }
    while true {
      var left = deadline - clock.now()
      if timeout > 0 && left <= 0 { throw expired() }
      if let callDeadline { left = min(left, callDeadline - clock.now()) }
      let wait = left >= 1 ? min(Self.maxDecisionWait, Int(left.rounded(.down))) : nil
      let checked = clock.now()
      var options = requestOptions
      options.idempotencyKey = nil
      var query: [(String, String)] = []
      if let wait {
        query = [("waitFor", "decision"), ("waitTimeout", String(wait))]
        options.timeout = max(options.timeout ?? client.timeout, TimeInterval(wait) + Self.heldResponseTimeoutMargin)
      }
      let asset: Asset
      do {
        let bound = timeout > 0 ? [deadline, callDeadline].compactMap { $0 }.min() : callDeadline
        asset = try await ClientCore.$deadline.withValue(bound) {
          try await ClientCore.$operation.withValue("assets.retrieve") { try await getAsset(assetId, query: query, requestOptions: options) }
        }
      } catch let error as CalmLensError where error.code == CalmLensError.timeout && timeout > 0 && clock.now() >= deadline {
        throw expired()
      }
      let remaining = deadline - clock.now()
      if timeout > 0 && remaining <= 0 { throw expired() }
      processing = asset.classification.status.rawValue
      moderation = asset.classification.moderation.decision?.rawValue
      if let resource {
        let content = asset.content
        if processing == "failed" || moderation == "blocked" || moderation == "purged" ||
          content.status.rawValue == "removed" || (resource == .hls && content.hls?.status.rawValue == "unavailable") {
          throw CalmLensError(code: ErrorCodes.assetContentUnavailable, message: "Requested asset resource is unavailable")
        }
        switch resource {
        case .rendered where content.rendered != nil, .preview where content.preview != nil,
             .hls where content.hls?.status.rawValue == "ready": return asset
        default: break
        }
      } else if Self.settledStatuses.contains(processing ?? "") { return asset }
      if remaining <= 0 { throw expired() }
      if let wait, clock.now() - checked >= TimeInterval(wait) { continue }
      let pause = min(delay, remaining)
      if let callDeadline, clock.now() + pause >= callDeadline { throw expired() }
      try await clock.sleep(pause)
      delay = min(delay * Self.pollFactor, Self.pollMaxDelay)
    }
  }

  /// The asset fields an upload sends.
  private func fields(_ options: some Encodable) throws -> [String: JSONValue] {
    let fields = try JSONCoding.value(of: options).object ?? [:]
    for key in ["content", "part", "url", "isFinal"] where fields[key] != nil {
      throw CalmLensError.argument("Pass the upload's \(key) as its source, not an option", code: ErrorCodes.uploadPayloadInvalid)
    }
    return fields
  }

  func submit(_ source: UploadSource, _ fields: [String: JSONValue], requestOptions: RequestOptions, wait: Bool) async throws -> Asset {
    if fields["type"] != nil && fields["type"] != .null {
      throw CalmLensError.argument("A bundle has no content of its own: open it without a source", code: ErrorCodes.uploadPayloadInvalid)
    }
    var requestOptions = requestOptions
    let key = requestOptions.idempotencyKey ?? UUID().uuidString.lowercased()
    requestOptions.idempotencyKey = key
    do {
      return try await sendUpload(source, fields, requestOptions: requestOptions, wait: wait)
    } catch let error as CalmLensError where error.code == CalmLensError.timeout && error.details["idempotencyKey"] == nil {
      let external = fields["externalId"]?.string
      let lookup = external.map { " or look it up with assets.retrieveByExternalId(\(JSONValue.quoted($0)))" } ?? ""
      var details = error.details
      details["idempotencyKey"] = .string(key)
      if let external { details["externalId"] = .string(external) }
      var explained = CalmLensError(
        code: error.code,
        message: "\(error.message). The upload may have been created: send it again with idempotencyKey \(JSONValue.quoted(key))\(lookup)",
        status: error.status, details: details, requestId: error.requestId, retryAfter: error.retryAfter, headers: error.headers)
      explained.serverTiming = error.serverTiming
      explained.clientOverheadMs = error.clientOverheadMs
      throw explained
    }
  }

  private func projectAssets() throws -> String { "/projects/\(try client.projectSegment())/assets" }

  /// Uploads with the asset's fields: all of them for a URL, which goes as JSON; for content, those set.
  private func sendUpload(_ source: UploadSource, _ fields: [String: JSONValue], requestOptions: RequestOptions, wait: Bool) async throws -> Asset {
    var fields = fields
    let content: UploadContent
    var partQuery: [(String, String)]? = nil
    switch source {
    case .url(let url):
      var body = fields
      body["url"] = .string(url)
      return try await expectAsset(
        client.request(
          "POST", try projectAssets(), query: [("wait", String(wait))], body: .json(.object(body)), requestOptions: requestOptions,
          idempotent: true))
    case .content(let whole):
      content = whole
      fields = fields.filter { $0.value != .null }
    case .part(let first, let partNumber, let isFinal, let total):
      content = first
      fields = fields.filter { $0.value != .null }
      partQuery = [("partNumber", String(partNumber)), ("isFinal", String(isFinal))]
      if let total { partQuery!.append(("totalSizeInBytes", String(total))) }
      if let whole = first.totalSha256 { partQuery!.append(("totalSha256", whole)) }
      if first.parallelParts { partQuery!.append(("parallelParts", "true")) }
    }
    try Self.checkMultipartOptions(content, first: partQuery != nil)
    try checkMime(content.type)
    let multipart = partQuery != nil
    if case .stream(let box, let declared) = content.source {
      var query = [("wait", String(wait)), ("contentType", content.type)]
      if let declared { query.append(("sizeInBytes", String(declared))) }
      if let checksum = content.sha256 { query.append(("sha256", checksum)) }
      if let partQuery { query += partQuery }
      let type = content.type
      let (head, tail, formType) = Self.formFrame(fields, type)
      return try await expectAsset(
        client.request(
          "POST", try projectAssets(), query: query, body: .stream(head, box, tail),
          headers: ["Content-Type": formType, "X-CalmLens-Upload": multipart ? "part" : "content"], requestOptions: requestOptions,
          idempotent: true, upload: true))
    }
    let bytes = try UploadBytes.of(content, multipart: multipart)
    if case .text(let text) = content.source {
      var body = fields
      var payload: [String: JSONValue] = ["plainText": .string(text), "type": .string(content.type)]
      if multipart {
        payload["partNumber"] = nil
        body["part"] = .object(payload)
        if let total = partQuery?.first(where: { $0.0 == "totalSizeInBytes" }) { body["totalSizeInBytes"] = .number(Double(total.1)!) }
      } else {
        body["content"] = .object(payload)
      }
      var query = [("wait", String(wait))]
      if multipart { query += partQuery!.filter { $0.0 != "totalSizeInBytes" } }
      return try await expectAsset(
        client.request("POST", try projectAssets(), query: query, body: .json(.object(body)), requestOptions: requestOptions, idempotent: true))
    }
    if !multipart, bytes.size > client.partSizeBytes {
      return try await uploadInParts(content.type, fields, bytes, sha256: content.sha256, requestOptions: requestOptions, wait: wait)
    }
    var query = [("wait", String(wait)), ("contentType", content.type), ("sizeInBytes", String(bytes.size))]
    if let checksum = content.sha256 { query.append(("sha256", checksum)) }
    if let partQuery { query += partQuery }
    if case .file(let url) = content.source {
      let (head, tail, formType) = Self.formFrame(fields, content.type)
      return try await expectAsset(
        client.request(
          "POST", try projectAssets(), query: query, body: .file(head, url, tail),
          headers: ["Content-Type": formType, "X-CalmLens-Upload": multipart ? "part" : "content"], requestOptions: requestOptions,
          idempotent: true, upload: true))
    }
    return try await sendForm(query, fields, content.type, try bytes.all(), multipart: multipart, requestOptions: requestOptions)
  }

  /// Whole-file checksums and parallel parts belong to an upload's `first` part, and every checksum to bytes.
  private static func checkMultipartOptions(_ content: UploadContent, first: Bool) throws {
    let whole = content.totalSha256 != nil || content.parallelParts
    if whole && !first { throw CalmLensError.argument("totalSha256 and parallelParts are only used with an upload's first part") }
    if case .text = content.source, whole || content.sha256 != nil {
      throw CalmLensError.argument("Checksums and parallelParts need the text as bytes: use .bytes instead of .text")
    }
  }

  /// Sends file content, or a first part, as an upload form: the fields in its `options` part and the bytes in its `file` part.
  private func sendForm(_ query: [(String, String)], _ fields: [String: JSONValue], _ type: String, _ data: Data, multipart: Bool,
    requestOptions: RequestOptions, headers: [String: String] = [:]) async throws -> Asset
  {
    let (form, formType) = Self.form(fields, type, data)
    var sent = ["Content-Type": formType, "X-CalmLens-Upload": multipart ? "part" : "content"]
    sent.merge(headers) { $1 }
    return try await expectAsset(
      client.request(
        "POST", try projectAssets(), query: query, body: .bytes(form), headers: sent, requestOptions: requestOptions, idempotent: true, upload: true
      ))
  }

  static func form(_ fields: [String: JSONValue], _ type: String, _ data: Data) -> (Data, String) {
    let (head, tail, formType) = formFrame(fields, type)
    return (head + data + tail, formType)
  }

  /// An upload form's bytes before and after the file, and its content type.
  static func formFrame(_ fields: [String: JSONValue], _ type: String) -> (Data, Data, String) {
    let boundary = "calmlens-\(UUID().uuidString.lowercased())"
    var head = Data(("--\(boundary)\r\nContent-Disposition: form-data; name=\"options\"\r\nContent-Type: application/json\r\n\r\n").utf8)
    head.append(JSONValue.object(fields).jsonData)
    head.append(
      Data(
        ("\r\n--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"\r\nContent-Type: "
          + type.filter { $0 != "\r" && $0 != "\n" } + "\r\n\r\n").utf8))
    return (head, Data("\r\n--\(boundary)--\r\n".utf8), "multipart/form-data; boundary=\(boundary)")
  }

  /// Uploads `bytes` in parts of `partSizeBytes` and returns the final part's asset; see ``create(_:_:requestOptions:)``.
  /// The first part asks for the later ones in any order, each with its checksum: an API that takes
  /// them so says when the upload expires, and gets several parts at once.
  private func uploadInParts(_ type: String, _ fields: [String: JSONValue], _ bytes: UploadBytes, sha256: String?, requestOptions: RequestOptions,
    wait: Bool) async throws -> Asset
  {
    let key = requestOptions.idempotencyKey!
    if key.count > Self.maxSplitIdempotencyKeyLength {
      throw CalmLensError.argument("idempotencyKey can have at most \(Self.maxSplitIdempotencyKeyLength) characters for content uploaded in parts")
    }
    let total = bytes.size
    let partSize = client.partSizeBytes
    let count = (total + partSize - 1) / partSize
    let piece = { @Sendable (number: Int) throws -> Data in
      let offset = (number - 1) * partSize
      return try bytes.read(offset, min(partSize, total - offset))
    }
    let firstPart = try piece(1)
    var query = [
      ("wait", String(wait)), ("contentType", type), ("sizeInBytes", String(min(partSize, total))), ("partNumber", "1"),
      ("isFinal", "false"), ("totalSizeInBytes", String(total)), ("sha256", Signing.sha256Hex(firstPart)), ("parallelParts", "true"),
    ]
    if let sha256 { query.append(("totalSha256", sha256)) }
    let sent = query
    return try await client.trackUpload(key) { interrupted in
      var existing: Asset? = nil
      if interrupted {
        let (form, formType) = Self.form(fields, type, Data())
        let found = try await client.request(
          "POST", try projectAssets(), query: sent, body: .bytes(form),
          headers: ["Content-Type": formType, "X-CalmLens-Upload": "part", "Idempotency-Replay-Only": "true"], requestOptions: requestOptions,
          idempotent: true, upload: true)
        if found.value != nil { existing = try expectAsset(found) }
      }
      if let existing, existing.upload.status.rawValue == "completed" { return existing }
      let asset: Asset
      if let existing {
        asset = existing
      } else {
        asset = try await sendForm(sent, fields, type, firstPart, multipart: true, requestOptions: requestOptions)
      }
      if asset.upload.expiresAt != nil, asset.upload.status.rawValue != "completed" {
        return try await sendPartsTogether(
          asset.id, count: count, piece: piece, key: key, resumed: existing != nil, requestOptions: requestOptions)
      }
      return try await sendRemainingParts(asset, count: count, piece: piece, key: key, requestOptions: requestOptions)
    }
  }

  private func sendRemainingParts(_ first: Asset, count: Int, piece: (Int) throws -> Data, key: String, requestOptions: RequestOptions)
    async throws -> Asset
  {
    var asset = first
    let id = first.id
    let received = first.upload.partsReceived
    var number = received.map { $0 >= 2 && $0 < count ? $0 + 1 : 2 } ?? 2
    while number <= count {
      let final = number == count
      var options = requestOptions
      options.idempotencyKey = "\(key):part-\(number)"
      do {
        let data = try piece(number)
        asset = try await ClientCore.$operation.withValue("assets.uploadPart") {
          try await sendPart(id, number, final, data, nil, options)
        }
      } catch let error as CalmLensError {
        if error.code == ErrorCodes.uploadPartInvalidNumber, let expected = error.details["expectedPartNumber"]?.int, expected > number,
          expected <= count
        {
          number = expected
          continue
        }
        if final && error.code == ErrorCodes.uploadNotOpen {
          var plain = requestOptions
          plain.idempotencyKey = nil
          return try await ClientCore.$operation.withValue("assets.retrieve") { try await getAsset(id, requestOptions: plain) }
        }
        throw error
      }
      number += 1
    }
    return asset
  }

  /// How many parts of one upload are sent at once, to an API that takes them in any order.
  private static let parallelPartCount = 4

  /// Sends parts 2 to `count` of an upload that takes them in any order, several at once and each with
  /// its checksum, and returns the completed asset. A `resumed` upload sends only the parts the API
  /// doesn't have. The first failure stops the parts not sent yet.
  private func sendPartsTogether(
    _ id: String, count: Int, piece: @escaping @Sendable (Int) throws -> Data, key: String, resumed: Bool, requestOptions: RequestOptions
  ) async throws -> Asset {
    var plain = requestOptions
    plain.idempotencyKey = nil
    let retrieve = { [plain] in
      try await ClientCore.$operation.withValue("assets.retrieve") { try await getAsset(id, requestOptions: plain) }
    }
    let progress = PartProgress(count: count)
    do {
      let stored = resumed ? try await storedParts(id, requestOptions: plain) : [:]
      await withTaskGroup(of: Void.self) { group in
        for _ in 0..<min(Self.parallelPartCount, count - 1) {
          group.addTask {
            while let number = progress.next() {
              do {
                let data = try piece(number)
                let checksum = Signing.sha256Hex(data)
                // A part the API has without its checksum can't be compared.
                if let known = stored[number], known == nil || known == checksum { continue }
                var options = requestOptions
                options.idempotencyKey = "\(key):part-\(number)"
                progress.sent(
                  try await ClientCore.$operation.withValue("assets.uploadPart") {
                    try await sendPart(id, number, number == count, data, nil, options, sha256: checksum)
                  })
              } catch {
                progress.failed(error)
              }
            }
          }
        }
      }
      if let asset = progress.completed {
        if let last = asset.lastResponse { ClientCore.lastResponseSink?.record(last) }
        return asset
      }
      if let failure = progress.failure { throw failure }
    } catch let error as CalmLensError where error.code == ErrorCodes.uploadNotOpen {
      let asset = try await retrieve()
      if asset.upload.status.rawValue == "completed" { return asset }
      throw error
    }
    // Every part arrived, but the response that completed the upload was lost.
    return try await retrieve()
  }

  /// The checksum of each part an unfinished upload has, nil for one sent without.
  private func storedParts(_ id: String, requestOptions: RequestOptions) async throws -> [Int: String?] {
    let path = "/assets/\(try PathSegment.encode(id))/parts"
    let listed = try await ClientCore.$operation.withValue("assets.uploadPart") {
      try await client.request("GET", path, requestOptions: requestOptions)
    }
    var stored: [Int: String?] = [:]
    for part in listed.value?["parts"]?.array ?? [] {
      if let number = part["partNumber"]?.int { stored.updateValue(part["sha256"]?.string, forKey: number) }
    }
    return stored
  }

  private func sendPart(_ assetId: String, _ number: Int, _ final: Bool, _ data: Data, _ wait: Bool?, _ requestOptions: RequestOptions,
    sha256: String? = nil, source: RequestBody? = nil, size: Int? = nil) async throws -> Asset
  {
    var query = [("partNumber", String(number)), ("isFinal", String(final))]
    if let length = source == nil ? data.count : size { query.append(("sizeInBytes", String(length))) }
    if let wait { query.append(("wait", String(wait))) }
    if let sha256 { query.append(("sha256", sha256)) }
    return try await expectAsset(
      client.request(
        "POST", "/assets/\(try PathSegment.encode(assetId))/parts", query: query, body: source ?? .bytes(data),
        headers: ["Content-Type": "application/octet-stream", "X-CalmLens-Upload": "part"], requestOptions: requestOptions, idempotent: true,
        upload: true))
  }

  /// Like the API's asset responses: an ID, string statuses for the upload and classification, and a decision or null.
  private func expectAsset(_ response: (value: JSONValue?, data: Data, last: LastResponse)) throws -> Asset {
    let data = response.value
    let moderation = data?["classification"]?["moderation"]
    let valid =
      !(data?["id"]?.string ?? "").isEmpty && data?["upload"]?["status"]?.string != nil
      && data?["classification"]?["status"]?.string != nil && moderation?.object?["decision"] != nil
      && (moderation?["decision"]?.string != nil || moderation?["decision"] == .null)
    guard valid else {
      throw CalmLensError(code: CalmLensError.invalidResponse, message: "Expected an asset response", status: response.last.status)
    }
    return try client.decode(Asset.self, json: response.value, data: response.data, last: response.last, operation: ClientCore.operation)
  }

  /// An upload needs a type for its form part; which types are accepted is the API's to say.
  private func checkMime(_ type: String) throws {
    if type.trimmingCharacters(in: .whitespaces).isEmpty {
      throw CalmLensError.argument(
        "The upload has no type: pass a MIME type such as image/png, application/pdf or text/plain", code: ErrorCodes.uploadUnsupportedType)
    }
    if type.contains(where: { $0 == "\r" || $0 == "\n" }) { throw CalmLensError.argument("Content type cannot contain line breaks") }
  }
}

/// The parts several tasks of one upload are sending.
private final class PartProgress: @unchecked Sendable {
  private let lock = NSLock()
  private let count: Int
  private var number = 2
  private var asset: Asset?
  private var error: (any Error)?

  init(count: Int) { self.count = count }

  /// The next part to send; nil after the last, or once one has failed.
  func next() -> Int? {
    lock.withLock {
      guard error == nil, number <= count else { return nil }
      defer { number += 1 }
      return number
    }
  }

  func sent(_ asset: Asset) { lock.withLock { if asset.upload.status.rawValue == "completed" { self.asset = asset } } }
  func failed(_ error: any Error) { lock.withLock { self.error = self.error ?? error } }
  var completed: Asset? { lock.withLock { asset } }
  var failure: (any Error)? { lock.withLock { error } }
}

extension CalmLensServerClient.Text {
  /// Moderates text and waits for the decision: an upload of `text/plain` content named by
  /// `options.name`, else its `externalId`, else `text`.
  public func classify(_ text: String, _ options: TextClassifyOptions = .init(), requestOptions: RequestOptions = .init()) async throws -> Asset {
    try await client.call("text.classify", requestOptions) { requestOptions in
      var options = options
      if options.name == nil {
        let external = options.externalId?.value ?? ""
        options.name = external.isEmpty ? "text" : external
      }
      let fields = try JSONCoding.value(of: options).object ?? [:]
      let assets = CalmLensServerClient.Assets(client: client)
      // Its requests report the text.classify operation, as the other SDKs' do.
      return try await assets.submit(.content(.text(text)), fields, requestOptions: requestOptions, wait: true)
    }
  }
}

// MARK: Lenses and events

extension CalmLensServerClient.Lenses {
  /// Creates named lenses (saved transforms), or changes them to these definitions, and returns
  /// them in the given order. Definitions this client already saved are not sent again, and sending
  /// the same definition again returns the lens unchanged. More than 100 new definitions are sent in
  /// consecutive requests; with an idempotency key, request n carries `<key>:chunk-<n>`.
  @discardableResult
  public func ensure(_ options: LensesEnsureOptions, requestOptions: RequestOptions = .init()) async throws -> [Lens] {
    try await client.call("lenses.ensure", requestOptions) { options_ in
      try await self.client.ensureLenses(options.lenses.map { try JSONCoding.value(of: $0) }, requestOptions: options_)
    }
  }

  /// Creates a lens. Prefer ``ensure(_:requestOptions:)``, which creates or updates lenses by identifier.
  /// `POST /lenses`
  public func create(_ options: LensesCreateOptions, requestOptions: RequestOptions = .init()) async throws -> Lens {
    let lens: Lens = try await client.send(
      "lenses.create", method: "POST", path: "/projects/\(try client.projectSegment())/lenses", options: options, query: [], body: true,
      requestOptions: requestOptions)
    client.forgetLenses { $0["identifier"]?.string == lens.identifier }
    return lens
  }

  /// Changes a lens.
  /// `PATCH /lenses/:lensId`
  public func update(_ lensId: String, _ options: LensesUpdateOptions = .init(), requestOptions: RequestOptions = .init()) async throws -> Lens {
    let lens: Lens = try await client.send(
      "lenses.update", method: "PATCH", path: "/lenses/\(try PathSegment.encode(lensId))", options: options, query: [], body: true,
      requestOptions: requestOptions)
    client.forgetLenses { $0["id"]?.string == lens.id }
    return lens
  }

  /// Deletes a lens.
  /// `DELETE /lenses/:lensId`
  public func delete(_ lensId: String, requestOptions: RequestOptions = .init()) async throws {
    let _: EmptyResponse = try await client.send(
      "lenses.delete", method: "DELETE", path: "/lenses/\(try PathSegment.encode(lensId))", options: NoOptions(), query: [], body: false,
      requestOptions: requestOptions)
    client.forgetLenses { $0["id"]?.string == lensId }
  }
}

extension CalmLensServerClient.Events {
  /// Lists a page of the project's events after a cursor, oldest first. Persist each page's
  /// `nextCursor` and pass it back to resume: the feed's cursor is always set.
  /// `GET /events`
  public func list(_ options: EventsListOptions = .init(), requestOptions: RequestOptions = .init()) async throws -> EventPage {
    try await client.call("events.list", requestOptions) { requestOptions in
      var query: [(String, String)] = []
      if let cursor = options.cursor { query.append(("cursor", cursor)) }
      if let since = options.since { query.append(("since", String(since))) }
      if let pageSize = options.pageSize { query.append(("pageSize", String(pageSize))) }
      if let types = options.types, !types.isEmpty { query.append(("types", types.map(\.rawValue).joined(separator: ","))) }
      if let assetId = options.assetId { query.append(("assetId", assetId)) }
      for (key, value) in options.additionalFields.sorted(by: { $0.key < $1.key }) { query.append((key, ClientCore.queryText(value))) }
      let (json, data, last) = try await client.request(
        "GET", "/projects/\(try client.projectSegment())/events", query: query, requestOptions: requestOptions)
      guard json?["nextCursor"]?.string != nil else {
        throw CalmLensError(code: CalmLensError.invalidResponse, message: "Events page has no next cursor", status: last.status)
      }
      return try client.decode(EventPage.self, json: json, data: data, last: last, operation: "events.list")
    }
  }

  /// Every event after the cursor, fetching each page as the loop reaches it, until `hasMore` is false.
  public func iterate(_ options: EventsListOptions = .init(), requestOptions: RequestOptions = .init()) -> CalmLensPages<Event> {
    CalmLensPages(firstCursor: options.cursor, emptyEnds: false) { cursor in
      var options = options
      options.cursor = cursor
      if cursor != nil { options.since = nil }
      let page = try await self.list(options, requestOptions: requestOptions)
      return (page.items, page.nextCursor, page.hasMore)
    }
  }

  /// Retrieves the asset an event is about, as it is now, or nil for an event that isn't about an asset.
  public func retrieveAsset(_ event: Event, requestOptions: RequestOptions = .init()) async throws -> Asset? {
    guard let resource = event.resource, resource.kind.rawValue == "asset" else { return nil }
    return try await client.call("events.retrieveAsset", requestOptions) { requestOptions in
      try await ClientCore.$operation.withValue("assets.retrieve") {
        try await CalmLensServerClient.Assets(client: client).getAsset(resource.id, requestOptions: requestOptions)
      }
    }
  }
}

extension Event {
  /// Whether CalmLens sent the event as a test delivery (its `test` fact is true).
  public var isTest: Bool { Webhooks.isTest(self) }
}

/// The prepared file to wait for.
public enum DeliveryResource: Sendable { case rendered, preview, hls }

extension Asset {
  public var decision: Moderation.Decision? { classification.moderation.decision }
  public var isProcessing: Bool { ["queued", "processing"].contains(classification.status.rawValue) }
}
