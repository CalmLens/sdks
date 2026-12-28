@_exported import CalmLensServer
import Foundation

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

/// Decides each asset the mock moderates: a status (`try MockDecision("blocked")`) or a fuller
/// ``MockDecision``. It runs while the mock answers a request, so it must not call the mock.
public typealias MockModerate = @Sendable (MockModerationInput) throws -> MockDecision

/// An offline client for tests. Calls run the real client's validation, encoding, retries and
/// error handling, then reach an in-memory stand-in for the API and CDN instead of the network.
/// Use its resources as a ``CalmLensServerClient``'s (`mock.assets.create(...)`), or pass
/// ``client`` where your code takes one.
///
/// The stand-in is stateful: uploads create assets you can retrieve, list, filter, search, move and
/// delete; folders, hash lists, settings, policies and the rest behave like the API's; the CDN serves
/// stored bytes; and errors use the API's codes, HTTP statuses and body shape. It does not classify
/// content: `moderate` decides each upload and retry, and the events feed gets the pipeline's
/// `asset.uploaded`, `asset.classified`, `asset.<status>` and `asset.failed` events. Without it,
/// queued uploads stay `pending` until ``completeProcessing(_:_:)`` and the rest are `allowed`.
/// The CDN refuses a private asset unless the API key comes from ``createApiKey(grants:)`` with an
/// `assets:download` grant (the default key has none) or the URL is signed. Retries and
/// ``CalmLensServerClient/Assets/waitForDecision(_:timeout:requestOptions:)`` take no real time.
///
/// ```swift
/// let mock = try MockServerClient(moderate: { input in try MockDecision(input.content.text?.contains("spam") == true ? "blocked" : "allowed") })
/// let asset = try await mock.text.classify("hi")
/// ```
@dynamicMemberLookup
public final class MockServerClient: @unchecked Sendable {
  /// The ID of every mock API key: the `id` of the `actor` of the events its requests record and of
  /// the `decidedBy` of its decisions, where CalmLens gives your key's own ID.
  public static let apiKeyId = FakeAPI.apiKeyId
  /// The prefix of mock API keys made by ``createApiKey(grants:)``.
  public static let apiKeyPrefix = "sk_test_"
  /// Simulated failures for ``failNextRequest(_:operation:times:details:retryAfter:)``, besides API error codes.
  public static let requestFailures = ["transport-error", "timeout"]

  /// A request the mock received.
  public struct Request: Sendable {
    public let method: String
    public let url: String
    /// Relative to the base URL for API calls (`/projects/<id>/assets`, without `/v1`) and to the
    /// CDN base URL for CDN requests, with each segment decoded.
    public let path: String
    /// The decoded query string.
    public let query: [String: String]
    /// The headers sent, by lower-case name.
    public let headers: [String: String]
    /// The bytes sent, or nil.
    public let body: Data?
    /// The status the mock answered with; nil when the request failed without a response.
    public internal(set) var status: Int?

    /// The body parsed as JSON.
    public var json: JSONValue? { body.flatMap { JSONValue.parse($0) } }
  }

  /// The real client, whose requests reach the mock.
  public let client: CalmLensServerClient
  let fake: FakeAPI
  private let lock = NSLock()
  private var queue: [Result<HTTPResponse, any Error>] = []
  private var received: [Request] = []
  private var failures: [QueuedFailure] = []
  /// Retries and decision checks advance this clock instead of sleeping.
  private var waited: Double = 0

  private struct QueuedFailure {
    let failure: String?
    let error: (any Error)?
    let operation: String?
    var remaining: Int
    let details: J?
    let retryAfter: Int?
  }

  /// The resources of ``client``, such as `mock.assets`.
  public subscript<T>(dynamicMember keyPath: KeyPath<CalmLensServerClient, T>) -> T { client[keyPath: keyPath] }

