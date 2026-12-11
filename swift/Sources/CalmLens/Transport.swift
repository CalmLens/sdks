import Foundation

/// A request the SDK sends.
public struct HTTPRequest: Sendable {
  public var method: String
  public var url: URL
  public var headers: [String: String]
  public var body: Data?
  public var timeout: TimeInterval

  public init(method: String, url: URL, headers: [String: String], body: Data?, timeout: TimeInterval) {
    self.method = method
    self.url = url
    self.headers = headers
    self.body = body
    self.timeout = timeout
  }

  /// A header's value, by case-insensitive name.
  public func header(_ name: String) -> String? { headers.first { $0.key.caseInsensitiveCompare(name) == .orderedSame }?.value }
}

/// A response to a request.
public struct HTTPResponse: Sendable {
  public var status: Int
  public var headers: [String: String]
  public var body: Data

  public init(status: Int, headers: [String: String] = [:], body: Data = Data()) {
    self.status = status
    self.headers = headers
    self.body = body
  }

  public func header(_ name: String) -> String? { headers.first { $0.key.caseInsensitiveCompare(name) == .orderedSame }?.value }
}

/// Sends the SDK's requests. The default is ``URLSessionTransport``; supply your own to route
/// requests through your app's networking or to test. Throw `URLError` (or any error) when a
/// request can't be sent; return HTTP errors as responses.
public protocol CalmLensTransport: Sendable {
  func send(_ request: HTTPRequest) async throws -> HTTPResponse
}

/// Sends requests with `URLSession`, without following redirects.
public struct URLSessionTransport: CalmLensTransport {
  private let session: URLSession

  public init(session: URLSession = .shared) { self.session = session }

  public func send(_ request: HTTPRequest) async throws -> HTTPResponse {
    var urlRequest = URLRequest(url: request.url, timeoutInterval: request.timeout)
    urlRequest.httpMethod = request.method
    for (name, value) in request.headers { urlRequest.setValue(value, forHTTPHeaderField: name) }
    urlRequest.httpBody = request.body
    let (data, response) = try await session.data(for: urlRequest, delegate: NoRedirects.shared)
    guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
    var headers: [String: String] = [:]
    for (name, value) in http.allHeaderFields { if let name = name as? String { headers[name] = "\(value)" } }
    return HTTPResponse(status: http.statusCode, headers: headers, body: data)
  }
}

private final class NoRedirects: NSObject, URLSessionTaskDelegate, Sendable {
  static let shared = NoRedirects()

  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest) async -> URLRequest?
  { nil }
}
