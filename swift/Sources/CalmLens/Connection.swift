import Foundation

/// Sends JSON requests to one base URL, retrying network failures, 429s and 5xx responses when the
/// request may be repeated, and maps refusals to ``CalmLensError``.
struct Connection: Sendable {
  static let defaultBaseURL = "https://api.calmlens.com/v1"
  static let userAgent = "calmlens-app-swift/\(calmLensVersion)"
  static let maxResponseBytes = 16 * 1024 * 1024

  let baseURL: String
  let transport: any CalmLensTransport
  let timeout: TimeInterval
  let maxRetries: Int
  let retryBaseDelay: TimeInterval

  init(baseURL: String?, transport: (any CalmLensTransport)?, timeout: TimeInterval, maxRetries: Int, retryBaseDelay: TimeInterval) throws {
    self.baseURL = try Connection.trimBase(baseURL ?? Connection.defaultBaseURL, name: "baseURL")
    self.transport = transport ?? URLSessionTransport()
    self.timeout = timeout
    self.maxRetries = maxRetries
    self.retryBaseDelay = retryBaseDelay
  }

  static func trimBase(_ url: String, name: String) throws -> String {
    var trimmed = url
    while trimmed.hasSuffix("/") { trimmed.removeLast() }
    guard let parsed = URL(string: trimmed), let scheme = parsed.scheme, scheme == "https" || scheme == "http", parsed.host != nil else {
      throw CalmLensError.config("\(name) must be an absolute http(s) URL")
    }
    return trimmed
  }

  func json(_ method: String, _ path: String, body: JSONValue? = nil, headers: [String: String] = [:], retryable: Bool,
    onUploadProgress: (@Sendable (_ bytesSent: Int64, _ totalBytesExpected: Int64) -> Void)? = nil)
    async throws -> [String: JSONValue]
  {
    var sent = headers
    var data: Data?
    if let body {
      sent["Content-Type"] = "application/json"
      data = body.jsonData
    }
    return try await send(method, baseURL + path, headers: sent, body: data, retryable: retryable, onUploadProgress: onUploadProgress)
  }

  func send(_ method: String, _ url: String, headers: [String: String], body: Data?, retryable: Bool, timeout: TimeInterval? = nil,
    onUploadProgress: (@Sendable (_ bytesSent: Int64, _ totalBytesExpected: Int64) -> Void)? = nil)
    async throws -> [String: JSONValue]
  {
    guard let target = URL(string: url) else { throw CalmLensError.argument("Invalid URL: \(url)") }
    var sent = headers
    if sent.keys.first(where: { $0.caseInsensitiveCompare("Accept") == .orderedSame }) == nil { sent["Accept"] = "application/json" }
    sent["User-Agent"] = Connection.userAgent
    var attempt = 0
    while true {
      let bodyLength = Int64(body?.count ?? 0)
      let attemptTracker: AttemptUploadTracker?
      let progressHandler: (@Sendable (Int64, Int64) -> Void)?
      if let onUploadProgress {
        onUploadProgress(0, bodyLength)
        let tracker = AttemptUploadTracker(expected: bodyLength, callback: onUploadProgress)
        attemptTracker = tracker
        progressHandler = { bytesSent, totalExpected in
          tracker.report(bytesSent: bytesSent, totalExpected: totalExpected)
        }
      } else {
        attemptTracker = nil
        progressHandler = nil
      }
      let request = HTTPRequest(
        method: method,
        url: target,
        headers: sent,
        body: body,
        timeout: timeout ?? self.timeout,
        onUploadProgress: progressHandler
      )
      let response: HTTPResponse
      do {
        try Task.checkCancellation()
        response = try await transport.send(request)
      } catch is CancellationError {
        throw CalmLensError(code: CalmLensError.cancelled, message: "The request was cancelled")
      } catch let error as CalmLensError {
        throw error
      } catch {
        let timedOut = (error as? URLError)?.code == .timedOut
        if (error as? URLError)?.code == .cancelled { throw CalmLensError(code: CalmLensError.cancelled, message: "The request was cancelled") }
        if retryable && attempt < maxRetries {
          try await pause(attempt, retryAfter: nil)
          attempt += 1
          continue
        }
        if timedOut { throw CalmLensError(code: CalmLensError.timeout, message: "The request timed out") }
        throw CalmLensError(code: CalmLensError.transportError, message: "The request could not be sent: \(error.localizedDescription)")
      }
      if response.body.count > Connection.maxResponseBytes {
        throw CalmLensError(code: CalmLensError.transportError, message: "The response is too large", status: response.status)
      }
      if (200..<300).contains(response.status) {
        attemptTracker?.completeIfNeeded()
        return try Connection.parseObject(response)
      }
      let retryAfter = response.header("Retry-After").flatMap(TimeInterval.init)
      if retryable && attempt < maxRetries && (response.status == 429 || response.status >= 500) {
        try await pause(attempt, retryAfter: retryAfter)
        attempt += 1
        continue
      }
      throw Connection.refusal(response, retryAfter: retryAfter)
    }
  }

  private func pause(_ attempt: Int, retryAfter: TimeInterval?) async throws {
    let base = min(8, retryBaseDelay * pow(2, Double(min(attempt, 5))))
    let delay = retryAfter ?? (base / 2 + Double.random(in: 0...(base / 2)))
    if delay > 0 { try await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000)) }
  }

  static func parseObject(_ response: HTTPResponse) throws -> [String: JSONValue] {
    if response.body.isEmpty || String(decoding: response.body, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      return [:]
    }
    guard let object = JSONValue.parse(response.body)?.object else {
      throw CalmLensError.invalidResponse("The API returned no JSON object", status: response.status)
    }
    return object
  }

  /// An API refusal: its body's code, message and details, else `sdk/http-error`.
  static func refusal(_ response: HTTPResponse, retryAfter: TimeInterval?) -> CalmLensError {
    let error = JSONValue.parse(response.body)?.object ?? [:]
    return CalmLensError(
      code: error.string("code") ?? CalmLensError.httpError,
      message: error.string("message") ?? "HTTP \(response.status)",
      status: response.status,
      details: error.object("details") ?? [:],
      requestId: error.string("requestId") ?? response.header("X-Request-Id"), traceId: error.string("traceId"),
      retryAfter: retryAfter)
  }

  static func newIdempotencyKey() -> String { UUID().uuidString.lowercased() }
}

private final class AttemptUploadTracker: @unchecked Sendable {
  private let lock = NSLock()
  private let fallbackExpected: Int64
  private let callback: @Sendable (Int64, Int64) -> Void
  private var reported = false
  private var lastSent: Int64 = 0
  private var lastExpected: Int64

  init(expected: Int64, callback: @escaping @Sendable (Int64, Int64) -> Void) {
    self.fallbackExpected = expected
    self.lastExpected = expected
    self.callback = callback
  }

  func report(bytesSent: Int64, totalExpected: Int64) {
    let expected = totalExpected > 0 ? totalExpected : fallbackExpected
    let clampedSent = max(0, expected > 0 ? min(bytesSent, expected) : bytesSent)
    lock.withLock {
      reported = true
      lastSent = clampedSent
      lastExpected = expected
    }
    callback(clampedSent, expected)
  }

  func completeIfNeeded() {
    let shouldEmit = lock.withLock { !reported || lastSent < lastExpected }
    if shouldEmit {
      callback(fallbackExpected, fallbackExpected)
    }
  }
}
