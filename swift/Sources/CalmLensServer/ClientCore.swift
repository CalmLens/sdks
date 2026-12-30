import Foundation

#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

/// A request body: JSON, or raw bytes the client can send again, or a one-shot stream.
enum RequestBody: Sendable {
  case json(JSONValue)
  case bytes(Data)
  case stream(Data, StreamBox, Data)
  case file(Data, URL, Data)
  case download(URL)

  var replayable: Bool {
    if case .stream = self { return false }
    return true
  }
}

/// The clock and waits of a client: real time unless a test or the mock replaces them.
package struct ClientClock: Sendable {
  /// Seconds on a monotonic clock.
  package var now: @Sendable () -> Double
  /// Milliseconds since the Unix epoch.
  package var epochMilliseconds: @Sendable () -> Int64
  /// Waits between retries and decision checks.
  package var sleep: @Sendable (_ seconds: Double) async throws -> Void
  /// A random number from 0 to 1, for backoff jitter.
  package var random: @Sendable () -> Double

  package init(
    now: @escaping @Sendable () -> Double, epochMilliseconds: @escaping @Sendable () -> Int64,
    sleep: @escaping @Sendable (_ seconds: Double) async throws -> Void, random: @escaping @Sendable () -> Double
  ) {
    self.now = now
    self.epochMilliseconds = epochMilliseconds
    self.sleep = sleep
    self.random = random
  }

  package static let real = ClientClock(
    now: { Double(DispatchTime.now().uptimeNanoseconds) / 1e9 },
    epochMilliseconds: { Int64((Date().timeIntervalSince1970 * 1000).rounded(.down)) },
    sleep: { seconds in if seconds > 0 { try await Task.sleep(nanoseconds: UInt64(seconds * 1e9)) } },
    random: { Double.random(in: 0..<1) })
}