  /// - Parameters:
  ///   - projectId: `project-1` by default.
  ///   - apiKey: a key from ``createApiKey(grants:)``; the default has no grants.
  ///   - now: the current time in epoch milliseconds. The default reads the system time but advances
  ///     at least 1 ms per reading, so records made in a row order predictably.
  ///   - createId: receives the prefix of the kind of object (`asset`, `evt`, `fldr`, ...) and returns
  ///     a new ID; by default the prefix, `_` and 20 random base62 characters, like the API's.
  ///   - moderate: decides each asset the mock moderates, on uploads (trigger `upload`), retries
  ///     (`retry`) and ``completeProcessing(_:_:)`` without a decision (`complete`). Without it,
  ///     queued work other than `complete` stays `pending` and the rest is `allowed`.
  ///   - completeProcessing: queued uploads and retries finish processing before the mock answers
  ///     the next request, as ``completeProcessing(_:_:)`` would finish them.
  ///   - maxRetries: 0 by default, so a simulated failure reaches the caller.
  ///   - partSizeBytes, timeout, appInfo, logger, logLevel, onRequest: as ``CalmLensServerClient``'s.
  public init(
    projectId: String = "project-1", apiKey: String = MockServerClient.createApiKey(), baseURL: String = "https://api.calmlens.invalid/v1",
    cdnBaseURL: String = "https://cdn.calmlens.invalid/v1", now: (@Sendable () -> Int)? = nil, createId: (@Sendable (String) -> String)? = nil,
    moderate: MockModerate? = nil, completeProcessing: Bool = false, maxRetries: Int = 0,
    partSizeBytes: Int = CalmLensServerClient.defaultPartSizeBytes, timeout: TimeInterval = CalmLensServerClient.defaultTimeout,
    appInfo: AppInfo? = nil, logger: (any CalmLensLogger)? = nil, logLevel: LogLevel? = nil, onRequest: (@Sendable (RequestAttempt) -> Void)? = nil
  ) throws {
    let clock = now ?? MockServerClient.monotonicClock()
    let box = TransportBox()
    client = try CalmLensServerClient(
      apiKey: apiKey, projectId: projectId, baseURL: baseURL, cdnBaseURL: cdnBaseURL, timeout: timeout, maxRetries: maxRetries,
      partSizeBytes: partSizeBytes, transport: box, appInfo: appInfo, logger: logger, logLevel: logLevel, onRequest: onRequest)
    fake = FakeAPI(
      projectId: projectId, baseURL: client.baseURL, cdnBaseURL: client.cdnBaseURL, now: clock,
      createId: createId ?? { MockServerClient.newId($0) }, moderate: moderate, apiKey: apiKey, grants: MockServerClient.grantsOf(apiKey))
    fake.completesProcessing = completeProcessing
    box.mock = self
    client.core.clock = ClientClock(
      now: { [unowned self] in lock.withLock { waited } }, epochMilliseconds: { Int64(clock()) },
      sleep: { [unowned self] seconds in lock.withLock { waited += max(seconds, 0) } }, random: { Double.random(in: 0..<1) })
    fake.advance = { [unowned self] seconds in waited += seconds }
  }

  public var projectId: String { client.projectId }

  // MARK: Keys and signing

  /// A mock API key carrying permission grants, such as
  /// `[["actions": ["assets:download"], "folderId": nil, "includeSubfolders": true]]` for CDN reads of
  /// private and age-restricted assets.
  public static func createApiKey(grants: [JSONValue] = []) -> String {
    let encoded = JSONValue.array(grants).jsonData.base64EncodedString()
    return apiKeyPrefix + encoded.replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_").replacingOccurrences(of: "=", with: "")
  }

  /// The grants a key from ``createApiKey(grants:)`` carries; none for any other key.
  static func grantsOf(_ apiKey: String) -> J {
    guard apiKey.hasPrefix(apiKeyPrefix) else { return J.array() }
    var encoded = String(apiKey.dropFirst(apiKeyPrefix.count)).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    encoded += String(repeating: "=", count: (4 - encoded.count % 4) % 4)
    guard let data = Data(base64Encoded: encoded), let grants = J.parse(data), grants.isArray else { return J.array() }
    return J(grants.items.filter(\.isObject))
  }

