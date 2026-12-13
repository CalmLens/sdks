import Foundation

/// The CalmLens API client, for your server: it holds a project API key. Create one per process (or
/// per project) and share it; it is safe to use from any task.
///
/// ```swift
/// let client = try CalmLensServerClient(apiKey: apiKey, projectId: projectId)
/// let asset = try await client.text.classify("Hello world")
/// ```
public final class CalmLensServerClient: Sendable {
  public static let defaultBaseURL = "https://api.calmlens.com/v1"
  public static let defaultCdnBaseURL = "https://cdn.calmlens.com/v1"
  /// Seconds each request attempt may take, reading the response included.
  public static let defaultTimeout: TimeInterval = 120
  public static let defaultMaxRetries = 2
  /// Seconds before the first retry; each later one waits up to twice as long, at most ``defaultMaxRetryDelay``.
  public static let defaultRetryBaseDelay: TimeInterval = 0.5
  public static let defaultMaxRetryDelay: TimeInterval = 8
  /// A `Retry-After` longer than this many seconds is returned to the caller instead of waited out.
  public static let retryAfterMax: TimeInterval = 60
  /// The largest response body read, in bytes (32 MiB).
  public static let defaultMaxResponseBytes = 32 * 1024 * 1024
  /// Content larger than this many bytes is uploaded in parts of this size (8 MiB).
  public static let defaultPartSizeBytes = 8 * 1024 * 1024
  public static let minPartSizeBytes = 5 * 1024 * 1024
  public static let maxPartSizeBytes = 64 * 1024 * 1024
  /// The most lens definitions ``ensureLenses(_:requestOptions:)`` sends in one request.
  public static let ensureLensesMaxPerRequest = 100

  public let projectId: String
  /// The API base URL, without a trailing slash.
  public let baseURL: String
  /// The CDN base URL, without a trailing slash.
  public let cdnBaseURL: String
  package let core: ClientCore

  public let assets: Assets
  public let text: Text
  public let folders: Folders
  public let events: Events
  public let cdn: Cdn
  public let lenses: Lenses
  public let uploadTokens: UploadTokens
  public let commenterTokens: CommenterTokens
  public let authors: Authors
  public let projects: Projects
  public let domains: Domains
  public let commentThreads: CommentThreads
  public let comments: Comments
  public let hashLists: HashLists
  public let policies: Policies
  public let uploaders: Uploaders
  public let projectSettings: ProjectSettings
  public let metadataFields: MetadataFields

