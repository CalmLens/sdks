import Foundation

/// Uploads files through an uploader and builds public CDN URLs, for apps. It never holds an API
/// key: uploads use a client token (`clct_…`) your server signs (`clientTokens.sign`) when the
/// uploader needs one. When the uploader's site asks for its human check, the client runs
/// ``HumanCheck``, gets a pass and sends the upload again. Files larger than the part size go in
/// parts.
public actor CalmLensAppClient {
  public static let minPartSizeBytes = 5 * 1024 * 1024
  /// Files larger than this go in parts unless `partSizeBytes` says otherwise: 8 MiB, below the
  /// API's 10 MiB limit for an image sent in one request.
  public static let defaultPartSizeBytes = 8 * 1024 * 1024

  public nonisolated let uploaderId: String
  public nonisolated let projectId: String?
  public nonisolated let cdnBaseURL: String
  let connection: Connection
  private let uploadTimeout: TimeInterval
  private let partSizeBytes: Int
  private let humanCheck: (any HumanCheck)?
  private let staticToken: String?
  private let tokens: (@Sendable () async throws -> String)?
  private let tokenURL: String?
  /// The token each upload started with, for its parts and status checks.
  private var uploadTokens: [String: String] = [:]

  /// - Parameters:
  ///   - uploaderId: the uploader
  ///   - token: a client token (`clct_…`) your server signed for this reader, when the uploader needs one
  ///   - getToken: fetches a new client token from your server for each upload, instead of `token`
  ///   - tokenURL: an endpoint on your server that answers a `POST` of `{ name, type, size }` with `{ token }`
  ///   - projectId: the project whose theme ``getTheme`` reads and whose public asset URLs ``getAssetURL`` builds
  ///   - baseURL: the API, `https://api.calmlens.com/v1` by default
  ///   - cdnBaseURL: the CDN, `https://cdn.calmlens.com/v1` by default
  ///   - humanCheck: runs the uploader's human check when its site asks for one
  ///   - transport: sends the requests; `URLSession` by default
  ///   - timeout: how long a request that carries no file may go without progress, in seconds
  ///   - uploadTimeout: how long a file's request may go without progress, in seconds, before it's sent
  ///     again: an upload that stalls ends, and a slow one that keeps moving doesn't
  public init(uploaderId: String, token: String? = nil, getToken: (@Sendable () async throws -> String)? = nil,
    tokenURL: String? = nil, projectId: String? = nil, baseURL: String? = nil, cdnBaseURL: String? = nil,
    humanCheck: (any HumanCheck)? = nil, transport: (any CalmLensTransport)? = nil, timeout: TimeInterval = 30,
    uploadTimeout: TimeInterval = 300, maxRetries: Int = 2, partSizeBytes: Int = CalmLensAppClient.defaultPartSizeBytes,
    retryBaseDelay: TimeInterval = 0.5) throws
  {
    if uploaderId.trimmingCharacters(in: .whitespaces).isEmpty { throw CalmLensError.config("uploaderId is required") }
    if partSizeBytes < CalmLensAppClient.minPartSizeBytes { throw CalmLensError.config("partSizeBytes must be at least 5 MiB") }
    self.uploaderId = uploaderId
    self.projectId = projectId
    self.cdnBaseURL = try Connection.trimBase(cdnBaseURL ?? "https://cdn.calmlens.com/v1", name: "cdnBaseURL")
    connection = try Connection(baseURL: baseURL, transport: transport, timeout: timeout, maxRetries: maxRetries, retryBaseDelay: retryBaseDelay)
    self.uploadTimeout = uploadTimeout
    self.partSizeBytes = partSizeBytes
    self.humanCheck = humanCheck
    self.staticToken = token
    self.tokenURL = try tokenURL.map { try Connection.trimBase($0, name: "tokenURL") }
    if let token {
      tokens = { token }
    } else {
      tokens = getToken
    }
  }

  nonisolated var uploadsPath: String { "/uploaders/\(CdnUrls.encodeComponent(uploaderId))/assets" }

  private nonisolated func resolvedProjectId(_ override: String? = nil) -> String? {
    override ?? projectId ?? ClientTokenCodec.projectId(from: staticToken)
  }

  /// The theme of the project, so the app's upload views can look like the site.
  public func getTheme() async throws -> CalmLensTheme {
    guard let resolved = resolvedProjectId() else {
      throw CalmLensError.config("projectId (or a static clct_ token) is required to read the project theme")
    }
    let data = try await connection.json("GET", "/projects/\(try CdnUrls.id(resolved))/theme", retryable: true)
    return CalmLensTheme(data.object("theme"))
  }

  /// Uploads a file and returns without waiting for its moderation decision.
  public func create(_ upload: AppUpload, onProgress: (@Sendable (_ bytesSent: Int64, _ totalBytes: Int64) -> Void)? = nil)
    async throws -> UploadedAsset
  {
    try await submit(upload, wait: false, onProgress: onProgress)
  }

  /// Uploads a file and waits for its moderation decision.
  public func classify(_ upload: AppUpload, onProgress: (@Sendable (_ bytesSent: Int64, _ totalBytes: Int64) -> Void)? = nil)
    async throws -> UploadedAsset
  {
    try await submit(upload, wait: true, onProgress: onProgress)
  }

  /// Checks an upload this client made. `decision` is set when the uploader reveals decisions.
  public func retrieve(_ assetId: String) async throws -> UploadedAsset {
    let path = uploadsPath + "/" + (try CdnUrls.id(assetId))
    return try UploadedAsset(try await connection.json("GET", path, headers: auth(uploadTokens[assetId]), retryable: true))
  }

  /// Builds a public asset's CDN URL without a request: the URL of its `resource` (`rendered`
  /// unless one is given), with a lens or transform and the viewer's claims. Private assets need a
  /// URL your server signs.
  public nonisolated func getAssetURL(assetId: String? = nil, externalId: String? = nil, projectId: String? = nil,
    resource: String = "rendered", lens: String? = nil, transform: CdnTransform? = nil, viewerClaims: ViewerClaims? = nil) throws -> String
  {
    guard let project = resolvedProjectId(projectId) else { throw CalmLensError.argument("Pass projectId, here or to the client") }
    let base = cdnBaseURL + "/assets/" + (try CdnUrls.id(project)) + "/" + (try CdnUrls.assetSegment(assetId: assetId, externalId: externalId))
    return try CdnUrls.appendAssetLocation(base, resource: resource, lens: lens, transform: transform, viewerClaims: viewerClaims)
  }

  // MARK: Uploads

  func newToken(for upload: AppUpload) async throws -> String? {
    if let tokens {
      let token: String
      do {
        token = try await tokens()
      } catch let error as CalmLensError {
        throw error
      } catch {
        throw CalmLensError(code: CalmLensError.invalidConfig, message: "The client token couldn't be fetched: \(error)")
      }
      if token.trimmingCharacters(in: .whitespaces).isEmpty { throw CalmLensError.config("The client token provider returned no token") }
      return token
    }
    if let tokenURL {
      return try await ClientTokenCodec.fetchRequiredToken(
        from: tokenURL,
        body: ["name": .string(upload.name), "type": .string(upload.contentType), "size": .number(Double(upload.size))],
        connection: connection)
    }
    return nil
  }

  private func auth(_ token: String?) -> [String: String] { token.map { ["Authorization": "Bearer \($0)"] } ?? [:] }

  /// A start the site's human check may refuse: runs the check, gets a pass and sends it once more.
  private func withHumanPass(_ start: ([String: String]) async throws -> [String: JSONValue]) async throws -> [String: JSONValue] {
    do {
      return try await start(await humanPassHeaders())
    } catch let refusal as CalmLensError {
      try await passHumanCheck(refusal)
      return try await start(await humanPassHeaders())
    }
  }

  private nonisolated var humanPassKey: String { connection.baseURL + " " + uploaderId }

  /// The header of the uploader's human pass, while one lasts.
  nonisolated func humanPassHeaders() async -> [String: String] { await HumanPasses.shared.headers(humanPassKey) }

  /// Runs the human check a request was refused for and keeps its pass; throws `refusal` when that
  /// isn't why it was refused, or the client has no check to run.
  func passHumanCheck(_ refusal: CalmLensError) async throws {
    guard let humanCheck, refusal.code == CalmLensError.humanCheckRequired else { throw refusal }
    guard let project = resolvedProjectId(refusal.details["projectId"]?.string), !project.isEmpty else {
      throw CalmLensError.config("projectId is required to exchange a human check pass")
    }
    let action = refusal.details["action"]?.string ?? "upload"
    let required = HumanCheckRequired(
      mode: refusal.details["mode"]?.string ?? "invisible", action: action, projectId: project)
    let path = "/projects/\(try CdnUrls.id(project))/human-check"
    let connection = self.connection
    // One check at a time per uploader: uploads refused together share its pass.
    try await HumanPasses.shared.ensure(humanPassKey) {
      try await HumanPass.exchange(
        humanCheck, required, refusal: refusal, path: path, body: ["action": .string(action)], headers: [:], connection: connection)
    }
  }

  /// Runs the uploader's human check before an upload that couldn't show it once the app is in the
  /// background. A check whose mode can't be read is left for the upload's own request to ask for.
  func passHumanCheckAhead() async throws {
    guard humanCheck != nil, await humanPassHeaders().isEmpty else { return }
    let path = "/uploaders/\(CdnUrls.encodeComponent(uploaderId))/theme"
    guard let theme = try? await connection.json("GET", path, retryable: true),
      let mode = theme.string("humanCheck"), mode != "off"
    else { return }
    try await passHumanCheck(
      CalmLensError(code: CalmLensError.humanCheckRequired, message: "The uploader's site asks for its human check",
        details: ["mode": .string(mode), "action": "upload", "projectId": theme["projectId"] ?? .null]))
  }

  /// Keeps the token an upload started with, so ``retrieve(_:)`` can check it.
  func keepToken(_ token: String?, for assetId: String) {
    if let token { uploadTokens[assetId] = token }
  }

  private func submit(_ upload: AppUpload, wait: Bool, onProgress: (@Sendable (_ bytesSent: Int64, _ totalBytes: Int64) -> Void)?)
    async throws -> UploadedAsset
  {
    let token = try await newToken(for: upload)
    // A start the human check refused is sent again as a new request, with a new key, unless the
    // caller chose the key.
    let newKey = { upload.idempotencyKey ?? Connection.newIdempotencyKey() }
    let auth = auth(token)
    let totalBytes = Int64(upload.size)
    let reporter = onProgress.map { UploadProgressReporter(totalBytes: totalBytes, onProgress: $0) }
    let uploaded: UploadedAsset
    if case .text(let text) = upload.content {
      let body: JSONValue = ["name": .string(upload.name), "content": ["plainText": .string(text), "type": "text/plain"]]
      uploaded = try UploadedAsset(
        try await withHumanPass { pass in
          var headers = auth.merging(pass) { $1 }
          headers["Idempotency-Key"] = newKey()
          return try await connection.json("POST", uploadsPath + "?wait=\(wait)", body: body, headers: headers, retryable: true,
            onUploadProgress: reporter?.partHandler(baseOffset: 0, partPayloadBytes: totalBytes))
        })
    } else if upload.size > partSizeBytes {
      uploaded = try await submitInParts(upload, wait: wait, newKey: newKey, auth: auth, token: token, reporter: reporter)
    } else {
      let query = "?wait=\(wait)&contentType=\(CdnUrls.encodeComponent(upload.contentType))&sizeInBytes=\(upload.size)"
      let bytes = try upload.bytes(offset: 0, length: upload.size)
      uploaded = try UploadedAsset(
        try await withHumanPass { pass in
          try await sendForm(uploadsPath + query, upload: upload, file: bytes, kind: "content", key: newKey(), headers: auth.merging(pass) { $1 },
            onUploadProgress: reporter?.partHandler(baseOffset: 0, partPayloadBytes: Int64(bytes.count)))
        })
    }
    if let token { uploadTokens[uploaded.id] = token }
    return uploaded
  }

  /// An upload form: the asset's fields as the JSON `options` part, then the bytes as the `file` part.
  private func sendForm(_ path: String, upload: AppUpload, file: Data, kind: String, key: String, headers: [String: String],
    onUploadProgress: (@Sendable (_ bytesSent: Int64, _ totalBytesExpected: Int64) -> Void)? = nil)
    async throws -> [String: JSONValue]
  {
    let boundary = "calmlens-" + Connection.newIdempotencyKey()
    let fields = String(decoding: JSONValue.object(["name": .string(upload.name)]).jsonData, as: UTF8.self)
    var body = Data(
      ("--\(boundary)\r\nContent-Disposition: form-data; name=\"options\"\r\nContent-Type: application/json\r\n\r\n\(fields)\r\n"
        + "--\(boundary)\r\nContent-Disposition: form-data; name=\"file\"\r\nContent-Type: \(upload.contentType)\r\n\r\n").utf8)
    body.append(file)
    body.append(Data("\r\n--\(boundary)--\r\n".utf8))
    var sent = headers
    sent["Content-Type"] = "multipart/form-data; boundary=\(boundary)"
    sent["X-CalmLens-Upload"] = kind
    sent["Idempotency-Key"] = key
    return try await connection.send("POST", connection.baseURL + path, headers: sent, body: body, retryable: true, timeout: uploadTimeout,
      onUploadProgress: onUploadProgress)
  }

  /// Sends a file larger than the part size in parts: the first with the upload's fields, the rest
  /// to the upload's part path, each with its own idempotency key (`<key>:part-<n>`).
  private func submitInParts(_ upload: AppUpload, wait: Bool, newKey: () -> String, auth: [String: String], token: String?,
    reporter: UploadProgressReporter?)
    async throws -> UploadedAsset
  {
    let total = upload.size
    let totalBytes = Int64(total)
    let count = (total + partSizeBytes - 1) / partSizeBytes
    let firstSize = min(partSizeBytes, total)
    let query = "?wait=\(wait)&contentType=\(CdnUrls.encodeComponent(upload.contentType))&sizeInBytes=\(firstSize)"
      + "&partNumber=1&isFinal=false&totalSizeInBytes=\(total)"
    let firstBytes = try upload.bytes(offset: 0, length: firstSize)
    var key = ""
    let first = try UploadedAsset(
      try await withHumanPass { pass in
        key = newKey()
        return try await sendForm(uploadsPath + query, upload: upload, file: firstBytes, kind: "part", key: key, headers: auth.merging(pass) { $1 },
          onUploadProgress: reporter?.partHandler(baseOffset: 0, partPayloadBytes: Int64(firstBytes.count)))
      })
    if let token { uploadTokens[first.id] = token }
    // The API replays part 1 of an upload it has seen with this key, with the parts it has: a
    // resumed upload carries on after them instead of sending every part again.
    if first.uploadStatus == "completed" {
      reporter?.emit(totalBytes)
      return first
    }
    let partPath = uploadsPath + "/" + (try CdnUrls.id(first.id)) + "/parts"
    var result = first
    var part = 2
    if let received = first.partsReceived, received >= 2, received < count { part = received + 1 }
    while part <= count {
      let offset = (part - 1) * partSizeBytes
      let size = min(partSizeBytes, total - offset)
      let isFinal = part == count
      var headers = auth
      headers["X-CalmLens-Upload"] = "part"
      headers["Content-Type"] = "application/octet-stream"
      headers["Idempotency-Key"] = "\(key):part-\(part)"
      do {
        // The wait the upload started with applies when its final part arrives.
        result = try UploadedAsset(
          try await connection.send("POST", connection.baseURL + partPath + "?partNumber=\(part)&isFinal=\(isFinal)&sizeInBytes=\(size)",
            headers: headers, body: try upload.bytes(offset: offset, length: size), retryable: true, timeout: uploadTimeout,
            onUploadProgress: reporter?.partHandler(baseOffset: Int64(offset), partPayloadBytes: Int64(size))))
        part += 1
      } catch let error as CalmLensError {
        // The API already has the parts before `expected`: their responses were lost.
        if error.code == "upload-part/invalid-number", let expected = error.details["expectedPartNumber"]?.int, expected > part, expected <= count {
          part = expected
          continue
        }
        // The final part already arrived and completed the upload.
        if isFinal && error.code == "upload/not-open" {
          reporter?.emit(totalBytes)
          return try await retrieve(first.id)
        }
        throw error
      }
    }
    return result
  }
}

