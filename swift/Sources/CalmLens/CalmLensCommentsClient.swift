import Foundation

/// A comment project's threads for a signed-in or signed-out reader, for apps: the same requests as the
/// comments widget, without an Origin. The project must have native apps on. Readers sign in with a
/// commenter token your server signs (`commenterTokens.sign`); when the project asks for its human
/// check, posting runs ``HumanCheck``, gets a pass and posts again.
public actor CalmLensCommentsClient {
  public static let countsMaxThreads = 50

  public nonisolated let namespace: String?
  public nonisolated let projectId: String
  private let connection: Connection
  private let base: String
  private let humanCheck: (any HumanCheck)?
  private let liveTransport: any CalmLensLiveTransport
  public private(set) var session: String?
  private var humanPass: HumanPass?

  public init(projectId: String, namespace: String? = nil, baseURL: String? = nil, session: String? = nil, humanCheck: (any HumanCheck)? = nil,
    transport: (any CalmLensTransport)? = nil, liveTransport: (any CalmLensLiveTransport)? = nil, timeout: TimeInterval = 30,
    maxRetries: Int = 2, retryBaseDelay: TimeInterval = 0.5) throws
  {
    if projectId.isEmpty { throw CalmLensError.config("projectId is required") }
    self.projectId = projectId
    self.namespace = namespace
    connection = try Connection(baseURL: baseURL, transport: transport, timeout: timeout, maxRetries: maxRetries, retryBaseDelay: retryBaseDelay)
    base = "/comment-projects/" + (try CdnUrls.id(projectId))
    self.session = session
    self.humanCheck = humanCheck
    self.liveTransport = liveTransport ?? URLSessionLiveTransport()
  }

  public var isSignedIn: Bool { session != nil }

  /// Uses a session the app kept, or nil to forget it.
  public func setSession(_ value: String?) {
    session = value
    humanPass = nil
  }

  private var sessionHeaders: [String: String] { session.map { ["Authorization": "Bearer \($0)"] } ?? [:] }

  private static func requireText(_ value: String, _ name: String) throws -> String {
    if value.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { throw CalmLensError.argument("\(name) is required") }
    return value
  }

  private nonisolated func query(_ params: [(String, String)]) -> String {
    var params = params
    if let namespace { params.append(("namespace", namespace)) }
    return params.isEmpty ? "" : "?" + params.map { CdnUrls.encodeComponent($0.0) + "=" + CdnUrls.encodeComponent($0.1) }.joined(separator: "&")
  }

  /// Signs a reader in with a commenter token (`clct_…`) your server signed for its signed-in user.
  @discardableResult
  public func signIn(commenterToken: String) async throws -> CommenterSession {
    let body: JSONValue = ["token": .string(try Self.requireText(commenterToken, "commenterToken"))]
    let signedIn = try CommenterSession(try await connection.json("POST", base + "/sessions/sso", body: body, retryable: false))
    setSession(signedIn.session)
    return signedIn
  }

  /// Signs the reader out: ends every session they hold on the server, then forgets this one.
  public func signOut() async throws {
    guard session != nil else { return }
    defer { setSession(nil) }
    _ = try await connection.json("DELETE", base + "/sessions/current", headers: sessionHeaders, retryable: true)
  }

  /// A page of a thread's comments, or of one comment's replies with `parentId`.
  public func list(thread: String, sort: String? = nil, cursor: String? = nil, parentId: String? = nil) async throws -> CommentPage {
    var params = [("thread", try Self.requireText(thread, "thread"))]
    if let sort { params.append(("sort", sort)) }
    if let cursor { params.append(("cursor", cursor)) }
    if let parentId { params.append(("parentId", parentId)) }
    return try CommentPage(try await connection.json("GET", base + "/comments" + query(params), headers: sessionHeaders, retryable: true))
  }

  /// A thread's live connection's WebSocket URL.
  public nonisolated func liveURL(thread: String) throws -> URL {
    let http = connection.baseURL + base + "/live" + query([("thread", try Self.requireText(thread, "thread"))])
    let socket = (http.hasPrefix("http://") ? "ws://" : "wss://") + http.drop { $0 != ":" }.dropFirst(3)
    guard let url = URL(string: socket) else { throw CalmLensError.argument("Invalid URL: \(socket)") }
    return url
  }

  /// Listens to a thread live: comments as they're published, edited or removed, the comment count
  /// and the thread closing or reopening, as the comments widget shows them. The stream ends, or
  /// throws, when the connection closes; listen again to reconnect. Ending its iteration closes it.
  public nonisolated func live(thread: String) throws -> AsyncThrowingStream<CommentLiveMessage, any Error> {
    let texts = liveTransport.connect(try liveURL(thread: thread), headers: ["User-Agent": Connection.userAgent])
    return AsyncThrowingStream { continuation in
      let reading = Task {
        do {
          for try await text in texts {
            // Messages this version doesn't know are skipped.
            if let message = CommentLiveMessage(json: text) { continuation.yield(message) }
          }
          continuation.finish()
        } catch {
          continuation.finish(throwing: error)
        }
      }
      continuation.onTermination = { _ in reading.cancel() }
    }
  }

  /// Posts a comment, or a reply with `parentId`. Its status is `published`, `limited`, `pending`,
  /// or `removed` when moderation refused it.
  public func post(thread: String, parentId: String? = nil, body: String, attachments: [AppUpload] = []) async throws -> Comment {
    var target: [String: JSONValue] = ["key": .string(try Self.requireText(thread, "thread"))]
    if let namespace { target["namespace"] = .string(namespace) }
    var payload: [String: JSONValue] = ["thread": .object(target)]
    if let parentId { payload["parentId"] = .string(parentId) }
    payload["body"] = .string(try Self.requireText(body, "body"))
    let reader = session
    if !attachments.isEmpty {
      guard attachments.count <= 4, attachments.allSatisfy({
        $0.size <= 50 * 1024 * 1024 && ($0.contentType.hasPrefix("image/") || $0.contentType.hasPrefix("video/"))
      }) else { throw CalmLensError.argument("Invalid comment attachments") }
      let started = try await connection.json("POST", base + "/comment-attachments", headers: sessionHeaders, retryable: false)
      guard let bundle = started["bundleId"]?.string, let uploader = started["uploaderId"]?.string,
        let tokens = started["tokens"]?.array, tokens.count >= attachments.count
      else { throw CalmLensError.argument("Invalid attachment session") }
      for (file, token) in zip(attachments, tokens) {
        guard let value = token.string else { throw CalmLensError.argument("Invalid attachment token") }
        let client = try CalmLensAppClient(uploaderId: uploader, uploadToken: value, baseURL: connection.baseURL,
          humanCheck: humanCheck, transport: connection.transport)
        _ = try await client.create(file)
      }
      guard reader == session else { throw CancellationError() }
      payload["bundleId"] = .string(bundle)
    }
    do {
      return try Comment(try await connection.json("POST", base + "/comments", body: .object(payload), headers: postHeaders, retryable: false))
    } catch let refusal as CalmLensError {
      guard let humanCheck, refusal.code == CalmLensError.humanCheckRequired else { throw refusal }
      let required = HumanCheckRequired(mode: refusal.details["mode"]?.string ?? "invisible", action: refusal.details["action"]?.string ?? "comment-post")
      humanPass = try await HumanPass.exchange(humanCheck, required, refusal: refusal, path: base + "/human-check", headers: sessionHeaders,
        connection: connection)
      return try Comment(try await connection.json("POST", base + "/comments", body: .object(payload), headers: postHeaders, retryable: false))
    }
  }

  private var postHeaders: [String: String] {
    var headers = sessionHeaders
    if let humanPass, humanPass.isValid { headers[HumanPass.header] = humanPass.pass }
    return headers
  }

  private func commentPath(_ commentId: String) throws -> String { base + "/comments/" + (try CdnUrls.id(commentId)) }

  /// Edits the reader's own comment.
  public func edit(commentId: String, body: String) async throws -> Comment {
    let payload: JSONValue = ["body": .string(try Self.requireText(body, "body"))]
    return try Comment(try await connection.json("PATCH", try commentPath(commentId), body: payload, headers: sessionHeaders, retryable: false))
  }

  /// Deletes the reader's own comment.
  public func delete(commentId: String) async throws {
    _ = try await connection.json("DELETE", try commentPath(commentId), headers: sessionHeaders, retryable: true)
  }

  /// Likes or unlikes a comment, returning its likes now.
  public func setLiked(commentId: String, _ liked: Bool) async throws -> Int {
    let data = try await connection.json(liked ? "PUT" : "DELETE", try commentPath(commentId) + "/like", headers: sessionHeaders, retryable: true)
    return Int(data.number("likes") ?? 0)
  }

  /// Asks a moderator to look at a comment.
  public func report(commentId: String, reason: String? = nil) async throws {
    var payload: [String: JSONValue] = [:]
    if let reason, !reason.trimmingCharacters(in: .whitespaces).isEmpty { payload["reason"] = .string(reason) }
    _ = try await connection.json("POST", try commentPath(commentId) + "/reports", body: .object(payload), headers: sessionHeaders, retryable: false)
  }

  /// Comment counts by thread key; threads nobody commented on count 0.
  public func count(threads: [String]) async throws -> [String: Int] {
    var keys: [String] = []
    for key in threads where !keys.contains(key) { keys.append(key) }
    var counts = Dictionary(uniqueKeysWithValues: keys.map { ($0, 0) })
    for start in stride(from: 0, to: keys.count, by: Self.countsMaxThreads) {
      let batch = keys[start..<min(keys.count, start + Self.countsMaxThreads)]
      let data = try await connection.json("GET", base + "/comment-counts" + query(batch.map { ("thread", $0) }), retryable: true)
      for (key, value) in data.object("counts") ?? [:] { counts[key] = value.int ?? 0 }
    }
    return counts
  }

  /// The signed-in reader.
  public func me() async throws -> Commenter { try Commenter(try await connection.json("GET", base + "/me", headers: sessionHeaders, retryable: true)) }

  /// Erases the signed-in reader's comments and profile, and signs them out.
  public func deleteMe() async throws {
    _ = try await connection.json("DELETE", base + "/me", headers: sessionHeaders, retryable: true)
    setSession(nil)
  }
}
