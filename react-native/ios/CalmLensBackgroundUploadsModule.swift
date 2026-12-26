import ExpoModulesCore
import UniformTypeIdentifiers

/// Background uploads for React Native: the Swift SDK's own, which iOS carries on with while the app
/// is suspended or closed. Uploads and options cross as JSON. While JavaScript runs, it can supply
/// client tokens and the human check, which the native side asks for with `onRequest` events.
public final class CalmLensBackgroundUploadsModule: Module {
  /// Tells this module from the one a reload replaces it with.
  private let owner = UUID()

  public func definition() -> ModuleDefinition {
    let owner = owner
    let events = ModuleEvents(module: self)
    let uploads = JSBackgroundUploads.shared

    Name("CalmLensBackgroundUploads")

    Events("onChange", "onRequest")

    OnCreate {
      Task { await uploads.attach(owner, events) }
    }

    OnDestroy {
      Task { await uploads.detach(owner) }
    }

    AsyncFunction("configure") { (options: String) async throws in
      try await coded { try await uploads.configure(decoded(options), owner, events) }
    }

    AsyncFunction("enqueue") { (request: String) async throws -> String in
      try await coded { try await uploads.enqueue(decoded(request)).json }
    }

    AsyncFunction("list") { () async throws -> String in
      try await coded { "[" + (try await uploads.list().map(\.json).joined(separator: ",")) + "]" }
    }

    AsyncFunction("get") { (id: String) async throws -> String? in
      try await coded { try await uploads.list().first { $0.id == id }?.json }
    }

    AsyncFunction("cancel") { (id: String) async throws in
      try await coded { try await uploads.cancel(id) }
    }

    AsyncFunction("retry") { (id: String) async throws -> Bool in
      try await coded { try await uploads.retry(id) }
    }

    AsyncFunction("remove") { (id: String) async throws in
      try await coded { try await uploads.remove(id) }
    }

    AsyncFunction("clear") { () async throws in
      await CalmLensPhotoEditor.clearBackgroundUploads()
      try await coded { try await uploads.clear() }
    }

    AsyncFunction("resume") { () async in
      await uploads.restore()
    }

    AsyncFunction("answer") { (requestId: String, value: String?, message: String?) async in
      await JSBackgroundUploads.asked.resolve(requestId, message == nil ? value : nil, message: message)
    }
  }
}

/// Carries on with the uploads when the app launches, and takes the results iOS woke it for.
public final class CalmLensBackgroundUploadsDelegate: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    Task { await JSBackgroundUploads.shared.restore() }
    return true
  }

  public func application(
    _ application: UIApplication, handleEventsForBackgroundURLSession identifier: String, completionHandler: @escaping () -> Void
  ) {
    let handler = LaunchHandler(call: completionHandler)
    guard identifier.hasPrefix(JSBackgroundUploads.sessionPrefix) else {
      // A photo editor's. Expo waits for every subscriber's answer, so other sessions are answered at once.
      Task { @MainActor in
        if !CalmLensPhotoEditor.handleBackgroundEvents(forSession: identifier, completionHandler: { handler.call() }) { handler.call() }
      }
      return
    }
    Task { await JSBackgroundUploads.shared.handleEvents(forSession: identifier, handler) }
  }
}

/// UIKit's completion handler, which is only called on the main actor.
struct LaunchHandler: @unchecked Sendable {
  let call: () -> Void
}

/// Sends the module's events from the main actor, for as long as the module lives.
final class ModuleEvents: @unchecked Sendable {
  private weak var module: CalmLensBackgroundUploadsModule?

  init(module: CalmLensBackgroundUploadsModule) { self.module = module }

  @MainActor func send(_ name: String, _ body: [String: Any]) { module?.sendEvent(name, body) }
}

/// Runs an SDK call, giving JavaScript the SDK's error code.
private func coded<T: Sendable>(_ work: @Sendable () async throws -> T) async throws -> T {
  do {
    return try await work()
  } catch let error as CalmLensError {
    throw Exception(name: "CalmLensError", description: error.message, code: error.code)
  }
}

private func decoded<T: Decodable>(_ json: String) throws -> T {
  do {
    return try JSONDecoder().decode(T.self, from: Data(json.utf8))
  } catch {
    throw CalmLensError(code: CalmLensError.invalidArgument, message: "The options can't be read: \(error)")
  }
}

struct JSBackgroundUploadOptions: Decodable, Sendable {
  var getsTokens = false
  var runsHumanCheck = false
  var baseUrl: String?
}

