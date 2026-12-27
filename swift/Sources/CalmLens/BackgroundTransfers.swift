#if canImport(Darwin)
  import Foundation

  /// How a file's transfer ended.
  struct TransferResult: Sendable {
    /// The API's response, or nil when the transfer ended without one.
    var response: HTTPResponse?
    /// Why there is no response.
    var failure: URLError.Code?
    /// Whether an attempt sent the whole body and got no answer, so the API may have acted on it. The
    /// system repeats a background transfer by itself, so this can be true beside a `response`.
    var unanswered = false
  }

  enum TransferEvent: Sendable {
    case progress(label: String, sent: Int64, expected: Int64)
    case finished(label: String, TransferResult)
    /// The system woke the app for the session's events and has delivered all of them.
    case delivered
  }

  /// Sends files while the app may not be running. The app's own is ``BackgroundSession``; a
  /// background `URLSession` ignores custom `URLProtocol`s, so tests replace this instead.
  protocol BackgroundTransfers: Sendable {
    /// Every event, in order. Read once.
    var events: AsyncStream<TransferEvent> { get }
    /// Sends the file at `body`, no earlier than `notBefore`. `label` names the transfer in its events
    /// and outlives the app's process.
    func start(_ request: URLRequest, body: URL, label: String, notBefore: Date?)
    func cancel(_ label: String) async
    /// The labels of the transfers the system still holds, from this launch and earlier ones.
    func active() async -> Set<String>
  }

  /// A background `URLSession`, which carries on in a system process while the app is suspended or
  /// after the system ends it.
  final class BackgroundSession: NSObject, BackgroundTransfers, URLSessionDataDelegate, @unchecked Sendable {
    let events: AsyncStream<TransferEvent>
    private let continuation: AsyncStream<TransferEvent>.Continuation
    private let lock = NSLock()
    private var bodies: [Int: Data] = [:]
    private var unanswered: Set<Int> = []
    private var session: URLSession!

    init(identifier: String, discretionary: Bool) {
      (events, continuation) = AsyncStream.makeStream()
      super.init()
      let configuration = URLSessionConfiguration.background(withIdentifier: identifier)
      configuration.isDiscretionary = discretionary
      configuration.sessionSendsLaunchEvents = true
      configuration.httpShouldSetCookies = false
      configuration.urlCache = nil
      // As long as the API keeps a request's idempotency key.
      configuration.timeoutIntervalForResource = 86_400
      let queue = OperationQueue()
      queue.maxConcurrentOperationCount = 1
      session = URLSession(configuration: configuration, delegate: self, delegateQueue: queue)
    }

    func start(_ request: URLRequest, body: URL, label: String, notBefore: Date?) {
      let task = session.uploadTask(with: request, fromFile: body)
      task.taskDescription = label
      task.earliestBeginDate = notBefore
      task.resume()
    }

    func cancel(_ label: String) async {
      for task in await session.allTasks where task.taskDescription == label { task.cancel() }
    }

    func active() async -> Set<String> { Set(await session.allTasks.compactMap(\.taskDescription)) }

    func urlSession(_ session: URLSession, task: URLSessionTask, didSendBodyData bytesSent: Int64, totalBytesSent: Int64,
      totalBytesExpectedToSend: Int64)
    {
      guard let label = task.taskDescription else { return }
      continuation.yield(.progress(label: label, sent: totalBytesSent, expected: totalBytesExpectedToSend))
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
      lock.withLock {
        // An answer past the limit isn't the API's; what is kept of it no longer parses.
        if bodies[dataTask.taskIdentifier, default: Data()].count <= Connection.maxResponseBytes {
          bodies[dataTask.taskIdentifier, default: Data()].append(data)
        }
      }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didFinishCollecting metrics: URLSessionTaskMetrics) {
      // The system leaves out some tries' end date, though it counts the whole body as sent.
      let expected = task.countOfBytesExpectedToSend
      let sentWithoutAnswer = metrics.transactionMetrics.contains {
        $0.response == nil && ($0.requestEndDate != nil || (expected > 0 && $0.countOfRequestBodyBytesSent >= expected))
      }
      if sentWithoutAnswer { lock.withLock { _ = unanswered.insert(task.taskIdentifier) } }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?) {
      let (body, sentWithoutAnswer) = lock.withLock {
        (bodies.removeValue(forKey: task.taskIdentifier) ?? Data(), unanswered.remove(task.taskIdentifier) != nil)
      }
      guard let label = task.taskDescription else { return }
      var result = TransferResult(unanswered: sentWithoutAnswer)
      if let error {
        result.failure = (error as? URLError)?.code ?? .unknown
        let expected = task.countOfBytesExpectedToSend
        if expected > 0, task.countOfBytesSent >= expected { result.unanswered = true }
      } else if let http = task.response as? HTTPURLResponse {
        var headers: [String: String] = [:]
        for (name, value) in http.allHeaderFields { if let name = name as? String { headers[name] = "\(value)" } }
        result.response = HTTPResponse(status: http.statusCode, headers: headers, body: body)
      } else {
        result.failure = .badServerResponse
      }
      continuation.yield(.finished(label: label, result))
    }

    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) { continuation.yield(.delivered) }
  }
#endif