  /// - Parameters:
  ///   - apiKey: a project API key, `CALMLENS_API_KEY` by default. Keep it on your server.
  ///   - projectId: `CALMLENS_PROJECT_ID` by default.
  ///   - baseURL: the API base URL, `CALMLENS_BASE_URL` when set.
  ///   - cdnBaseURL: the CDN base URL.
  ///   - timeout: seconds each request attempt may take, including waiting for a moderation decision.
  ///     Override it per call with ``RequestOptions/timeout``.
  ///   - uploadTimeout: seconds each attempt of a binary upload (file content or a part) may take; none unless set.
  ///   - maxRetries: retries of requests that are safe to repeat: GET, and uploads and creates that carry
  ///     an `Idempotency-Key`. Connection failures, timeouts, 429, 500, 502, 503, 504 and
  ///     `idempotency/request-in-progress` are retried with jittered exponential backoff, honouring
  ///     `Retry-After`. Other writes are never retried. 0 turns retries off.
  ///   - retryBaseDelay: seconds before the first retry when the API gives no `Retry-After`.
  ///   - maxRetryDelay: the longest wait between retries, in seconds, without a `Retry-After`.
  ///   - maxResponseBytes: the largest response body read; a larger one fails with `sdk/response-too-large`.
  ///   - partSizeBytes: content larger than this that the client can read again (bytes, base64, files) is
  ///     uploaded in parts of this size, each retried on its own; calling again with the same
  ///     idempotency key resumes an interrupted upload. From 5 MiB to 64 MiB; 8 MiB by default.
  ///   - transport: sends the requests; `URLSession` by default.
  ///   - appInfo: your integration's name, version and URL, added to the `User-Agent`.
  ///   - logger: logs each request attempt: its operation, method, path, status, attempt, duration,
  ///     timing and request ID, never the API key, bodies, tokens or CDN URLs. With `CALMLENS_LOG` set
  ///     and no logger, logs to standard error.
  ///   - logLevel: `.info` (each attempt's outcome) or `.debug` (also each attempt as it starts);
  ///     `CALMLENS_LOG` by default, else `.info` when a logger is given.
  ///   - onRequest: called after each attempt, for metrics or tracing.
  /// - Throws: `sdk/invalid-config` for a missing or malformed setting.
  public init(apiKey: String? = nil, projectId: String? = nil, baseURL: String? = nil, cdnBaseURL: String? = nil,
    timeout: TimeInterval = CalmLensServerClient.defaultTimeout, uploadTimeout: TimeInterval? = nil,
    maxRetries: Int = CalmLensServerClient.defaultMaxRetries, retryBaseDelay: TimeInterval = CalmLensServerClient.defaultRetryBaseDelay,
    maxRetryDelay: TimeInterval = CalmLensServerClient.defaultMaxRetryDelay,
    maxResponseBytes: Int = CalmLensServerClient.defaultMaxResponseBytes, partSizeBytes: Int = CalmLensServerClient.defaultPartSizeBytes,
    transport: (any CalmLensTransport)? = nil, appInfo: AppInfo? = nil, logger: (any CalmLensLogger)? = nil, logLevel: LogLevel? = nil,
    onRequest: (@Sendable (RequestAttempt) -> Void)? = nil) throws
  {
    let environment = ProcessInfo.processInfo.environment
    guard let apiKey = apiKey ?? environment["CALMLENS_API_KEY"], !apiKey.isEmpty,
      apiKey.unicodeScalars.allSatisfy({ (0x21...0x7E).contains($0.value) })
    else { throw CalmLensError.configuration("apiKey must be a non-empty printable ASCII string (or set CALMLENS_API_KEY)") }
    guard let projectId = projectId ?? environment["CALMLENS_PROJECT_ID"], !projectId.isEmpty, projectId != ".", projectId != ".."
    else { throw CalmLensError.configuration("projectId is required (or set CALMLENS_PROJECT_ID)") }
    guard timeout.isFinite, timeout > 0 else { throw CalmLensError.configuration("timeout must be a positive number of seconds") }
    if let uploadTimeout, !(uploadTimeout.isFinite && uploadTimeout > 0) {
      throw CalmLensError.configuration("uploadTimeout must be nil or a positive number of seconds")
    }
    guard maxRetries >= 0 else { throw CalmLensError.configuration("maxRetries must be 0 or more") }
    guard retryBaseDelay.isFinite, retryBaseDelay >= 0, maxRetryDelay.isFinite, maxRetryDelay >= 0 else {
      throw CalmLensError.configuration("retryBaseDelay and maxRetryDelay must be non-negative numbers of seconds")
    }
    guard maxResponseBytes > 0 else { throw CalmLensError.configuration("maxResponseBytes must be positive") }
    guard (Self.minPartSizeBytes...Self.maxPartSizeBytes).contains(partSizeBytes) else {
      throw CalmLensError.configuration("partSizeBytes must be from \(Self.minPartSizeBytes) (5 MiB) to \(Self.maxPartSizeBytes) (64 MiB)")
    }
    let level: LogLevel?
    if let logLevel {
      level = logLevel
    } else if let variable = environment["CALMLENS_LOG"], !variable.isEmpty {
      guard let parsed = LogLevel(rawValue: variable.lowercased()) else { throw CalmLensError.configuration("CALMLENS_LOG must be info or debug") }
      level = parsed
    } else {
      level = logger == nil ? nil : .info
    }
    self.projectId = projectId
    self.baseURL = try Self.checkURL(baseURL ?? environment["CALMLENS_BASE_URL"] ?? Self.defaultBaseURL, name: "baseURL")
    self.cdnBaseURL = try Self.checkURL(cdnBaseURL ?? Self.defaultCdnBaseURL, name: "cdnBaseURL")
    core = ClientCore(
      apiKey: apiKey, projectId: projectId, baseURL: self.baseURL, cdnBaseURL: self.cdnBaseURL, timeout: timeout, uploadTimeout: uploadTimeout,
      maxRetries: maxRetries, retryBaseDelay: retryBaseDelay, maxRetryDelay: maxRetryDelay, maxResponseBytes: maxResponseBytes,
      partSizeBytes: partSizeBytes, transport: transport ?? URLSessionTransport(), userAgent: try Self.userAgent(appInfo),
      logger: level == nil ? nil : (logger ?? StandardErrorLogger()), logLevel: level, onRequest: onRequest)
    assets = Assets(client: core)
    text = Text(client: core)
    folders = Folders(client: core)
    events = Events(client: core)
    cdn = Cdn(client: core)
    lenses = Lenses(client: core)
    uploadTokens = UploadTokens(client: core)
    commenterTokens = CommenterTokens(client: core)
    authors = Authors(client: core)
    projects = Projects(client: core)
    domains = Domains(client: core)
    commentThreads = CommentThreads(client: core)
    comments = Comments(client: core)
    hashLists = HashLists(client: core)
    policies = Policies(client: core)
    uploaders = Uploaders(client: core)
    projectSettings = ProjectSettings(client: core)
    metadataFields = MetadataFields(client: core)
  }

