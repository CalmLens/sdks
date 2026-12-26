import Foundation

/// Every failure the SDK reports, whether the API refused a request or it never completed. Branch on
/// `code`, such as `asset/not-found`, `human-check/required` or `sdk/transport-error`, or on ``kind``;
/// `status` is the HTTP status when there was a response.
public struct CalmLensError: Error, Sendable, Equatable, CustomStringConvertible {
  public let code: String
  public let message: String
  public let status: Int?
  public var details: [String: JSONValue]
  public let requestId: String?
  public let traceId: String?
  /// How long the API asked to wait before trying again, in seconds, when it said.
  public let retryAfter: TimeInterval?
  /// The response's headers, lower-cased, when there was a response.
  public var headers: [String: String]
  /// How long CalmLens spent on the failed attempt, from its `Server-Timing` header.
  public var serverTiming: ServerTiming?
  /// The attempt's milliseconds spent outside CalmLens (network, TLS, this machine), with ``serverTiming``.
  public var clientOverheadMs: Double?

  public init(code: String, message: String, status: Int? = nil, details: [String: JSONValue] = [:], requestId: String? = nil, traceId: String? = nil,
    retryAfter: TimeInterval? = nil, headers: [String: String] = [:])
  {
    self.code = code
    self.message = message
    self.status = status
    self.details = details
    self.requestId = requestId
    self.traceId = traceId
    self.retryAfter = retryAfter
    self.headers = headers
  }

  public var description: String { "\(code): \(message)" + (status.map { " (HTTP \($0))" } ?? "") }

  /// The kind of failure, which code and status decide (see ``Kind``).
  public var kind: Kind { Kind.of(code: code, status: status) }

  /// Whether sending the request again may succeed: connection failures, timeouts,
  /// `idempotency/request-in-progress` and the statuses 429, 500, 502, 503 and 504.
  public var isRetryable: Bool {
    [CalmLensError.transportError, CalmLensError.timeout, "idempotency/request-in-progress"].contains(code)
      || status.map { [429, 500, 502, 503, 504].contains($0) } == true
  }

  /// Whether the API found nothing: HTTP 404 or a `*/not-found` code.
  public var isNotFound: Bool { status == 404 || code.hasSuffix("/not-found") }

  public static let transportError = "sdk/transport-error"
  public static let timeout = "sdk/timeout"
  public static let cancelled = "sdk/cancelled"
  public static let invalidResponse = "sdk/invalid-response"
  public static let responseTooLarge = "sdk/response-too-large"
  public static let invalidArgument = "sdk/invalid-argument"
  public static let invalidConfig = "sdk/invalid-config"
  public static let httpError = "sdk/http-error"
  /// A background upload's connection ended after the file was sent, and its client token expired
  /// before CalmLens could be asked whether the file arrived.
  public static let uploadOutcomeUnknown = "sdk/upload-outcome-unknown"
  public static let invalidWebhookSignature = "sdk/invalid-webhook-signature"
  public static let invalidWebhookPayload = "sdk/invalid-webhook-payload"
  public static let humanCheckRequired = "human-check/required"
  public static let humanCheckFailed = "turnstile/failed"
  public static let authorRestricted = "author/restricted"
  public static let signedURLExpired = "signed-url/expired"
  public static let ageConfirmationRequired = "viewer/age-confirmation-required"

  static func argument(_ message: String) -> CalmLensError { CalmLensError(code: invalidArgument, message: message) }
  static func config(_ message: String) -> CalmLensError { CalmLensError(code: invalidConfig, message: message) }
  static func invalidResponse(_ message: String, status: Int? = nil) -> CalmLensError {
    CalmLensError(code: invalidResponse, message: message, status: status)
  }

  /// A kind of failure. Each kind but ``error`` has a parent: an error of a kind is also of its parent
  /// (``isKind(_:)``), so `.api` matches every refusal and `.invalidArgument` a configuration error.
  public enum Kind: String, Sendable, CaseIterable {
    /// Every error the SDK raises.
    case error
    /// The API, or a proxy in front of it, answered with a non-2xx status.
    case api
    case badRequest = "bad-request"
    case authentication
    case permissionDenied = "permission-denied"
    case notFound = "not-found"
    case conflict
    case payloadTooLarge = "payload-too-large"
    case unprocessableEntity = "unprocessable-entity"
    case rateLimit = "rate-limit"
    case server
    /// The request couldn't reach CalmLens or its connection failed.
    case connection
    /// A request timed out, or a wait's deadline passed.
    case timeout
    /// The caller cancelled the call (its task).
    case cancelled
    /// The SDK refused the call's arguments before sending anything.
    case invalidArgument = "invalid-argument"
    /// The client's settings are missing or malformed.
    case configuration
    /// The response wasn't what the API sends.
    case invalidResponse = "invalid-response"
    /// A webhook delivery didn't verify, or isn't an event.
    case webhookVerification = "webhook-verification"

    /// The kind this one is a narrower case of; nil for ``error``.
    public var parent: Kind? {
      switch self {
      case .error: nil
      case .badRequest, .authentication, .permissionDenied, .notFound, .conflict, .payloadTooLarge, .unprocessableEntity, .rateLimit,
        .server:
        .api
      case .configuration: .invalidArgument
      default: .error
      }
    }