  /// Signs a client token like ``CalmLensServerClient/ClientTokens/sign(read:upload:author:expiresIn:skipHumanCheck:update:delete:)``,
  /// with the same checks, at a fixed time (epoch milliseconds) and with a fixed nonce, so tests can
  /// compare exact tokens.
  public static func signClientToken(
    apiKey: String, projectId: String, read: ClientTokenReadOptions? = nil, upload: ClientTokenUploadOptions? = nil,
    author: ClientTokenAuthorOptions? = nil, expiresIn: Int = CalmLensServerClient.ClientTokens.defaultTtlSeconds,
    skipHumanCheck: Bool = false, update: Bool = false, delete: Bool = false, now: Int64, nonce: String = UUID().uuidString.lowercased()
  ) throws -> SignedToken {
    try CalmLensServerClient.ClientTokens.sign(
      apiKey: apiKey, projectId: projectId, read: read, upload: upload, author: author, expiresIn: expiresIn,
      skipHumanCheck: skipHumanCheck, update: update, delete: delete, now: now, nonce: nonce)
  }

  /// Signs an asset URL like ``CalmLensServerClient/Cdn/signAssetUrl(_:expiresIn:)``, with the same
  /// checks, at a fixed time (epoch milliseconds), so tests can compare exact URLs. It sends nothing.
  /// - Parameter projectId: the client's project, used unless `location` names another.
  public static func signAssetUrl(
    apiKey: String, _ location: CdnAssetLocation, projectId: String, now: Int64,
    expiresIn: Int = CalmLensServerClient.Cdn.defaultSignedUrlExpiresIn, cdnBaseURL: String = CalmLensServerClient.defaultCdnBaseURL
  ) throws -> SignedAssetUrl {
    let client = try CalmLensServerClient(apiKey: apiKey, projectId: projectId, cdnBaseURL: cdnBaseURL, transport: RefusingTransport())
    return try client.cdn.sign(location, expiresIn: expiresIn, now: now)
  }

  private static let base62 = Array("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")

  /// A new ID like the API's: `prefix`, `_` and 20 base62 characters from a CSPRNG.
  static func newId(_ prefix: String) -> String {
    var generator = SystemRandomNumberGenerator()
    var body = ""
    while body.count < 20 {
      let byte = UInt8.random(in: 0...255, using: &generator)
      if byte < 248 { body.append(base62[Int(byte) % 62]) }
    }
    return "\(prefix)_\(body)"
  }

  /// A clock in epoch milliseconds that follows the system time but never repeats or goes back.
  static func monotonicClock() -> @Sendable () -> Int {
    let state = MonotonicState()
    return { state.next() }
  }

  // MARK: Test controls

  /// Applies a reviewer's decision to a stored asset, as the portal would: the moderation status
  /// changes (`purged` also removes the content), a `decided` history entry and an
  /// `asset.<decision>` event, both by a `user`, are recorded, and a waiting review is settled.
  /// - Parameter decision: `allowed`, `limited`, `age-restricted`, `blocked` or `purged`.
  /// - Throws: `asset/not-found` for an unknown asset; `sdk/invalid-argument` for any other decision.
  @discardableResult
  public func decide(_ assetId: String, _ decision: String) throws -> Asset {
    try asset(try withLock { try fake.decide(assetId, decision) })
  }

  /// Finishes processing an asset as the moderation pipeline would: with `decision`, or else what
  /// `moderate` answers for the `complete` trigger (`allowed` without it). It records no manual review.
  /// - Throws: `asset/not-found` for an unknown asset; `sdk/invalid-argument` when it isn't processing.
  @discardableResult
  public func completeProcessing(_ assetId: String, _ decision: MockDecision? = nil) throws -> Asset {
    try asset(try withLock { try fake.completeProcessing(assetId, decision) })
  }