/// Sends the client's requests: authentication, JSON encoding, retries and error mapping. It never
/// shows the API key.
package final class ClientCore: @unchecked Sendable {
  static let baseUserAgent = "calmlens-swift/\(calmLensVersion) (swift/\(swiftVersion))"
  static let clientHeader = "calmlens-swift/\(calmLensVersion)"
  static let swiftVersion: String = {
    #if swift(>=6.2)
      "6.2"
    #elseif swift(>=6.1)
      "6.1"
    #else
      "6.0"
    #endif
  }()

  @TaskLocal package static var operation: String?
  @TaskLocal static var deadline: Double?
  @TaskLocal static var lastResponseSink: LastResponseSink?

  let apiKey: String
  package let projectId: String
  package let baseURL: String
  package let cdnBaseURL: String
  let timeout: TimeInterval
  let uploadTimeout: TimeInterval?
  let maxRetries: Int
  let retryBaseDelay: TimeInterval
  let maxRetryDelay: TimeInterval
  let maxResponseBytes: Int
  let partSizeBytes: Int
  let transport: any CalmLensTransport
  let userAgent: String
  let logger: (any CalmLensLogger)?
  let logLevel: LogLevel?
  let onRequest: (@Sendable (RequestAttempt) -> Void)?

  private let lock = NSLock()
  private var clockValue = ClientClock.real
  private var savedLenses: [(key: String, lens: JSONValue)] = []
  private var interrupted: [String] = []
  private let lensQueue = AsyncLock()

  init(
    apiKey: String, projectId: String, baseURL: String, cdnBaseURL: String, timeout: TimeInterval, uploadTimeout: TimeInterval?,
    maxRetries: Int, retryBaseDelay: TimeInterval, maxRetryDelay: TimeInterval, maxResponseBytes: Int, partSizeBytes: Int,
    transport: any CalmLensTransport, userAgent: String, logger: (any CalmLensLogger)?, logLevel: LogLevel?,
    onRequest: (@Sendable (RequestAttempt) -> Void)?
  ) {
    self.apiKey = apiKey
    self.projectId = projectId
    self.baseURL = baseURL
    self.cdnBaseURL = cdnBaseURL
    self.timeout = timeout
    self.uploadTimeout = uploadTimeout
    self.maxRetries = maxRetries
    self.retryBaseDelay = retryBaseDelay
    self.maxRetryDelay = maxRetryDelay
    self.maxResponseBytes = maxResponseBytes
    self.partSizeBytes = partSizeBytes
    self.transport = transport
    self.userAgent = userAgent
    self.logger = logger
    self.logLevel = logLevel
    self.onRequest = onRequest
  }

  /// The clock the client waits with; the mock and tests replace it so waits take no real time.
  package var clock: ClientClock {
    get { lock.withLock { clockValue } }
    set { lock.withLock { clockValue = newValue } }
  }

  package var signingKey: String { apiKey }

  func projectSegment() throws -> String { try PathSegment.encode(projectId) }

  // MARK: Calls

  /// Runs a public method: names its requests `operation` (unless it runs inside another method) and
  /// applies its deadline, which a call made within another never extends.
  func call<T: Sendable>(_ operation: String?, _ options: RequestOptions, _ body: @Sendable (RequestOptions) async throws -> T) async throws -> T {
    if let deadline = options.deadline, !(deadline.isFinite && deadline > 0) {
      throw CalmLensError.argument("deadline must be a positive number of seconds")
    }
    if let timeout = options.timeout, !(timeout.isFinite && timeout > 0) {
      throw CalmLensError.argument("timeout must be a positive number of seconds")
    }
    if let retries = options.maxRetries, retries < 0 { throw CalmLensError.argument("maxRetries must be 0 or more") }
    let own = options.deadline.map { clock.now() + $0 }
    let deadline = [Self.deadline, own].compactMap { $0 }.min()
    let named = Self.operation == nil && operation != nil ? operation : Self.operation
    do {
      return try await Self.$operation.withValue(named) {
        try await Self.$deadline.withValue(deadline) { try await body(options) }
      }
    } catch let error as CalmLensError {
      throw error
    } catch is CancellationError {
      throw Self.cancelled
    } catch let error as EncodingError {
      throw CalmLensError.argument("Invalid option: \(error)")
    }
  }

  static let cancelled = CalmLensError(code: CalmLensError.cancelled, message: "The call was cancelled")

  /// Sends one generated operation's request: its options split into the query and the JSON body.
  func send<Options: Encodable & Sendable, Result: Decodable & Sendable>(
    _ operation: String, method: String, path: @autoclosure () throws -> String, options: Options, query: Set<String>, body: Bool,
    requestOptions: RequestOptions, as type: Result.Type = Result.self
  ) async throws -> Result {
    let path = try path()
    return try await call(operation, requestOptions) { requestOptions in
      var fields = try JSONCoding.value(of: options).object ?? [:]
      // A move names its folder by path or by ID, not both: the path wins, as in the other SDKs.
      if operation == "assets.move", let folder = fields["folder"], folder != .null { fields["folderId"] = nil }
      var queryItems: [(String, String)] = []
      var bodyFields: [String: JSONValue] = [:]
      for (key, value) in fields.sorted(by: { $0.key < $1.key }) {
        if query.contains(key) {
          if value != .null && value != .array([]) { queryItems.append((key, Self.queryText(value))) }
        } else {
          bodyFields[key] = value
        }
      }
      let (json, data, last) = try await self.request(
        method, path, query: queryItems, body: body ? .json(.object(bodyFields)) : nil, requestOptions: requestOptions)
      return try self.decode(Result.self, json: json, data: data, last: last, operation: operation)
    }
  }

  /// A response body as the result type, with its ``LastResponse``.
  func decode<Result: Decodable>(_ type: Result.Type, json: JSONValue?, data: Data, last: LastResponse, operation: String?) throws -> Result {
    if Result.self == EmptyResponse.self { return try JSONCoding.decode(Result.self, from: Data("{}".utf8)) }
    guard json != nil else {
      throw CalmLensError(code: CalmLensError.invalidResponse, message: "Expected a JSON body", status: last.status, requestId: last.requestId)
    }
    do {
      let result = try JSONDecoder().decode(Result.self, from: data)
      if var model = result as? any CalmLensResult {
        model.lastResponse = last
        return model as! Result
      }
      return result
    } catch {
      throw CalmLensError(
        code: CalmLensError.invalidResponse, message: "Unexpected response\(operation.map { " for \($0)" } ?? ""): \(error)",
        status: last.status, requestId: last.requestId)
    }
  }

  static func queryText(_ value: JSONValue) -> String {
    switch value {
    case .string(let text): text
    case .array(let items): items.map { queryText($0) }.joined(separator: ",")
    default: value.jsonText
    }
  }

  static func checkHeaders(_ headers: [String: String]) throws -> [String: String] {
    let token = CharacterSet(charactersIn: "!#$%&'*+-.^_`|~0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz")
    for (name, value) in headers {
      guard !name.isEmpty, name.unicodeScalars.allSatisfy(token.contains), !value.contains(where: { $0 == "\r" || $0 == "\n" || $0 == "\0" })
      else { throw CalmLensError.argument("Invalid header \(JSONValue.quoted(name)): names are tokens and values are single-line strings") }
    }
    return headers
  }

  static func checkIdempotencyKey(_ key: String) throws -> String {
    let trimmed = key.trimmingCharacters(in: CharacterSet(charactersIn: " \t"))
    guard (1...255).contains(trimmed.utf8.count), trimmed.unicodeScalars.allSatisfy({ (0x20...0x7E).contains($0.value) }),
      key.unicodeScalars.allSatisfy({ (0x20...0x7E).contains($0.value) || $0 == "\t" })
    else {
      throw CalmLensError.argument(
        "An idempotency key must be 1 to 255 printable ASCII characters, such as a UUID.", code: ErrorCodes.idempotencyInvalidKey)
    }
    return key
  }

  // MARK: Requests

  /// Sends an API request and returns the parsed JSON body (nil for an empty 204 or DELETE response).
  /// - Parameters:
  ///   - idempotent: send an `Idempotency-Key` (generated unless the caller gave one), reused across
  ///     retries so the API runs the request at most once.
  ///   - upload: a binary upload, which `uploadTimeout` limits.
  ///   - anyBody: return a 2xx body that isn't JSON as its text instead of failing.
  func request(
    _ method: String, _ path: String, query: [(String, String)] = [], body: RequestBody? = nil, headers: [String: String] = [:],
    requestOptions: RequestOptions, idempotent: Bool = false, upload: Bool = false, anyBody: Bool = false
  ) async throws -> (value: JSONValue?, data: Data, last: LastResponse) {
    var items = query
    for (key, value) in requestOptions.extraQuery.sorted(by: { $0.key < $1.key }) {
      items.removeAll { $0.0 == key }
      items.append((key, value))
    }
    var url = baseURL + path
    if !items.isEmpty { url += "?" + items.map { Self.formEncode($0.0) + "=" + Self.formEncode($0.1) }.joined(separator: "&") }
    var sent = try Self.checkHeaders(requestOptions.headers)
    for (name, value) in headers {
      sent = sent.filter { $0.key.caseInsensitiveCompare(name) != .orderedSame }
      sent[name] = value
    }
    sent = sent.filter { $0.key.caseInsensitiveCompare("Accept") != .orderedSame }
    sent["Accept"] = "application/json"
    var payload = body
    if case .json(let json)? = body, !requestOptions.extraBody.isEmpty, case .object(var fields) = json {
      for (key, value) in requestOptions.extraBody { fields[key] = value }
      payload = .json(.object(fields))
    } else if body == nil, !requestOptions.extraBody.isEmpty {
      payload = .json(.object(requestOptions.extraBody))
    }
    if case .json = payload {
      sent = sent.filter { $0.key.caseInsensitiveCompare("Content-Type") != .orderedSame }
      sent["Content-Type"] = "application/json"
    }
    let key = requestOptions.idempotencyKey ?? (idempotent ? UUID().uuidString.lowercased() : nil)
    if let key {
      sent = sent.filter { $0.key.caseInsensitiveCompare("Idempotency-Key") != .orderedSame }
      sent["Idempotency-Key"] = try Self.checkIdempotencyKey(key)
    }
    let response = try await execute(
      method, url, headers: sent, body: payload, requestOptions: requestOptions, uploadDeadline: upload ? uploadTimeout : nil)
    let last = LastResponse(status: response.status, headers: response.headers, requestId: response.headers["x-request-id"], idempotencyKey: key)
    Self.lastResponseSink?.record(last)
    let data = try read(response)
    if data.isEmpty && (response.status == 204 || method == "DELETE") { return (nil, data, last) }
    if let value = JSONValue.parse(data) {
      if anyBody, !Self.isJSON(response.headers["content-type"]) { return (.string(String(decoding: data, as: UTF8.self)), data, last) }
      return (value, data, last)
    }
    if anyBody { return (data.isEmpty ? nil : .string(String(decoding: data, as: UTF8.self)), data, last) }
    throw CalmLensError(
      code: CalmLensError.invalidResponse, message: "Invalid JSON response (HTTP \(response.status))", status: response.status,
      requestId: last.requestId, headers: response.headers)
  }

  static func isJSON(_ contentType: String?) -> Bool {
    guard let contentType else { return false }
    return contentType.range(of: "^\\s*application/([\\w.-]+\\+)?json\\s*(;|$)", options: [.regularExpression, .caseInsensitive]) != nil
  }

  /// Percent-encodes a query key or value as a form does (a space as `%20`).
  static func formEncode(_ text: String) -> String {
    var out = ""
    for byte in text.utf8 {
      let kept =
        (0x30...0x39).contains(byte) || (0x41...0x5A).contains(byte) || (0x61...0x7A).contains(byte) || "-_.~*".utf8.contains(byte)
      if kept { out.unicodeScalars.append(Unicode.Scalar(byte)) } else { out += String(format: "%%%02X", byte) }
    }
    return out
  }

  /// Reads a CDN URL as a browser would, or with the API key, returning the last response whatever its status.
  package func cdn(_ method: String, _ url: String, headers: [String: String], requestOptions: RequestOptions, authenticate: Bool = true)
    async throws -> HTTPResponse
  {
    try await execute(method, url, headers: headers, body: nil, requestOptions: requestOptions, allowHTTPErrors: true, authenticate: authenticate)
  }

  /// Fetches JSON from the CDN without the API key; an error status raises the error the CDN's body names.
  func cdnJSON(_ url: String) async throws -> JSONValue {
    let response = try await execute("GET", url, headers: ["Accept": "application/json"], body: nil, requestOptions: .init(), authenticate: false)
    let data = try read(response)
    guard let value = JSONValue.parse(data) else {
      throw CalmLensError(code: CalmLensError.invalidResponse, message: "Invalid JSON response (HTTP \(response.status))", status: response.status)
    }
    return value
  }

  package func read(_ response: HTTPResponse) throws -> Data {
    if let declared = response.headers["content-length"].flatMap({ Int($0) }), declared > maxResponseBytes {
      throw tooLarge(response)
    }
    if response.body.count > maxResponseBytes { throw tooLarge(response) }
    return response.body
  }

  private func tooLarge(_ response: HTTPResponse) -> CalmLensError {
    CalmLensError(
      code: CalmLensError.responseTooLarge, message: "Response body exceeds \(maxResponseBytes) bytes", status: response.status,
      requestId: response.headers["x-request-id"], headers: response.headers)
  }

  func headers(_ extra: [String: String], authenticate: Bool) -> [String: String] {
    var headers = extra.filter { !["x-api-key", "user-agent", "x-calmlens-client", "authorization"].contains($0.key.lowercased()) }
    headers["User-Agent"] = userAgent
    headers["X-CalmLens-Client"] = Self.clientHeader
    if authenticate { headers["X-Api-Key"] = apiKey }
    return headers
  }

  // MARK: Attempts

  private struct Attempt {
    var number: Int
    var again: Bool
    var started: Double
    var status: Int?
    var requestId: String?
    var serverTiming: String?
    var error: CalmLensError?
    var deadlineBound = false
  }

  private enum Outcome {
    case done(HTTPResponse)
    case retry(Double)
  }

  /// Sends a request, retrying transport failures, timeouts, 429, 500, 502–504 and
  /// `idempotency/request-in-progress` when it is safe to repeat: reads, and requests with an
  /// `Idempotency-Key` whose body can be sent again. Redirects are never followed.
  func execute(
    _ method: String, _ url: String, headers: [String: String], body: RequestBody?, requestOptions: RequestOptions,
    allowHTTPErrors: Bool = false, uploadDeadline: TimeInterval? = nil, authenticate: Bool = true
  ) async throws -> HTTPResponse {
    guard let target = URL(string: url) else { throw CalmLensError.argument("Invalid URL") }
    let retries = requestOptions.maxRetries ?? maxRetries
    let hasKey = headers.keys.contains { $0.caseInsensitiveCompare("Idempotency-Key") == .orderedSame }
    let retryable = retries > 0 && (method == "GET" || method == "HEAD" || hasKey) && (body?.replayable ?? true)
    let sentHeaders = self.headers(headers, authenticate: authenticate)
    let attemptTimeout = requestOptions.timeout ?? timeout
    var number = 0
    while true {
      try Task.checkCancellation()
      var limit = [attemptTimeout, uploadDeadline].compactMap { $0 }.min()!
      var deadlineBound = false
      if let deadline = Self.deadline {
        let remaining = deadline - clock.now()
        guard remaining > 0 else { throw CalmLensError(code: CalmLensError.timeout, message: "The call's deadline passed") }
        deadlineBound = remaining <= limit
        limit = min(limit, remaining)
      }
      // An attempt the call's deadline cuts short leaves no time for another.
      var attempt = Attempt(number: number, again: retryable && number < retries, started: clock.now())
      attempt.deadlineBound = deadlineBound
      let outcome = try await observedAttempt(
        method, target, headers: sentHeaders, body: body, limit: limit, attempt: &attempt, allowHTTPErrors: allowHTTPErrors,
        authenticate: authenticate)
      switch outcome {
      case .done(let response): return response
      case .retry(let delay): try await clock.sleep(delay)
      }
      number += 1
    }
  }

  private func observedAttempt(
    _ method: String, _ url: URL, headers: [String: String], body: RequestBody?, limit: Double, attempt: inout Attempt,
    allowHTTPErrors: Bool, authenticate: Bool
  ) async throws -> Outcome {
    if logLevel == .debug {
      logger?.log(.debug, "calmlens: sending \(method) \(authenticate ? url.path : "[cdn]") attempt=\(attempt.number + 1)")
    }
    let outcome: Outcome
    do {
      outcome = try await sendAttempt(
        method, url, headers: headers, body: body, limit: limit, attempt: &attempt, allowHTTPErrors: allowHTTPErrors)
    } catch var error as CalmLensError {
      error = observe(method, url, attempt: attempt, delay: nil, error: error, authenticate: authenticate)
      throw error
    }
    if case .retry(let delay) = outcome {
      _ = observe(method, url, attempt: attempt, delay: delay, error: attempt.error, authenticate: authenticate)
    } else {
      _ = observe(method, url, attempt: attempt, delay: nil, error: nil, authenticate: authenticate)
    }
    return outcome
  }

  private func sendAttempt(
    _ method: String, _ url: URL, headers: [String: String], body: RequestBody?, limit: Double, attempt: inout Attempt,
    allowHTTPErrors: Bool
  ) async throws -> Outcome {
    let response: HTTPResponse
    do {
      response = try await within(limit) {
        var request = HTTPRequest(method: method, url: url, headers: headers, body: nil, timeout: limit)
        var stream: UploadStream?
        var destination: URL?
        switch body {
        case .json(let json)?: request.body = json.jsonData
        case .bytes(let bytes)?: request.body = bytes
        case .stream(let head, let box, let tail)?:
          if self.transport is URLSessionTransport {
            stream = try UploadStream(head: head, file: box.take(), tail: tail)
          } else {
            request.body = head + (try box.readAll()) + tail
          }
        case .file(let head, let url, let tail)?:
          guard let source = InputStream(url: url) else { throw URLError(.cannotOpenFile) }
          if self.transport is URLSessionTransport {
            stream = UploadStream(head: head, file: source, tail: tail)
          } else {
            request.body = head + (try StreamBox(source).readAll()) + tail
          }
        case .download(let url)?: destination = url
        case nil: break
        }
        let sent: HTTPResponse
        if let transport = self.transport as? URLSessionTransport {
          #if canImport(Darwin)
            let pipe = try stream.map(UploadPipe.init)
            defer { pipe?.stop() }
            sent = try await transport.send(request, stream: pipe?.input, destination: destination)
            if (200...299).contains(sent.status) { try pipe?.check() }
          #else
            defer { stream?.close() }
            sent = try await transport.send(request, stream: stream, destination: destination)
          #endif
        } else {
          sent = try await self.transport.send(request)
          if let destination, (200...299).contains(sent.status) {
            try sent.body.write(to: destination, options: .withoutOverwriting)
          }
        }
        return HTTPResponse(
          status: sent.status, headers: Dictionary(sent.headers.map { ($0.key.lowercased(), $0.value) }, uniquingKeysWith: { "\($0), \($1)" }),
          body: sent.body)
      }
    } catch let error as CalmLensError {
      let delay = backoff(attempt.number)
      let cutShort = attempt.deadlineBound && error.code == CalmLensError.timeout
      guard attempt.again, error.isRetryable, !cutShort, inTime(delay) else { throw error }
      attempt.error = error
      return .retry(delay)
    }
    attempt.status = response.status
    attempt.requestId = response.headers["x-request-id"]
    attempt.serverTiming = response.headers["server-timing"]
    if (300...399).contains(response.status), response.headers["location"] != nil {
      throw CalmLensError(
        code: CalmLensError.httpError, message: "Unexpected redirect (HTTP \(response.status))", status: response.status,
        requestId: attempt.requestId, headers: response.headers)
    }
    let success = (200...299).contains(response.status)
    if success { return .done(response) }
    if allowHTTPErrors {
      let delay = Self.parseRetryAfter(response.headers["retry-after"], now: clock.epochMilliseconds()) ?? backoff(attempt.number)
      if attempt.again, [429, 500, 502, 503, 504].contains(response.status), delay <= CalmLensServerClient.retryAfterMax, inTime(delay) {
        return .retry(delay)
      }
      return .done(response)
    }
    let error = httpError(response)
    let delay = error.retryAfter ?? backoff(attempt.number)
    guard attempt.again, delay <= CalmLensServerClient.retryAfterMax, error.isRetryable, inTime(delay) else { throw error }
    attempt.error = error
    return .retry(delay)
  }

  /// Runs one attempt within `limit` seconds of real time; a cancelled task fails with `sdk/cancelled`.
  private func within<T: Sendable>(_ limit: Double, _ work: @escaping @Sendable () async throws -> T) async throws -> T {
    let outcome: Result<T, any Error> = await withTaskGroup(of: Result<T, any Error>?.self) { group in
      group.addTask {
        do { return .success(try await work()) } catch { return .failure(error) }
      }
      group.addTask {
        try? await Task.sleep(nanoseconds: UInt64(max(limit, 0) * 1e9))
        return Task.isCancelled ? nil : .failure(CalmLensError(code: CalmLensError.timeout, message: "Request timed out"))
      }
      var first: Result<T, any Error>?
      while first == nil, let next = await group.next() { first = next }
      group.cancelAll()
      return first ?? .failure(CancellationError())
    }
    switch outcome {
    case .success(let value): return value
    case .failure(let error):
      if Task.isCancelled { throw Self.cancelled }
      switch error {
      case let error as CalmLensError: throw error
      case is CancellationError: throw Self.cancelled
      case let error as URLError where error.code == .timedOut: throw CalmLensError(code: CalmLensError.timeout, message: "Request timed out")
      case let error as URLError where error.code == .cancelled: throw Self.cancelled
      default: throw CalmLensError(code: CalmLensError.transportError, message: "Request failed: \(error.localizedDescription)")
      }
    }
  }

  private func inTime(_ delay: Double) -> Bool {
    guard let deadline = Self.deadline else { return true }
    return clock.now() + delay < deadline
  }

  /// Exponential backoff with jitter: half the delay is fixed, the other half random.
  func backoff(_ attempt: Int) -> Double {
    let delay = min(retryBaseDelay * pow(2, Double(attempt)), maxRetryDelay)
    return ((delay / 2 + clock.random() * delay / 2) * 1000).rounded() / 1000
  }

  /// A `Retry-After` header in seconds: whole seconds, or an HTTP date.
  static func parseRetryAfter(_ value: String?, now: Int64) -> Double? {
    guard let text = value?.trimmingCharacters(in: .whitespaces), !text.isEmpty else { return nil }
    if text.allSatisfy(\.isASCII), text.allSatisfy(\.isNumber) { return Double(text) }
    let formatter = DateFormatter()
    formatter.locale = Locale(identifier: "en_US_POSIX")
    formatter.timeZone = TimeZone(identifier: "GMT")
    formatter.dateFormat = "EEE',' dd MMM yyyy HH':'mm':'ss 'GMT'"
    guard let date = formatter.date(from: text) else { return nil }
    return max((date.timeIntervalSince1970 - Double(now) / 1000).rounded(.up), 0)
  }

  /// The error for a non-2xx response: the API's code and details, or `sdk/http-error`.
  func httpError(_ response: HTTPResponse) -> CalmLensError {
    let data: Data
    do { data = try read(response) } catch let error as CalmLensError { return error } catch { data = Data() }
    let retryAfter = Self.parseRetryAfter(response.headers["retry-after"], now: clock.epochMilliseconds())
    guard let body = JSONValue.parse(data)?.object, let code = body["code"]?.string else {
      return CalmLensError(
        code: CalmLensError.httpError, message: "HTTP \(response.status)", status: response.status, requestId: response.headers["x-request-id"],
        retryAfter: retryAfter, headers: response.headers)
    }
    return CalmLensError(
      code: code, message: body["message"]?.string ?? code, status: response.status, details: body["details"]?.object ?? [:],
      requestId: response.headers["x-request-id"] ?? body["requestId"]?.string, traceId: body["traceId"]?.string, retryAfter: retryAfter, headers: response.headers)
  }

  /// Reports one attempt to the hook and the logger, never the API key, bodies or a CDN URL, and gives `error` the attempt's timing.
  private func observe(_ method: String, _ url: URL, attempt: Attempt, delay: Double?, error: CalmLensError?, authenticate: Bool)
    -> CalmLensError
  {
    let durationMs = ((clock.now() - attempt.started) * 1000 * 1000).rounded() / 1000
    var error = error
    let local = error.map { $0.status == nil } ?? false
    let timing = local ? nil : ServerTiming.parse(attempt.serverTiming)
    let overhead = ServerTiming.clientOverheadMs(durationMs: durationMs, timing: timing)
    error?.serverTiming = timing
    error?.clientOverheadMs = overhead
    let event = RequestAttempt(
      operation: Self.operation, method: method, path: authenticate ? url.path : nil, attempt: attempt.number + 1,
      delayMs: delay.map { Int(($0 * 1000).rounded()) }, status: attempt.status ?? error?.status, requestId: attempt.requestId ?? error?.requestId,
      errorCode: error?.code, durationMs: durationMs, serverTiming: timing, clientOverheadMs: overhead)
    onRequest?(event)
    if let logger {
      let outcome = delay.map { "retrying in \($0)s" } ?? (error.map { "failed with \($0.code)" } ?? "done")
      logger.log(
        .info,
        "calmlens: \(event.operation ?? method) \(method) \(event.path ?? "[cdn]") status=\(event.status.map(String.init) ?? "nil") "
          + "attempt=\(event.attempt) duration=\(Int(durationMs.rounded()))ms \(timing?.summary(clientOverheadMs: overhead ?? 0) ?? "")"
          + "request_id=\(event.requestId.map { JSONValue.quoted($0) } ?? "nil") \(outcome)")
    }
    return error ?? CalmLensError(code: "", message: "")
  }

  // MARK: Lenses

  /// Resolves lens definitions, sending only those this client hasn't saved, at most 100 a request, in order.
  func ensureLenses(_ lenses: [JSONValue], requestOptions: RequestOptions) async throws -> [Lens] {
    if lenses.isEmpty || lenses.contains(where: { ($0["identifier"]?.string ?? "").isEmpty }) {
      throw CalmLensError.argument("At least one lens with an identifier is required")
    }
    return try await lensQueue.run {
      let keys = lenses.map(Self.lensKey)
      var missing: [(String, JSONValue)] = []
      for (key, lens) in zip(keys, lenses) where self.savedLens(key) == nil && !missing.contains(where: { $0.0 == key }) {
        missing.append((key, lens))
      }
      let size = CalmLensServerClient.ensureLensesMaxPerRequest
      let split = missing.count > size
      if split, let key = requestOptions.idempotencyKey, key.count > CalmLensServerClient.Assets.maxSplitIdempotencyKeyLength {
        throw CalmLensError.argument(
          "idempotencyKey can have at most \(CalmLensServerClient.Assets.maxSplitIdempotencyKeyLength) characters for lenses sent in several requests")
      }
      var number = 1
      for start in stride(from: 0, to: missing.count, by: size) {
        let chunk = Array(missing[start..<min(start + size, missing.count)])
        var options = requestOptions
        if split, let key = requestOptions.idempotencyKey { options.idempotencyKey = "\(key):chunk-\(number)" }
        let (json, _, _) = try await self.request(
          "PUT", "/projects/\(try self.projectSegment())/lenses", body: .json(["lenses": .array(chunk.map(\.1))]), requestOptions: options)
        let returned = json?["lenses"]?.array ?? json?.array ?? []
        guard returned.count == chunk.count,
          zip(returned, chunk).allSatisfy({ $0["identifier"] != nil && $0["identifier"] == $1.1["identifier"] })
        else { throw CalmLensError(code: CalmLensError.invalidResponse, message: "Unexpected lens response") }
        for ((key, _), lens) in zip(chunk, returned) { self.saveLens(key, lens) }
        number += 1
      }
      return try keys.map { key in
        guard let lens = self.savedLens(key) else {
          throw CalmLensError(code: CalmLensError.invalidResponse, message: "CalmLens did not return a lens")
        }
        do { return try JSONCoding.decode(Lens.self, from: lens) } catch {
          throw CalmLensError(code: CalmLensError.invalidResponse, message: "Unexpected lens response: \(error)")
        }
      }
    }
  }

  /// The fields that identify a lens definition, as canonical JSON: an unset description or transform
  /// is the same definition as an explicit null, and an unset `active` as `true`. An unset
  /// `renderOnUpload` keeps the lens's setting, so it isn't the same definition as `false`.
  static func lensKey(_ lens: JSONValue) -> String {
    let fields: [String: JSONValue] = [
      "identifier": lens["identifier"] ?? .null, "name": lens["name"] ?? .null, "description": lens["description"] ?? .null,
      "type": lens["type"] ?? .null, "transform": lens["transform"] ?? .null, "active": lens["active"] ?? .bool(true),
      "renderOnUpload": lens["renderOnUpload"] ?? .null,
    ]
    return JSONValue.object(fields).jsonText
  }

  private func savedLens(_ key: String) -> JSONValue? { lock.withLock { savedLenses.first { $0.key == key }?.lens } }

  private func saveLens(_ key: String, _ lens: JSONValue) {
    lock.withLock {
      savedLenses.removeAll { $0.lens["identifier"] == lens["identifier"] }
      savedLenses.append((key, lens))
    }
  }

  /// Drops the saved definitions the predicate selects, so ensureLenses sends them again.
  func forgetLenses(_ selected: (JSONValue) -> Bool) {
    lock.withLock { savedLenses.removeAll { selected($0.lens) } }
  }

  // MARK: Interrupted uploads

  /// Runs an upload in parts under `key`, passing whether an earlier upload under it was interrupted.
  /// The key is remembered unless the upload finishes, so a later call first asks which parts the API has.
  func trackUpload<T: Sendable>(_ key: String, _ body: (Bool) async throws -> T) async throws -> T {
    let interrupted = lock.withLock { self.interrupted.contains(key) }
    do {
      let result = try await body(interrupted)
      lock.withLock { self.interrupted.removeAll { $0 == key } }
      return result
    } catch {
      lock.withLock {
        self.interrupted.removeAll { $0 == key }
        self.interrupted.append(key)
        if self.interrupted.count > 1000 { self.interrupted.removeFirst(self.interrupted.count - 1000) }
      }
      throw error
    }
  }
}