    /// Whether this kind is `kind` or a narrower case of it.
    public func isKind(_ kind: Kind) -> Bool {
      var current: Kind? = self
      while let checked = current {
        if checked == kind { return true }
        current = checked.parent
      }
      return false
    }

    static func of(code: String, status: Int?) -> Kind {
      switch code {
      case CalmLensError.timeout: return .timeout
      case CalmLensError.transportError, CalmLensError.uploadOutcomeUnknown: return .connection
      case CalmLensError.cancelled: return .cancelled
      case CalmLensError.invalidResponse, CalmLensError.responseTooLarge: return .invalidResponse
      case CalmLensError.invalidWebhookSignature, CalmLensError.invalidWebhookPayload: return .webhookVerification
      case CalmLensError.invalidConfig, "sdk/no-fetch": return .configuration
      case CalmLensError.httpError: return status.map(Kind.of(status:)) ?? .api
      default: return status.map(Kind.of(status:)) ?? .invalidArgument
      }
    }

    static func of(status: Int) -> Kind {
      switch status {
      case 400: .badRequest
      case 401: .authentication
      case 403: .permissionDenied
      case 404: .notFound
      case 409: .conflict
      case 413: .payloadTooLarge
      case 422: .unprocessableEntity
      case 429: .rateLimit
      case 500...599: .server
      default: .api
      }
    }
  }

  /// Whether the error is of `kind`, or of a narrower kind beneath it.
  public func isKind(_ kind: Kind) -> Bool { self.kind.isKind(kind) }
}

/// How long CalmLens spent on a request, from its `Server-Timing` header.
public struct ServerTiming: Sendable, Equatable, Hashable {
  /// Milliseconds from receiving the request to answering it.
  public let totalMs: Double
  /// The named phases of the request, in milliseconds.
  public let phases: [String: Double]
  /// Whether the request started a new instance.
  public let cold: Bool

  public init(totalMs: Double, phases: [String: Double], cold: Bool) {
    self.totalMs = totalMs
    self.phases = phases
    self.cold = cold
  }

  /// Reads a `Server-Timing` header; nil without a `total` metric.
  public static func parse(_ header: String?) -> ServerTiming? {
    guard let header else { return nil }
    var metrics: [String: Double?] = [:]
    var order: [String] = []
    for metric in split(header, ",") {
      let parts = split(metric, ";").map(trim)
      let name = parts[0]
      if name.isEmpty || metrics.keys.contains(name) { continue }
      metrics[name] = duration(Array(parts.dropFirst()))
      order.append(name)
    }
    guard let total = metrics["total"] ?? nil else { return nil }
    var phases: [String: Double] = [:]
    for name in order where name != "total" && name != "cold" {
      if let ms = metrics[name] ?? nil { phases[name] = ms }
    }
    return ServerTiming(totalMs: total, phases: phases, cold: metrics.keys.contains("cold"))
  }

  /// The milliseconds of an attempt spent outside CalmLens: its duration less the server's total, at least 0.
  public static func clientOverheadMs(durationMs: Double, timing: ServerTiming?) -> Double? {
    timing.map { max(durationMs - $0.totalMs, 0) }
  }

  /// A short summary for log lines: the server's total and largest phases, and the client's time.
  public func summary(clientOverheadMs: Double) -> String {
    let largest = phases.sorted { $0.value > $1.value || ($0.value == $1.value && $0.key < $1.key) }.prefix(3)
      .map { "\($0.key) \(Int($0.value.rounded()))" }
    let breakdown = largest.isEmpty ? "" : " (\(largest.joined(separator: ", ")))"
    return "server=\(Int(totalMs.rounded()))ms\(breakdown) client=\(Int(clientOverheadMs.rounded()))ms " + (cold ? "cold=true " : "")
  }

  private static func split(_ value: String, _ separator: Character) -> [String] {
    var parts: [String] = []
    var current = ""
    var quoted = false
    var escaped = false
    for character in value {
      if escaped {
        escaped = false
      } else if quoted && character == "\\" {
        escaped = true
      } else if character == "\"" {
        quoted.toggle()
      } else if character == separator && !quoted {
        parts.append(current)
        current = ""
        continue
      }
      current.append(character)
    }
    parts.append(current)
    return parts
  }

  private static func duration(_ params: [String]) -> Double? {
    var seen: Set<String> = []
    for param in params {
      let pieces = param.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
      let key = trim(String(pieces[0])).lowercased()
      if seen.contains(key) { continue }
      seen.insert(key)
      let raw = pieces.count > 1 ? trim(String(pieces[1])) : ""
      if key == "dur", raw.range(of: "^[0-9]+(\\.[0-9]+)?$", options: .regularExpression) != nil { return Double(raw) }
    }
    return nil
  }

  private static func trim(_ text: String) -> String {
    var scalars = Substring(text)
    while let first = scalars.first, first == " " || first == "\t" { scalars.removeFirst() }
    while let last = scalars.last, last == " " || last == "\t" { scalars.removeLast() }
    return String(scalars)
  }
}