  /// Receives an upload through an uploader as if a browser sent it, for testing what your server
  /// does with uploads it never makes itself. An uploader with `access: token` needs a client token
  /// with `upload` capability; single-use tokens upload one asset, and the asset takes the token's external ID.
  /// - Parameter wait: false queues it, as `?wait=false` does.
  /// - Throws: the API's errors, such as `client-token/required` or `client-token/used`.
  @discardableResult
  public func receiveUploaderUpload(
    _ uploaderId: String, content: Data, name: String, contentType: String = "application/octet-stream", clientToken: String? = nil,
    wait: Bool = true
  ) throws -> Asset {
    guard !name.isEmpty else { throw invalidArgument("name is required") }
    do {
      return try asset(try withLock { try fake.receiveUploaderUpload(uploaderId, content, name, contentType, clientToken, !wait) })
    } catch let failure as Failure {
      let status = failure.status ?? ErrorCodes.statuses[failure.code] ?? 400
      throw CalmLensError(
        code: failure.code, message: failure.message ?? failure.code, status: status, details: failure.details?.json.object ?? [:])
    }
  }

  /// Deprecated alias for ``receiveUploaderUpload(_:content:name:contentType:clientToken:wait:)``.
  @available(*, deprecated, renamed: "clientToken")
  @discardableResult
  public func receiveUploaderUpload(
    _ uploaderId: String, content: Data, name: String, contentType: String = "application/octet-stream", uploadToken: String?,
    wait: Bool = true
  ) throws -> Asset {
    try receiveUploaderUpload(uploaderId, content: content, name: name, contentType: contentType, clientToken: uploadToken, wait: wait)
  }

  /// Receives a text file (`text/plain` unless `contentType` says otherwise) through an uploader.
  @discardableResult
  public func receiveUploaderUpload(
    _ uploaderId: String, text: String, name: String, contentType: String = "text/plain", clientToken: String? = nil, wait: Bool = true
  ) throws -> Asset {
    try receiveUploaderUpload(uploaderId, content: Data(text.utf8), name: name, contentType: contentType, clientToken: clientToken, wait: wait)
  }

  /// Deprecated alias for ``receiveUploaderUpload(_:text:name:contentType:clientToken:wait:)``.
  @available(*, deprecated, renamed: "clientToken")
  @discardableResult
  public func receiveUploaderUpload(
    _ uploaderId: String, text: String, name: String, contentType: String = "text/plain", uploadToken: String?, wait: Bool = true
  ) throws -> Asset {
    try receiveUploaderUpload(uploaderId, text: text, name: name, contentType: contentType, clientToken: uploadToken, wait: wait)
  }

  /// Changes the grants of the mock's API key, as editing the key in the portal would: later
  /// requests use them. The key itself stays the same.
  public func setApiKeyGrants(_ grants: [JSONValue]) {
    withLock { fake.grants = J(JSONValue.array(grants)) }
  }

  /// Makes the next request (or the next one `operation` sends) fail instead of running, or the next
  /// `times` of them. A request takes the oldest queued failure that matches it, so a client retry
  /// takes the same failure again until it is used up.
  /// - Parameters:
  ///   - failure: `transport-error` (`sdk/transport-error`), `timeout` (`sdk/timeout`) or an API error
  ///     code such as `upload/limit-exceeded` (answered with its HTTP status).
  ///   - operation: a method such as `assets.create`, `assets.uploadPart`, `cdn.serve` or `lenses.ensure`.
  ///   - details: the API error's `details`, for an API error code.
  ///   - retryAfter: whole seconds for the API error's `Retry-After` header.
  /// - Throws: `sdk/invalid-argument` for an unknown failure or operation, or a `times` below 1.
  public func failNextRequest(
    _ failure: String = "transport-error", operation: String? = nil, times: Int = 1, details: [String: JSONValue]? = nil, retryAfter: Int? = nil
  ) throws {
    guard times > 0 else { throw invalidArgument("times must be a positive whole number") }
    try queueFailure(failure, nil, operation: operation, times: times, details: details, retryAfter: retryAfter)
  }