  /// The `User-Agent` this SDK sends: `calmlens-swift/<version> (swift/<version>)`, and your integration.
  static func userAgent(_ appInfo: AppInfo?) throws -> String {
    guard let appInfo else { return ClientCore.baseUserAgent }
    func matches(_ text: String, _ allowed: (UInt32) -> Bool) -> Bool { text.unicodeScalars.allSatisfy { allowed($0.value) } }
    let token: (UInt32) -> Bool = { (0x21...0x7E).contains($0) && $0 != 0x2F && $0 != 0x28 && $0 != 0x29 }
    guard !appInfo.name.isEmpty, matches(appInfo.name, token),
      appInfo.version.map({ !$0.isEmpty && matches($0, { (0x21...0x7E).contains($0) && $0 != 0x28 && $0 != 0x29 }) }) ?? true,
      appInfo.url.map({ matches($0, { (0x20...0x7E).contains($0) && $0 != 0x28 && $0 != 0x29 }) }) ?? true
    else {
      throw CalmLensError.configuration(
        "appInfo needs a name without spaces, slashes or parentheses, a version without spaces or parentheses, and a url without parentheses, in printable ASCII"
      )
    }
    var agent = ClientCore.baseUserAgent + " " + appInfo.name
    if let version = appInfo.version { agent += "/" + version }
    if let url = appInfo.url { agent += " (\(url))" }
    return agent
  }

  static func checkURL(_ value: String, name: String) throws -> String {
    guard let components = URLComponents(string: value), let scheme = components.scheme?.lowercased(), scheme == "http" || scheme == "https",
      let host = components.host, !host.isEmpty, components.user == nil, components.password == nil, components.query == nil,
      components.fragment == nil
    else { throw CalmLensError.configuration("\(name) must be an http(s) URL without credentials, query or fragment") }
    var trimmed = value
    while trimmed.hasSuffix("/") { trimmed.removeLast() }
    return trimmed
  }

  /// Sends a request to any API path with the client's authentication, retries and error mapping,
  /// for endpoints this version has no method for. Reads are retried; writes only with an
  /// ``RequestOptions/idempotencyKey``.
  /// - Parameters:
  ///   - method: `GET`, `POST`, `PUT`, `PATCH` or `DELETE`
  ///   - path: beneath the base URL, such as `/projects/<id>/assets`
  /// - Returns: the JSON body; a 2xx body that isn't JSON is returned as its text, such as `"OK"` from
  ///   `GET /health-check`; nil for an empty body.
  @discardableResult
  public func request(_ method: String, _ path: String, query: [String: String] = [:], body: JSONValue? = nil, headers: [String: String] = [:],
    requestOptions: RequestOptions = .init()) async throws -> JSONValue?
  {
    let verb = method.uppercased()
    guard ["GET", "POST", "PUT", "PATCH", "DELETE"].contains(verb) else {
      throw CalmLensError.argument("method must be GET, POST, PUT, PATCH or DELETE")
    }
    guard path.hasPrefix("/"), !path.hasPrefix("//") else { throw CalmLensError.argument("path must start with / and stay on the API") }
    return try await core.call(nil, requestOptions) { options in
      try await self.core.request(
        verb, path, query: query.sorted { $0.key < $1.key }.map { ($0.key, $0.value) }, body: body.map(RequestBody.json),
        headers: try ClientCore.checkHeaders(headers), requestOptions: options, anyBody: true
      ).value
    }
  }

