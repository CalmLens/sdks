import Foundation
#if canImport(FoundationNetworking)
  import FoundationNetworking
#endif

/// A request the SDK sends.
public struct HTTPRequest: Sendable {
  public var method: String
  public var url: URL
  public var headers: [String: String]
  public var body: Data?
  public var timeout: TimeInterval
  public var onUploadProgress: (@Sendable (_ bytesSent: Int64, _ totalBytesExpected: Int64) -> Void)?

  public init(method: String, url: URL, headers: [String: String], body: Data?, timeout: TimeInterval,
    onUploadProgress: (@Sendable (_ bytesSent: Int64, _ totalBytesExpected: Int64) -> Void)? = nil)
  {
    self.method = method
    self.url = url
    self.headers = headers
    self.body = body
    self.timeout = timeout
    self.onUploadProgress = onUploadProgress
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

  #if canImport(FoundationNetworking)
    /// On Linux, redirects are refused by the session's own delegate, so the default session is one of the SDK's.
    public init(session: URLSession? = nil) { self.session = session ?? URLSessionTransport.noRedirects }

    private static let noRedirects = URLSession(configuration: .default, delegate: NoRedirects.shared, delegateQueue: nil)
  #else
    public init(session: URLSession = .shared) { self.session = session }
  #endif

  public func send(_ request: HTTPRequest) async throws -> HTTPResponse {
    try await send(request, stream: nil, destination: nil)
  }

  package func send(_ request: HTTPRequest, stream: InputStream?, destination: URL?) async throws -> HTTPResponse {
    var urlRequest = URLRequest(url: request.url, timeoutInterval: request.timeout)
    urlRequest.httpMethod = request.method
    for (name, value) in request.headers { urlRequest.setValue(value, forHTTPHeaderField: name) }
    urlRequest.httpBody = request.body
    if let stream { urlRequest.httpBodyStream = stream }
    let data: Data
    let response: URLResponse
    if let destination {
      #if canImport(FoundationNetworking)
        let (temporary, downloaded) = try await session.download(for: urlRequest)
      #else
        let (temporary, downloaded) = try await session.download(for: urlRequest, delegate: NoRedirects.shared)
      #endif
      defer { try? FileManager.default.removeItem(at: temporary) }
      try Task.checkCancellation()
      if let http = downloaded as? HTTPURLResponse, (200...299).contains(http.statusCode) {
        try FileManager.default.moveItem(at: temporary, to: destination)
      }
      response = downloaded
      data = Data()
    } else {
      (data, response) = try await self.data(for: urlRequest, body: request.body, onUploadProgress: request.onUploadProgress)
    }
    guard let http = response as? HTTPURLResponse else { throw URLError(.badServerResponse) }
    var headers: [String: String] = [:]
    for (name, value) in http.allHeaderFields { if let name = name as? String { headers[name] = "\(value)" } }
    return HTTPResponse(status: http.statusCode, headers: headers, body: data)
  }

  private func data(for request: URLRequest, body: Data?, onUploadProgress: (@Sendable (Int64, Int64) -> Void)?)
    async throws -> (Data, URLResponse)
  {
    #if canImport(FoundationNetworking)
      let box = TaskBox()
      return try await withTaskCancellationHandler {
        try await withCheckedThrowingContinuation { continuation in
          let task = session.dataTask(with: request) { data, response, error in
            if let error {
              continuation.resume(throwing: error)
            } else if let response {
              continuation.resume(returning: (data ?? Data(), response))
            } else {
              continuation.resume(throwing: URLError(.badServerResponse))
            }
          }
          box.set(task)
          task.resume()
        }
      } onCancel: {
        box.cancel()
      }
    #else
      if let onUploadProgress {
        let delegate = UploadProgressDelegate(onUploadProgress: onUploadProgress)
        if let body {
          var uploadRequest = request
          uploadRequest.httpBody = nil
          return try await session.upload(for: uploadRequest, from: body, delegate: delegate)
        }
        return try await session.data(for: request, delegate: delegate)
      }
      return try await session.data(for: request, delegate: NoRedirects.shared)
    #endif
  }
}

#if canImport(FoundationNetworking)
  /// The data task of a request, so cancelling the request's task cancels it.
  private final class TaskBox: @unchecked Sendable {
    private let lock = NSLock()
    private var task: URLSessionTask?
    private var cancelled = false

    func set(_ task: URLSessionTask) {
      lock.lock()
      self.task = task
      let cancel = cancelled
      lock.unlock()
      if cancel { task.cancel() }
    }

    func cancel() {
      lock.lock()
      cancelled = true
      let task = self.task
      lock.unlock()
      task?.cancel()
    }
  }
#endif

private final class NoRedirects: NSObject, URLSessionTaskDelegate, Sendable {
  static let shared = NoRedirects()

  #if canImport(FoundationNetworking)
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
      newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void)
    { completionHandler(nil) }
  #else
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
      newRequest request: URLRequest) async -> URLRequest?
    { nil }
  #endif
}

#if !canImport(FoundationNetworking)
  private final class UploadProgressDelegate: NSObject, URLSessionTaskDelegate, Sendable {
    private let onUploadProgress: @Sendable (Int64, Int64) -> Void

    init(onUploadProgress: @escaping @Sendable (Int64, Int64) -> Void) {
      self.onUploadProgress = onUploadProgress
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64,
      totalBytesSent: Int64, totalBytesExpectedToSend: Int64)
    {
      onUploadProgress(totalBytesSent, totalBytesExpectedToSend)
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
      newRequest request: URLRequest) async -> URLRequest?
    { nil }
  }
#endif

/// Opens a thread's live connection, a WebSocket. The default is ``URLSessionLiveTransport``;
/// supply your own to route it through your app's networking or to test.
public protocol CalmLensLiveTransport: Sendable {
  /// Connects to `url` and yields each text message it receives. The stream finishes, or throws,
  /// when the connection closes; ending its iteration closes the connection.
  func connect(_ url: URL, headers: [String: String]) -> AsyncThrowingStream<String, any Error>
}

/// Opens live connections with `URLSessionWebSocketTask`.
public struct URLSessionLiveTransport: CalmLensLiveTransport {
  private let session: URLSession

  public init(session: URLSession = .shared) { self.session = session }

  public func connect(_ url: URL, headers: [String: String]) -> AsyncThrowingStream<String, any Error> {
    var request = URLRequest(url: url)
    for (name, value) in headers { request.setValue(value, forHTTPHeaderField: name) }
    let task = session.webSocketTask(with: request)
    return AsyncThrowingStream { continuation in
      let receiving = Task {
        do {
          while !Task.isCancelled {
            switch try await task.receive() {
            case .string(let text): continuation.yield(text)
            case .data(let data): continuation.yield(String(decoding: data, as: UTF8.self))
            @unknown default: break
            }
          }
          continuation.finish()
        } catch {
          continuation.finish(throwing: error)
        }
      }
      continuation.onTermination = { _ in
        receiving.cancel()
        task.cancel(with: .goingAway, reason: nil)
      }
      task.resume()
    }
  }
}