  /// Makes the next request (or the next one `operation` sends) fail with `error`, thrown by the
  /// transport and wrapped by the client as it wraps network failures.
  public func failNextRequest(throwing error: any Error, operation: String? = nil, times: Int = 1) throws {
    guard times > 0 else { throw invalidArgument("times must be a positive whole number") }
    try queueFailure(nil, error, operation: operation, times: times, details: nil, retryAfter: nil)
  }

  /// Makes every request (or every one `operation` sends) fail as ``failNextRequest(_:operation:times:details:retryAfter:)``
  /// would, until ``clearFailures()``. Queued after other failures, it fails the requests they don't.
  public func failRequests(_ failure: String = "transport-error", operation: String? = nil, details: [String: JSONValue]? = nil, retryAfter: Int? = nil)
    throws
  {
    try queueFailure(failure, nil, operation: operation, times: Int.max, details: details, retryAfter: retryAfter)
  }

  /// Drops every failure queued, so requests reach the in-memory API again.
  public func clearFailures() { withLock { failures.removeAll() } }

  /// Makes `url` answer with `content` of content type `type` when a URL upload fetches it, as a
  /// project would. The upload then stores that content and is typed by `type`: `image/png` is an
  /// image, `text/html` a website, which stores nothing. Serving a URL again replaces its content.
  public func serveUrl(_ url: String, content: Data, type: String) throws { try withLock { try fake.serveUrl(url, content, type) } }

  /// Serves text, as UTF-8, at `url`.
  public func serveUrl(_ url: String, text: String, type: String) throws { try serveUrl(url, content: Data(text.utf8), type: type) }

  /// Makes the mock hash an image upload of exactly `content` as `hash`, a PDQ hash (64 hexadecimal
  /// characters), with `quality` (0 to 100), instead of the SHA-256 of its bytes. Hash list entries
  /// match hashes up to 31 bits away, as in CalmLens.
  public func setPerceptualHash(_ content: Data, _ hash: String, quality: Int = 100) throws {
    try withLock { try fake.setPerceptualHash(content, hash, quality) }
  }

  /// Fetches a URL of the mock's CDN as a browser would, with a GET and without the API key. Error
  /// statuses are returned, not thrown.
  public func fetchCdn(_ url: String) async throws -> HTTPResponse {
    let response = try await client.core.cdn("GET", url, headers: [:], requestOptions: .init(), authenticate: false)
    return HTTPResponse(status: response.status, headers: response.headers, body: try client.core.read(response))
  }

  /// Queues a JSON response for the next request; queued responses are used first, in order.
  public func enqueue(status: Int = 200, body: JSONValue, headers: [String: String] = [:]) {
    var all = ["content-type": "application/json"]
    for (name, value) in headers { all[name.lowercased()] = value }
    enqueueRaw(status: status, body: body.jsonData, headers: all)
  }

  /// Queues a response with a raw body, such as malformed JSON or binary CDN content.
  public func enqueueRaw(status: Int = 200, body: Data, headers: [String: String] = [:]) {
    var all = ["x-request-id": "mock-\(UUID().uuidString.prefix(16).lowercased())"]
    for (name, value) in headers { all[name.lowercased()] = value }
    let response = HTTPResponse(status: status, headers: all, body: body)
    withLock { queue.append(.success(response)) }
  }

  /// Fails the next request with an error thrown by the transport, such as `URLError(.timedOut)`.
  public func enqueueError(_ error: any Error) { withLock { queue.append(.failure(error)) } }

  /// Queued responses and errors not used yet.
  public var remainingResponses: Int { withLock { queue.count } }

  /// Adds an event to the mock's events feed. Fields you omit (`id`, `projectId`, `createdAt`,
  /// `severity`, `title`, `facts`, `description`) are filled in, and `actor` is the mock API key
  /// unless you pass one. An event with an `assetId` is about that asset: its `resource` names it
  /// with the asset's next sequence number.
  /// - Parameter event: at least `type`.
  @discardableResult
  public func enqueueEvent(_ event: [String: JSONValue]) throws -> Event {
    guard event["type"]?.string != nil else { throw invalidArgument("An event needs a type") }
    let stored = withLock { fake.enqueueEvent(J(.object(event))).copy() }
    return try JSONCoding.decode(Event.self, from: stored.json)
  }

