import Foundation

/// Every failure the SDK reports, whether the API refused a request or it never completed. Branch on
/// `code`, such as `human-check/required`, `comment/rate-limited` or `sdk/transport-error`; `status`
/// is the HTTP status when there was a response.
public struct CalmLensError: Error, Sendable, Equatable, CustomStringConvertible {
  public let code: String
  public let message: String
  public let status: Int?
  public let details: [String: JSONValue]
  public let requestId: String?
  /// How long the API asked to wait before trying again, when it said.
  public let retryAfter: TimeInterval?

  public init(code: String, message: String, status: Int? = nil, details: [String: JSONValue] = [:], requestId: String? = nil,
    retryAfter: TimeInterval? = nil)
  {
    self.code = code
    self.message = message
    self.status = status
    self.details = details
    self.requestId = requestId
    self.retryAfter = retryAfter
  }

  public var description: String { "\(code): \(message)" + (status.map { " (HTTP \($0))" } ?? "") }

  public static let transportError = "sdk/transport-error"
  public static let timeout = "sdk/timeout"
  public static let cancelled = "sdk/cancelled"
  public static let invalidResponse = "sdk/invalid-response"
  public static let invalidArgument = "sdk/invalid-argument"
  public static let invalidConfig = "sdk/invalid-config"
  public static let httpError = "sdk/http-error"
  public static let humanCheckRequired = "human-check/required"
  public static let humanCheckFailed = "turnstile/failed"
  public static let commenterRestricted = "commenter/restricted"
  public static let signedURLExpired = "signed-url/expired"
  public static let ageConfirmationRequired = "viewer/age-confirmation-required"

  static func argument(_ message: String) -> CalmLensError { CalmLensError(code: invalidArgument, message: message) }
  static func config(_ message: String) -> CalmLensError { CalmLensError(code: invalidConfig, message: message) }
  static func invalidResponse(_ message: String, status: Int? = nil) -> CalmLensError {
    CalmLensError(code: invalidResponse, message: message, status: status)
  }
}
