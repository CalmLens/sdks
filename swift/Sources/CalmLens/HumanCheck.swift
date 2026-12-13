import Foundation

/// What the API asked for when it refused a request with `human-check/required`.
public struct HumanCheckRequired: Sendable, Equatable {
  /// `invisible`, `interaction-only` or `always`.
  public let mode: String
  /// What the token is for: `upload`, `comment-post` or `comment-sign-in`.
  public let action: String

  public init(mode: String, action: String) {
    self.mode = mode
    self.action = action
  }
}

/// Runs CalmLens's human check and returns its token, for sites and uploaders whose human check is
/// on. `CalmLensUI` shows it in a web view; return `""` when no check is needed (local development).
public protocol HumanCheck: Sendable {
  func run(_ required: HumanCheckRequired) async throws -> String
}

/// A human check from a closure.
public struct HumanCheckClosure: HumanCheck {
  private let body: @Sendable (HumanCheckRequired) async throws -> String

  public init(_ body: @escaping @Sendable (HumanCheckRequired) async throws -> String) { self.body = body }

  public func run(_ required: HumanCheckRequired) async throws -> String { try await body(required) }
}

/// A pass the API gave for a human check, sent with later requests until it expires.
struct HumanPass: Sendable {
  let pass: String
  let expiresAt: Double

  var isValid: Bool { expiresAt > Date().timeIntervalSince1970 * 1000 }

  static let header = "x-calmlens-human-pass"
  static let turnstileHeader = "x-turnstile-token"

  /// Runs the check and exchanges its token for a pass at `path`.
  static func exchange(_ check: any HumanCheck, _ required: HumanCheckRequired, refusal: CalmLensError, path: String,
    headers: [String: String], connection: Connection) async throws -> HumanPass
  {
    let token: String
    do {
      token = try await check.run(required)
    } catch let error as CalmLensError {
      throw error
    } catch {
      throw CalmLensError(code: CalmLensError.humanCheckRequired, message: "The human check didn't finish", status: refusal.status,
        details: refusal.details, requestId: refusal.requestId, traceId: refusal.traceId)
    }
    var sent = headers
    if !token.isEmpty { sent[turnstileHeader] = token }
    let data = try await connection.json("POST", path, headers: sent, retryable: false)
    return HumanPass(pass: try data.requiredString("pass"), expiresAt: data.number("expiresAt") ?? 0)
  }
}