  /// Every request received since the mock was created or ``clearRequests()`` last ran, oldest first.
  public var requests: [Request] { withLock { received } }

  /// Forgets the requests recorded so far.
  public func clearRequests() { withLock { received.removeAll() } }

  // MARK: Answering

  private func withLock<T>(_ body: () throws -> T) rethrows -> T {
    lock.lock()
    defer { lock.unlock() }
    return try body()
  }

  private func asset(_ stored: J?) throws -> Asset {
    guard let stored else { throw CalmLensError(code: ErrorCodes.assetNotFound, message: "Asset not found", status: 404) }
    return try JSONCoding.decode(Asset.self, from: stored.json)
  }

  /// The operation names failures can target.
  static let operationNames: Set<String> = {
    let operations: [String: [String]] = [
      "assets": [
        "search", "list", "retrieve", "retrieveByExternalId", "listChildren", "listVersions", "findSimilar", "listTimeline", "update", "create",
        "classify", "classifyFeatures", "uploadPart", "move", "retry", "completeBundle", "createBundle", "decide", "requestReview", "waitForDecision", "removeContent", "delete", "restore", "rollback",
        "batch",
      ],
      "folders": ["list", "retrieve", "create", "update", "delete", "move"],
      "authors": ["list", "retrieve", "update", "delete", "listSignals", "export", "deleteAvatar", "updateProfile", "endSessions"],
      "projects": ["retrieveSettings", "retrieveUsage", "replaceSettings", "updateSettings"],
      "discussions": ["import"],
      "domains": ["list", "create", "retrieve", "update", "delete"],
      "sharedPages": ["list", "create", "retrieve", "update", "delete"],
      "threads": ["list", "create", "retrieve", "update", "delete"],
      "posts": ["list", "retrieve", "update", "decide"],
      "hashLists": ["list", "retrieve", "create", "update", "delete", "listEntries", "addEntry", "removeEntry"],
      "policies": ["list", "retrieve", "retrieveAssigned", "create", "update", "reset", "upgrade", "setAutomaticUpdates", "delete", "assign"],
      "lenses": ["ensure", "list", "create", "retrieve", "update", "delete"],
      "uploaders": ["list", "retrieve", "create", "update", "ensure", "delete"],
      "metadataFields": ["list", "retrieve", "create", "update", "ensure", "delete"],
      "text": ["classify"], "events": ["list", "retrieveAsset"], "cdn": ["serve", "getAssetInfo"],
    ]
    return Set(operations.flatMap { resource, methods in methods.map { "\(resource).\($0)" } })
  }()

  private func queueFailure(_ failure: String?, _ error: (any Error)?, operation: String?, times: Int, details: [String: JSONValue]?, retryAfter: Int?)
    throws
  {
    if let failure, !(Self.requestFailures.contains(failure) || ErrorCodes.statuses[failure] != nil) {
      throw invalidArgument("Unknown failure \(JSONValue.quoted(failure)): use \(Self.requestFailures.joined(separator: ", ")) or an API error code")
    }
    if let retryAfter, retryAfter < 0 { throw invalidArgument("retryAfter must be a whole number of seconds") }
    if !(failure.map { ErrorCodes.statuses[$0] != nil } ?? false) && (details != nil || retryAfter != nil) {
      throw invalidArgument("details and retryAfter apply only to an API error code")
    }
    if let operation, !Self.operationNames.contains(operation) {
      throw invalidArgument("Unknown operation \(JSONValue.quoted(operation)): use one of \(Self.operationNames.sorted().joined(separator: ", "))")
    }
    withLock {
      failures.append(
        QueuedFailure(
          failure: failure, error: error, operation: operation, remaining: times, details: details.map { J(.object($0)) }, retryAfter: retryAfter))
    }
  }