  /// Creates named lenses (saved transforms), or changes them to these definitions, and returns
  /// them in the given order. Definitions this client already saved are not sent again, and sending
  /// the same definition again returns the lens unchanged. More than 100 new definitions are sent in
  /// consecutive requests; with an idempotency key, request n carries `<key>:chunk-<n>`.
  @discardableResult
  public func ensureLenses(_ options: EnsureLensesOptions, requestOptions: RequestOptions = .init()) async throws -> [Lens] {
    try await core.call("ensureLenses", requestOptions) { options_ in
      try await self.core.ensureLenses(options.lenses.map { try JSONCoding.value(of: $0) }, requestOptions: options_)
    }
  }

  /// Creates or updates one lens; see ``ensureLenses(_:requestOptions:)``.
  @discardableResult
  public func ensureLens(_ lens: LensDefinition, requestOptions: RequestOptions = .init()) async throws -> Lens {
    try await core.call("ensureLens", requestOptions) { options in
      guard let lens = try await self.core.ensureLenses([try JSONCoding.value(of: lens)], requestOptions: options).first else {
        throw CalmLensError(code: CalmLensError.invalidResponse, message: "CalmLens did not return a lens")
      }
      return lens
    }
  }
}

/// Your integration, named in the `User-Agent` as `name/version (url)`.
public struct AppInfo: Sendable {
  public var name: String
  public var version: String?
  public var url: String?

  public init(name: String, version: String? = nil, url: String? = nil) {
    self.name = name
    self.version = version
    self.url = url
  }
}

/// How much the client logs.
public enum LogLevel: String, Sendable {
  /// Each attempt's outcome.
  case info
  /// Each attempt as it starts, too.
  case debug
}

/// Receives the client's log lines. They never hold the API key, bodies, tokens or CDN URLs.
public protocol CalmLensLogger: Sendable {
  func log(_ level: LogLevel, _ message: String)
}

/// Writes log lines to standard error.
public struct StandardErrorLogger: CalmLensLogger {
  public init() {}
  public func log(_ level: LogLevel, _ message: String) {
    FileHandle.standardError.write(Data((message + "\n").utf8))
  }
}

/// One request attempt, as ``CalmLensServerClient``'s `onRequest` hook receives it. Every duration is in milliseconds.
public struct RequestAttempt: Sendable, Equatable {
  /// The method, such as `assets.retrieve`; nil for ``CalmLensServerClient/request(_:_:query:body:headers:requestOptions:)``.
  public let operation: String?
  public let method: String
  /// The API path, without its query; nil for a CDN URL, which may be signed.
  public let path: String?
  /// 1 for the first attempt.
  public let attempt: Int
  /// The wait before the next attempt, when there is one.
  public let delayMs: Int?
  public let status: Int?
  public let requestId: String?
  public let errorCode: String?
  public let durationMs: Double
  /// How long CalmLens spent on it, from the `Server-Timing` header.
  public let serverTiming: ServerTiming?
  /// The milliseconds spent outside CalmLens: network, TLS, sending the body and this machine.
  public let clientOverheadMs: Double?
}

extension CalmLensError {
  static func configuration(_ message: String) -> CalmLensError { CalmLensError(code: CalmLensError.invalidConfig, message: message) }
  static func argument(_ message: String, code: String = CalmLensError.invalidArgument) -> CalmLensError {
    CalmLensError(code: code, message: message)
  }
}