struct JSBackgroundUploadRequest: Decodable, Sendable {
  var uploaderId: String
  var uri: String
  var projectId: String?
  var name: String?
  var contentType: String?
  var token: String?
  var tokenUrl: String?
  var metadata: [String: String]?
  var idempotencyKey: String?
  var baseUrl: String?
}

/// An upload as JavaScript sees it.
struct JSBackgroundUpload: Encodable, Sendable {
  let id: String
  let uploaderId: String
  let projectId: String?
  let name: String
  let contentType: String
  let size: Int64
  let status: String
  let bytesSent: Int64
  let assetId: String?
  let errorCode: String?
  let errorMessage: String?
  let metadata: [String: String]
  let createdAt: Double

  var json: String { (try? JSONEncoder().encode(self)).map { String(decoding: $0, as: UTF8.self) } ?? "{}" }
}

/// The app's background uploads: one ``CalmLensBackgroundUploads`` for each uploader JavaScript has
/// used, and on disk what those don't keep.
actor JSBackgroundUploads {
  static let shared = JSBackgroundUploads()
  static let asked = JSRequests<String>()
  static let sessionPrefix = "com.calmlens.reactnative.uploads."

  /// What an uploader's client is made with again when iOS launches the app without JavaScript.
  private struct Uploader: Codable {
    var uploaderId: String
    var projectId: String?
    var baseUrl: String?
    var tokenUrl: String?
  }

  private struct Entry: Codable {
    var session: String
    var uri: String
    var metadata: [String: String]
    var createdAt: Double
  }

  private struct Saved: Codable {
    var uploaders: [String: Uploader] = [:]
    var uploads: [String: Entry] = [:]
  }

  /// The upload being queued, so that its first token can be asked for by name.
  private struct Enqueuing: Sendable {
    let token: String?
    let upload: JSBackgroundUpload
  }

  @TaskLocal private static var enqueuing: Enqueuing?

  private let file: URL?
  private var saved = Saved()
  private var queues: [String: (uploads: CalmLensBackgroundUploads, client: CalmLensAppClient)] = [:]
  private var owner: UUID?
  private var events: ModuleEvents?
  private var options = JSBackgroundUploadOptions()

  init() {
    let support = try? FileManager.default.url(for: .applicationSupportDirectory, in: .userDomainMask, appropriateFor: nil, create: true)
    file = support?.appendingPathComponent("CalmLens/react-native-uploads.json")
    if let file, let data = try? Data(contentsOf: file), let saved = try? JSONDecoder().decode(Saved.self, from: data) { self.saved = saved }
  }

  // MARK: JavaScript

  func attach(_ owner: UUID, _ events: ModuleEvents) {
    guard self.owner != owner else { return }
    self.owner = owner
    self.events = events
    options = JSBackgroundUploadOptions()
  }

  /// JavaScript stopped. A module that replaced it already answers instead.
  func detach(_ owner: UUID) {
    guard self.owner == owner else { return }
    self.owner = nil
    events = nil
    options = JSBackgroundUploadOptions()
  }

  func configure(_ options: JSBackgroundUploadOptions, _ owner: UUID, _ events: ModuleEvents) {
    attach(owner, events)
    self.options = options
    restore()
  }

  /// Asks JavaScript, which answers with `answer`.
  private func ask(timeoutSeconds: UInt64, _ request: [String: String]) async throws -> String {
    guard let events else { throw CalmLensError(code: CalmLensError.invalidConfig, message: "JavaScript isn't running") }
    return try await Self.asked.ask(timeoutSeconds: timeoutSeconds) { id in
      events.send("onRequest", request.merging(["requestId": id["requestId"] as? String ?? ""]) { $1 })
    }
  }

  private func token(forSession session: String) async throws -> String {
    let enqueuing = Self.enqueuing
    if let token = enqueuing?.token { return token }
    if options.getsTokens {
      var request = ["kind": "token"]
      if let upload = enqueuing?.upload { request["upload"] = upload.json }
      return try await ask(timeoutSeconds: 60, request)
    }
    guard let uploader = saved.uploaders[session], let tokenUrl = uploader.tokenUrl, let client = queues[session]?.client else {
      throw CalmLensError(code: CalmLensError.invalidConfig, message: "Pass a token, a tokenUrl or getToken")
    }
    let body = uploader.projectId.map { ["projectId": JSONValue.string($0)] } ?? [:]
    return try await ClientTokenCodec.fetchRequiredToken(from: tokenUrl, body: .object(body), connection: client.connection)
  }

  private func humanCheck(_ required: HumanCheckRequired) async throws -> String {
    guard options.runsHumanCheck else {
      throw CalmLensError(code: CalmLensError.humanCheckRequired, message: "The project's human check is on: pass humanCheck to configure")
    }
    return try await ask(timeoutSeconds: 600, ["kind": "humanCheck", "mode": required.mode, "action": required.action])
  }

  // MARK: Uploads

  func enqueue(_ request: JSBackgroundUploadRequest) async throws -> JSBackgroundUpload {
    guard !request.uploaderId.trimmingCharacters(in: .whitespaces).isEmpty else {
      throw CalmLensError(code: CalmLensError.invalidArgument, message: "uploaderId is required")
    }
    let id = request.idempotencyKey ?? UUID().uuidString.lowercased()
    if let earlier = try await list().first(where: { $0.id == id }), earlier.status != "failed" { return earlier }

    let url = try Self.fileURL(request.uri)
    let scoped = url.startAccessingSecurityScopedResource()
    defer { if scoped { url.stopAccessingSecurityScopedResource() } }
    let name = request.name ?? url.lastPathComponent
    let contentType = request.contentType
      ?? UTType(filenameExtension: url.pathExtension)?.preferredMIMEType
      ?? UTType(filenameExtension: (name as NSString).pathExtension)?.preferredMIMEType
      ?? "application/octet-stream"
    let upload: AppUpload
    do {
      upload = try AppUpload.file(url, name: name, contentType: contentType).withIdempotencyKey(id)
    } catch {
      throw CalmLensError(code: CalmLensError.invalidArgument, message: "The file couldn't be read: \(error.localizedDescription)")
    }

    let baseUrl = request.baseUrl ?? options.baseUrl
    let session = Self.session(uploaderId: request.uploaderId, baseUrl: baseUrl)
    let known = saved.uploaders[session]
    saved.uploaders[session] = Uploader(
      uploaderId: request.uploaderId, projectId: request.projectId ?? known?.projectId, baseUrl: baseUrl,
      tokenUrl: request.tokenUrl ?? known?.tokenUrl)
    let uploads = try queue(forSession: session)
    let earlier = saved.uploads[id]
    let entry = Entry(session: session, uri: request.uri, metadata: request.metadata ?? [:], createdAt: Date().timeIntervalSince1970 * 1000)
    saved.uploads[id] = entry
    try save()

    let queued = JSBackgroundUpload(
      id: id, uploaderId: request.uploaderId, projectId: saved.uploaders[session]?.projectId, name: name, contentType: contentType,
      size: Int64(upload.size), status: "waiting", bytesSent: 0, assetId: nil, errorCode: nil, errorMessage: nil,
      metadata: entry.metadata, createdAt: entry.createdAt)
    do {
      let started = try await Self.$enqueuing.withValue(Enqueuing(token: request.token, upload: queued)) {
        try await uploads.enqueue(upload)
      }
      return described(started, entry)
    } catch {
      saved.uploads[id] = earlier
      try? save()
      throw error
    }
  }

  func list() async throws -> [JSBackgroundUpload] {
    restore()
    var all: [JSBackgroundUpload] = []
    for (session, queue) in queues {
      for upload in await queue.uploads.uploads() where upload.status != .cancelled {
        if let entry = saved.uploads[upload.id], entry.session == session { all.append(described(upload, entry)) }
      }
    }
    return all.sorted { ($0.createdAt, $0.id) < ($1.createdAt, $1.id) }
  }

  func cancel(_ id: String) async throws {
    guard let (uploads, upload, entry) = await find(id), !upload.isFinished else { return }
    await uploads.cancel(id)
    // It may have finished first.
    guard let ended = await uploads.uploads().first(where: { $0.id == id }), ended.status == .cancelled else { return }
    await uploads.remove(id)
    saved.uploads[id] = nil
    try save()
    await send(described(ended, entry))
  }

  /// Sends a failed upload again from its original file: the SDK deletes its copy when an upload ends.
  func retry(_ id: String) async throws -> Bool {
    guard let (_, upload, entry) = await find(id), upload.status == .failed, let uploader = saved.uploaders[entry.session],
      let url = try? Self.fileURL(entry.uri), FileManager.default.fileExists(atPath: url.path)
    else { return false }
    _ = try await enqueue(
      JSBackgroundUploadRequest(
        uploaderId: uploader.uploaderId, uri: entry.uri, projectId: uploader.projectId, name: upload.name, contentType: upload.contentType,
        tokenUrl: uploader.tokenUrl, metadata: entry.metadata, idempotencyKey: id, baseUrl: uploader.baseUrl))
    return true
  }

  func remove(_ id: String) async throws {
    guard let (uploads, upload, _) = await find(id), upload.isFinished else { return }
    await uploads.remove(id)
    saved.uploads[id] = nil
    try save()
  }

  func clear() async throws {
    for upload in try await list() {
      try await cancel(upload.id)
      try await remove(upload.id)
    }
  }

  /// Carries on with what earlier launches left. Does nothing for the uploaders already open.
  func restore() {
    for session in Set(saved.uploads.values.map(\.session)) { _ = try? queue(forSession: session) }
  }

  func handleEvents(forSession session: String, _ handler: LaunchHandler) async {
    guard saved.uploaders[session] != nil, let uploads = try? queue(forSession: session) else {
      return await MainActor.run { handler.call() }
    }
    await MainActor.run {
      if !uploads.handleEvents(forSession: session, completionHandler: { handler.call() }) { handler.call() }
    }
  }

  // MARK: State

  private func queue(forSession session: String) throws -> CalmLensBackgroundUploads {
    if let queue = queues[session] { return queue.uploads }
    guard let uploader = saved.uploaders[session] else {
      throw CalmLensError(code: CalmLensError.invalidConfig, message: "The uploader isn't known")
    }
    let client = try CalmLensAppClient(
      uploaderId: uploader.uploaderId, getToken: { try await JSBackgroundUploads.shared.token(forSession: session) },
      projectId: uploader.projectId, baseURL: uploader.baseUrl,
      humanCheck: HumanCheckClosure { try await JSBackgroundUploads.shared.humanCheck($0) })
    let uploads = try CalmLensBackgroundUploads(client: client, sessionIdentifier: session)
    queues[session] = (uploads, client)
    Task {
      await self.forgetExpired(session, uploads)
      for await upload in await uploads.updates() { await self.changed(upload) }
    }
    return uploads
  }

  /// Drops what's kept for uploads the SDK has forgotten, a week after they finished.
  private func forgetExpired(_ session: String, _ uploads: CalmLensBackgroundUploads) async {
    let kept = Set(await uploads.uploads().map(\.id))
    let old = (Date().timeIntervalSince1970 - 8 * 86_400) * 1000
    let expired = saved.uploads.filter { $1.session == session && $1.createdAt < old && !kept.contains($0) }
    guard !expired.isEmpty else { return }
    for id in expired.keys { saved.uploads[id] = nil }
    try? save()
  }

  private func find(_ id: String) async -> (CalmLensBackgroundUploads, BackgroundUpload, Entry)? {
    restore()
    guard let entry = saved.uploads[id], let uploads = queues[entry.session]?.uploads,
      let upload = await uploads.uploads().first(where: { $0.id == id })
    else { return nil }
    return (uploads, upload, entry)
  }

  private func changed(_ upload: BackgroundUpload) async {
    // `cancel` sends the last event of a cancelled upload itself.
    guard upload.status != .cancelled, let entry = saved.uploads[upload.id] else { return }
    await send(described(upload, entry))
  }

  private func send(_ upload: JSBackgroundUpload) async {
    guard let events else { return }
    let json = upload.json
    await MainActor.run { events.send("onChange", ["upload": json]) }
  }

  private func described(_ upload: BackgroundUpload, _ entry: Entry) -> JSBackgroundUpload {
    let uploader = saved.uploaders[entry.session]
    return JSBackgroundUpload(
      id: upload.id, uploaderId: uploader?.uploaderId ?? "", projectId: uploader?.projectId, name: upload.name,
      contentType: upload.contentType, size: upload.totalBytes, status: upload.status.rawValue, bytesSent: upload.bytesSent,
      assetId: upload.asset?.id, errorCode: upload.error?.code, errorMessage: upload.error?.message, metadata: entry.metadata,
      createdAt: entry.createdAt)
  }

  private func save() throws {
    do {
      guard let file else { throw CocoaError(.fileNoSuchFile) }
      try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
      // Readable while the phone is locked, since iOS can wake the app then.
      try JSONEncoder().encode(saved).write(to: file, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    } catch {
      throw CalmLensError(code: CalmLensError.invalidConfig, message: "The upload couldn't be recorded on this device: \(error.localizedDescription)")
    }
  }

  private static func session(uploaderId: String, baseUrl: String?) -> String {
    sessionPrefix + uploaderId + (baseUrl.map { "." + $0 } ?? "")
  }

  private static func fileURL(_ uri: String) throws -> URL {
    let url = uri.hasPrefix("/") ? URL(fileURLWithPath: uri) : URL(string: uri)
    guard let url, url.isFileURL else {
      throw CalmLensError(code: CalmLensError.invalidArgument, message: "uri must be a file:// URI on iOS")
    }
    return url
  }
}