  /// The oldest queued failure that matches this request, using up one of its `times`.
  private func failureFor(_ operation: String?) -> QueuedFailure? {
    guard let index = failures.firstIndex(where: { $0.operation == nil || $0.operation == operation }) else { return nil }
    let pending = failures[index]
    if pending.remaining != Int.max { failures[index].remaining -= 1 }
    if failures[index].remaining <= 0 { failures.remove(at: index) }
    return pending
  }

  /// Answers one request from the client.
  fileprivate func receive(_ request: HTTPRequest) throws -> HTTPResponse {
    let url = request.url.absoluteString
    let isCdn = url.hasPrefix(client.cdnBaseURL + "/")
    let basePath = URLComponents(string: isCdn ? client.cdnBaseURL : client.baseURL)?.path ?? ""
    let components = URLComponents(url: request.url, resolvingAgainstBaseURL: false)
    var encodedPath = components?.percentEncodedPath ?? ""
    if encodedPath.hasPrefix(basePath) { encodedPath.removeFirst(basePath.count) }
    let path = encodedPath.components(separatedBy: "/").map { $0.removingPercentEncoding ?? $0 }.joined(separator: "/")
    var query: [String: String] = [:]
    for (key, value) in FakeAPI.decodeForm(components?.percentEncodedQuery ?? "") { query[key] = value }
    var headers: [String: String] = [:]
    for (name, value) in request.headers { headers[name.lowercased()] = value }
    let operation = ClientCore.operation
    return try withLock {
      received.append(Request(method: request.method, url: url, path: path, query: query, headers: headers, body: request.body, status: nil))
      let index = received.count - 1
      let response = try answer(request, url: url, isCdn: isCdn, failure: failureFor(operation))
      received[index].status = response.status
      return response
    }
  }

  private func answer(_ request: HTTPRequest, url: String, isCdn: Bool, failure: QueuedFailure?) throws -> HTTPResponse {
    let started = DispatchTime.now().uptimeNanoseconds
    if let failure { return timed(try fail(failure), started) }
    if !queue.isEmpty { return try queue.removeFirst().get() }
    let response = try fake.handle(request.method, url, request.headers, request.body)
    return isCdn ? response : timed(response, started)
  }

  /// The in-memory API's response with `Server-Timing`, as the API's carry.
  private func timed(_ response: HTTPResponse, _ started: UInt64) -> HTTPResponse {
    let total = Double(DispatchTime.now().uptimeNanoseconds - started) / 1e6
    var headers = response.headers
    headers["server-timing"] = "total;dur=\((total * 1000).rounded() / 1000)"
    return HTTPResponse(status: response.status, headers: headers, body: response.body)
  }

  private func fail(_ pending: QueuedFailure) throws -> HTTPResponse {
    if let error = pending.error { throw error }
    switch pending.failure {
    case "transport-error": throw URLError(.networkConnectionLost)
    case "timeout": throw URLError(.timedOut)
    default: return fake.error(pending.failure ?? "", details: pending.details?.copy(), retryAfter: pending.retryAfter)
    }
  }
}

/// The client's transport, answered by the mock it belongs to.
private final class TransportBox: CalmLensTransport, @unchecked Sendable {
  weak var mock: MockServerClient?

  func send(_ request: HTTPRequest) async throws -> HTTPResponse {
    guard let mock else { throw URLError(.cancelled) }
    return try mock.receive(request)
  }
}

/// A transport for clients that only sign.
private struct RefusingTransport: CalmLensTransport {
  func send(_ request: HTTPRequest) async throws -> HTTPResponse { throw invalidArgument("Signing sends no request") }
}

private final class MonotonicState: @unchecked Sendable {
  private let lock = NSLock()
  private var last = 0

  func next() -> Int {
    lock.withLock {
      last = max(Int((Date().timeIntervalSince1970 * 1000).rounded(.down)), last + 1)
      return last
    }
  }
}