/// Receives the ``LastResponse`` of each request a call sends.
final class LastResponseSink: @unchecked Sendable {
  private let lock = NSLock()
  private var value: LastResponse?
  func record(_ last: LastResponse) { lock.withLock { value = last } }
  var last: LastResponse? { lock.withLock { value } }
}

/// Runs async work one at a time, in order.
final class AsyncLock: @unchecked Sendable {
  private let lock = NSLock()
  private var busy = false
  private var waiting: [CheckedContinuation<Void, Never>] = []

  func run<T: Sendable>(_ work: () async throws -> T) async throws -> T {
    await acquire()
    defer { release() }
    return try await work()
  }

  private func acquire() async {
    await withCheckedContinuation { (continuation: CheckedContinuation<Void, Never>) in
      lock.lock()
      if busy {
        waiting.append(continuation)
        lock.unlock()
      } else {
        busy = true
        lock.unlock()
        continuation.resume()
      }
    }
  }

  private func release() {
    lock.lock()
    if waiting.isEmpty {
      busy = false
      lock.unlock()
    } else {
      let next = waiting.removeFirst()
      lock.unlock()
      next.resume()
    }
  }
}

/// API path segments.
enum PathSegment {
  /// An identifier as one percent-encoded path segment; empty, `.` and `..` are refused.
  static func encode(_ value: String) throws -> String {
    if value.isEmpty { throw CalmLensError.argument("Identifier is required") }
    if value == "." || value == ".." { throw CalmLensError.argument("Identifier cannot be \".\" or \"..\"") }
    return CdnUrls.encodeComponent(value)
  }
}