private final class UploadProgressReporter: @unchecked Sendable {
  private let lock = NSLock()
  private let totalBytes: Int64
  private let onProgress: @Sendable (Int64, Int64) -> Void
  private var lastSent: Int64?

  init(totalBytes: Int64, onProgress: @escaping @Sendable (Int64, Int64) -> Void) {
    self.totalBytes = max(0, totalBytes)
    self.onProgress = onProgress
  }

  func emit(_ bytesSent: Int64) {
    let clamped = min(totalBytes, max(0, bytesSent))
    let shouldSend = lock.withLock {
      if lastSent == clamped { return false }
      lastSent = clamped
      return true
    }
    if shouldSend {
      onProgress(clamped, totalBytes)
    }
  }

  func partHandler(baseOffset: Int64, partPayloadBytes: Int64) -> @Sendable (Int64, Int64) -> Void {
    { [self] sent, expected in
      let mappedPart: Int64
      if sent <= 0 {
        mappedPart = 0
      } else if expected <= 0 || sent >= expected {
        mappedPart = partPayloadBytes
      } else {
        mappedPart = Int64((Double(sent) / Double(expected)) * Double(partPayloadBytes))
      }
      self.emit(baseOffset + min(partPayloadBytes, max(0, mappedPart)))
    }
  }
}

/// Human passes shared by every client of an uploader, so uploads refused together run one check.
actor HumanPasses {
  static let shared = HumanPasses()
  private var passes: [String: HumanPass] = [:]
  private var running: [String: Task<HumanPass, any Error>] = [:]

  func headers(_ key: String) -> [String: String] {
    guard let pass = passes[key], pass.isValid else { return [:] }
    return [HumanPass.header: pass.pass]
  }

  func ensure(_ key: String, _ exchange: @escaping @Sendable () async throws -> HumanPass) async throws {
    if let pass = passes[key], pass.isValid { return }
    if let task = running[key] {
      _ = try await task.value
      return
    }
    let task = Task { try await exchange() }
    running[key] = task
    defer { running[key] = nil }
    passes[key] = try await task.value
  }

  /// Forgets every pass, for tests.
  func reset() {
    passes = [:]
  }
}
