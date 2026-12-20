import Foundation

/// A discussion project's threads for a signed-in or signed-out reader, for apps: the same requests as the
/// comments widget, without an Origin. The project must have native apps on. Readers sign in with a
/// client token your server signs (`clientTokens.sign`); when the project asks for its human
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
    base = "/discussions/" + (try CdnUrls.id(projectId))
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

  /// Signs a reader in with a client token (`clct_…`) with `author` capability your server signed.
  @discardableResult
  public func signIn(token: String) async throws -> AuthorSession {
    let body: JSONValue = ["token": .string(try Self.requireText(token, "token"))]
    let signedIn = try AuthorSession(try await connection.json("POST", base + "/sessions/sso", body: body, retryable: false))
    setSession(signedIn.session)
    return signedIn
  }

  /// Signs the reader out: ends every session they hold on the server, then forgets this one.
  public func signOut() async throws {
    guard session != nil else { return }
    defer { setSession(nil) }
    _ = try await connection.json("DELETE", base + "/sessions/current", headers: sessionHeaders, retryable: true)
  }

  /// A page of a thread's posts, or of one post's replies with `parentId`.
  public func list(thread: String, sort: String? = nil, cursor: String? = nil, parentId: String? = nil, rating: Int? = nil,
    withMedia: Bool = false, verified: Bool = false) async throws -> CommentPage
  {
    var params = [("thread", try Self.requireText(thread, "thread"))]
    if let sort { params.append(("sort", sort)) }
    if let cursor { params.append(("cursor", cursor)) }
    if let parentId { params.append(("parentId", parentId)) }
    if let rating {
      guard (1...5).contains(rating) else { throw CalmLensError.argument("rating must be between 1 and 5") }
      params.append(("rating", String(rating)))
    }
    if withMedia { params.append(("withMedia", "true")) }
    if verified { params.append(("verified", "true")) }
    return try CommentPage(try await connection.json("GET", base + "/posts" + query(params), headers: sessionHeaders, retryable: true))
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

  /// Posts a comment or review, or a reply with `parentId`. Its status is `published`, `limited`, `pending`,
  /// or `removed` when moderation refused it.
  public func post(thread: String, parentId: String? = nil, body: String, reviewTitle: String? = nil, rating: Int? = nil,
    attachments: [AppUpload] = [], url: String? = nil, title: String? = nil) async throws -> Comment
  {
    var target: [String: JSONValue] = ["key": .string(try Self.requireText(thread, "thread"))]
    if let namespace { target["namespace"] = .string(namespace) }
    if let url { target["url"] = .string(url) }
    if let title { target["title"] = .string(title) }
    var payload: [String: JSONValue] = ["thread": .object(target)]
    if let parentId { payload["parentId"] = .string(parentId) }
    if let reviewTitle {
      let trimmed = reviewTitle.trimmingCharacters(in: .whitespacesAndNewlines)
      if !trimmed.isEmpty { payload["title"] = .string(trimmed) }
    }
    if let rating {
      guard (1...5).contains(rating) else { throw CalmLensError.argument("rating must be between 1 and 5") }
      payload["rating"] = .number(Double(rating))
    }
    payload["body"] = .string(try Self.requireText(body, "body"))
    let reader = session
    if !attachments.isEmpty {
      guard attachments.count <= 4, attachments.allSatisfy({
        $0.size <= 50 * 1024 * 1024 && ($0.contentType.hasPrefix("image/") || $0.contentType.hasPrefix("video/"))
      }) else { throw CalmLensError.argument("Invalid post attachments") }
      let started = try await connection.json("POST", base + "/post-attachments", headers: sessionHeaders, retryable: false)
      guard let bundle = started["bundleId"]?.string, let uploader = started["uploaderId"]?.string,
        let tokens = started["tokens"]?.array, tokens.count >= attachments.count
      else { throw CalmLensError.argument("Invalid attachment session") }
      for (file, token) in zip(attachments, tokens) {
        guard let value = token.string else { throw CalmLensError.argument("Invalid attachment token") }
        let client = try CalmLensAppClient(uploaderId: uploader, token: value, projectId: projectId, baseURL: connection.baseURL,
          humanCheck: humanCheck, transport: connection.transport)
        _ = try await client.create(file)
      }
      guard reader == session else { throw CancellationError() }
      payload["bundleId"] = .string(bundle)
    }
    do {
      return try Comment(try await connection.json("POST", base + "/posts", body: .object(payload), headers: postHeaders, retryable: false))
    } catch let refusal as CalmLensError {
      guard let humanCheck, refusal.code == CalmLensError.humanCheckRequired else { throw refusal }
      let project = refusal.details["projectId"]?.string ?? projectId
      let action = refusal.details["action"]?.string ?? "discussion-post"
      let required = HumanCheckRequired(
        mode: refusal.details["mode"]?.string ?? "invisible", action: action, projectId: project)
      let path = "/projects/\(try CdnUrls.id(project))/human-check"
      humanPass = try await HumanPass.exchange(humanCheck, required, refusal: refusal, path: path, body: ["action": .string(action)],
        headers: sessionHeaders, connection: connection)
      return try Comment(try await connection.json("POST", base + "/posts", body: .object(payload), headers: postHeaders, retryable: false))
    }
  }

  private var postHeaders: [String: String] {
    var headers = sessionHeaders
    if let humanPass, humanPass.isValid { headers[HumanPass.header] = humanPass.pass }
    return headers
  }

  private func postPath(_ postId: String) throws -> String { base + "/posts/" + (try CdnUrls.id(postId)) }

  /// Edits the reader's own post or review. Only the fields provided are sent.
  public func edit(postId: String, body: String? = nil, reviewTitle: String? = nil, rating: Int? = nil) async throws -> Comment {
    var payload: [String: JSONValue] = [:]
    if let body { payload["body"] = .string(try Self.requireText(body, "body")) }
    if let reviewTitle {
      let trimmed = reviewTitle.trimmingCharacters(in: .whitespacesAndNewlines)
      payload["title"] = trimmed.isEmpty ? .null : .string(trimmed)
    }
    if let rating {
      guard (1...5).contains(rating) else { throw CalmLensError.argument("rating must be between 1 and 5") }
      payload["rating"] = .number(Double(rating))
    }
    if payload.isEmpty { throw CalmLensError.argument("At least one field to update is required") }
    return try Comment(try await connection.json("PATCH", try postPath(postId), body: .object(payload), headers: sessionHeaders, retryable: false))
  }

  /// Deletes the reader's own post.
  public func delete(postId: String) async throws {
    _ = try await connection.json("DELETE", try postPath(postId), headers: sessionHeaders, retryable: true)
  }

  /// Likes or unlikes a post, returning its likes now.
  public func setLiked(postId: String, _ liked: Bool) async throws -> Int {
    let data = try await connection.json(liked ? "PUT" : "DELETE", try postPath(postId) + "/like", headers: sessionHeaders, retryable: true)
    return Int(data.number("likes") ?? 0)
  }

  /// Asks a moderator to look at a post.
  public func report(postId: String, reason: String? = nil) async throws {
    var payload: [String: JSONValue] = [:]
    if let reason, !reason.trimmingCharacters(in: .whitespaces).isEmpty { payload["reason"] = .string(reason) }
    _ = try await connection.json("POST", try postPath(postId) + "/reports", body: .object(payload), headers: sessionHeaders, retryable: false)
  }

  /// Post counts by thread key; threads nobody posted on count 0.
  public func count(threads: [String]) async throws -> [String: Int] {
    var keys: [String] = []
    for key in threads where !keys.contains(key) { keys.append(key) }
    var counts = Dictionary(uniqueKeysWithValues: keys.map { ($0, 0) })
    for start in stride(from: 0, to: keys.count, by: Self.countsMaxThreads) {
      let batch = keys[start..<min(keys.count, start + Self.countsMaxThreads)]
      let data = try await connection.json("GET", base + "/post-counts" + query(batch.map { ("thread", $0) }), retryable: true)
      for (key, value) in data.object("counts") ?? [:] { counts[key] = value.int ?? 0 }
    }
    return counts
  }

  /// Rating summaries by thread key; threads without ratings return `.empty`.
  public func reviewSummaries(threads: [String]) async throws -> [String: RatingSummary] {
    var keys: [String] = []
    for key in threads where !keys.contains(key) { keys.append(key) }
    var summaries = Dictionary(uniqueKeysWithValues: keys.map { ($0, RatingSummary.empty) })
    for start in stride(from: 0, to: keys.count, by: Self.countsMaxThreads) {
      let batch = keys[start..<min(keys.count, start + Self.countsMaxThreads)]
      var params = batch.map { ("thread", $0) }
      params.append(("ratings", "true"))
      let data = try await connection.json("GET", base + "/post-counts" + query(params), retryable: true)
      for (key, value) in data.object("ratings") ?? [:] { summaries[key] = RatingSummary(value.object) }
    }
    return summaries
  }

  /// The signed-in reader.
  public func me() async throws -> DiscussionAuthor { try DiscussionAuthor(try await connection.json("GET", base + "/me", headers: sessionHeaders, retryable: true)) }

  /// Erases the signed-in reader's comments and profile, and signs them out.
  public func deleteMe() async throws {
    _ = try await connection.json("DELETE", base + "/me", headers: sessionHeaders, retryable: true)
    setSession(nil)
  }
}
