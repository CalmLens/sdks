import Foundation

/// What the API asked for when it refused a request with `human-check/required`.
public struct HumanCheckRequired: Sendable, Equatable {
  /// `invisible`, `interaction-only` or `always`.
  public let mode: String
  /// What the token is for: `upload`, `discussion-post` or `comment-sign-in`.
  public let action: String
  /// The project ID from the refusal details, when provided.
  public let projectId: String?

  public init(mode: String, action: String, projectId: String? = nil) {
    self.mode = mode
    self.action = action
    self.projectId = projectId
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
    body: JSONValue? = nil, headers: [String: String], connection: Connection) async throws -> HumanPass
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
    let data = try await connection.json("POST", path, body: body, headers: sent, retryable: false)
    return HumanPass(pass: try data.requiredString("pass"), expiresAt: data.number("expiresAt") ?? 0)
  }
}

/// Client token decoding and `tokenURL` fetch helpers shared across the app clients and SwiftUI views.
package enum ClientTokenCodec {
  package static func decodeClaims(_ token: String?) -> [String: JSONValue]? {
    guard let token, token.hasPrefix("clct_") else { return nil }
    let rest = token.dropFirst("clct_".count)
    guard let dot = rest.firstIndex(of: ".") else { return nil }
    var base64 = String(rest[..<dot]).replacingOccurrences(of: "-", with: "+").replacingOccurrences(of: "_", with: "/")
    base64 += String(repeating: "=", count: (4 - base64.count % 4) % 4)
    guard let data = Data(base64Encoded: base64) else { return nil }
    return JSONValue.parse(data)?.object
  }

  package static func projectId(from token: String?) -> String? {
    decodeClaims(token)?["p"]?.string
  }

  /// Whether the token was signed to skip the project's human check, for automated tests.
  package static func skipsHumanCheck(_ token: String?) -> Bool {
    decodeClaims(token)?["h"]?.bool == true
  }

  package static func rootFolderId(from token: String?) -> String? {
    decodeClaims(token)?["r"]?["f"]?.string
  }

  static func fetchOptionalToken(from tokenURL: String, body: JSONValue, connection: Connection) async throws -> String? {
    let urlString = try Connection.trimBase(tokenURL, name: "tokenURL")
    guard let target = URL(string: urlString) else {
      throw CalmLensError.config("tokenURL must be an absolute http(s) URL")
    }
    let response: HTTPResponse
    do {
      response = try await connection.transport.send(HTTPRequest(
        method: "POST", url: target,
        headers: ["Content-Type": "application/json", "Accept": "application/json", "User-Agent": Connection.userAgent],
        body: body.jsonData, timeout: connection.timeout))
    } catch is CancellationError {
      throw CalmLensError(code: CalmLensError.cancelled, message: "The request was cancelled")
    } catch {
      throw CalmLensError(code: CalmLensError.transportError, message: "Could not reach tokenURL: \(error.localizedDescription)")
    }
    let parsed = JSONValue.parse(response.body)?.object
    guard (200..<300).contains(response.status) else {
      let code = parsed?.string("code") ?? "client-token/refused"
      throw CalmLensError(
        code: code, message: "Your token endpoint answered \(response.status) without a token", status: response.status)
    }
    return parsed?.string("token").flatMap { $0.isEmpty ? nil : $0 }
  }

  static func fetchRequiredToken(from tokenURL: String, body: JSONValue, connection: Connection) async throws -> String {
    guard let token = try await fetchOptionalToken(from: tokenURL, body: body, connection: connection) else {
      throw CalmLensError(code: "client-token/refused", message: "Your token endpoint answered without a token")
    }
    return token
  }

  package static func fetchToken(from tokenURL: String, body: JSONValue, timeout: TimeInterval = 30,
    transport: (any CalmLensTransport)? = nil) async throws -> String?
  {
    let connection = try Connection(baseURL: nil, transport: transport, timeout: timeout, maxRetries: 0, retryBaseDelay: 0)
    return try await fetchOptionalToken(from: tokenURL, body: body, connection: connection)
  }
}
