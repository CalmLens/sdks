#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI
import UniformTypeIdentifiers

/// A file the reader picked: its name and type, and its bytes or where they are.
public struct PickedFile: Sendable {
  public let name: String
  public let contentType: String
  let source: Source

  enum Source: Sendable {
    case data(Data)
    case url(URL)
  }

  /// Bytes in memory.
  public init(name: String, contentType: String, data: Data) {
    self.name = name
    self.contentType = contentType
    source = .data(data)
  }

  /// A file on disk or from a picker, read a part at a time: its name from the URL unless you give one.
  public init(url: URL, name: String? = nil, contentType: String? = nil) {
    self.name = name ?? url.lastPathComponent
    self.contentType = contentType ?? UTType(filenameExtension: url.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
    source = .url(url)
  }

  /// Deletes any SDK-owned `calmlens-*` temp copy created when picking from Photos/Camera.
  func cleanup() {
    guard case .url(let url) = source else { return }
    cleanupTemporaryUploadURL(url)
  }

  /// Runs `body` with the file as an upload, inside its security scope when it came from the picker.
  func withUpload<T: Sendable>(_ body: @Sendable (AppUpload) async throws -> T) async throws -> T {
    switch source {
    case .data(let data): return try await body(.data(data, name: name, contentType: contentType))
    case .url(let url):
      let scoped = url.startAccessingSecurityScopedResource()
      defer { if scoped { url.stopAccessingSecurityScopedResource() } }
      return try await body(try .file(url, name: name, contentType: contentType))
    }
  }
}

/// Where the reader adds files from.
public enum CalmLensFileSource: String, Sendable, CaseIterable {
  /// A photo or video taken with the device's camera, on iOS.
  case camera
  /// The device's photo library.
  case photos
  /// The system's document picker: the device's files and the cloud drives installed on it, such
  /// as iCloud Drive, Google Drive, Dropbox and OneDrive.
  case files
}

/// Asks the reader for files. The views use the system's own pickers by default.
public protocol CalmLensFilePicker: Sendable {
  /// The files picked from `source`, or none when the reader cancelled.
  func pick(from source: CalmLensFileSource, multiple: Bool, accept: [UTType]) async -> [PickedFile]
}

/// The uploader's outcome for one file.
public struct UploadResult: Sendable {
  public let assetId: String
  /// The moderation decision, when the uploader reveals decisions.
  public let decision: String?
  public let file: PickedFile
  /// Why the photo doesn't meet the uploader's face rule: `too-few`, `too-many` or
  /// `not-evaluated`, or nil.
  public var unmetFaceRequirement: String?
}

/// A file the uploader couldn't upload or have checked.
public struct UploadFailure: Sendable {
  public let file: PickedFile
  /// The ``CalmLensError`` code, such as `upload/too-large`, or nil when the file was uploaded but
  /// couldn't be processed.
  public let errorCode: String?
  /// The asset, when the file was uploaded.
  public let assetId: String?
}

/// Uploads files through an uploader and shows each one's progress and outcome: its moderation
/// decision when the uploader reveals decisions, else that it was submitted. Runs the uploader's
/// human check when it asks for one. Accessibility identifiers follow the SDK's UI contract:
/// `uploader.choose`, `uploader.file.<n>`, `uploader.file.<n>.status`, `.retry` and `.remove`.
public struct CalmLensUploader: View {
  @StateObject private var model: UploaderModel
  @StateObject private var webCheck: WebViewHumanCheck
  @State private var importing = false
  private let uploaderId: String
  private let token: String?
  private let getToken: (@Sendable () async throws -> String)?
  private let tokenURL: String?
  private let projectId: String?
  private let multiple: Bool
  private let accept: [UTType]
  private let baseURL: String?
  private let cdnBaseURL: String?
  private let messages: CalmLensMessages
  private let humanCheck: (any HumanCheck)?
  private let transport: (any CalmLensTransport)?
  private let usesWebCheck: Bool
  private let filePicker: (any CalmLensFilePicker)?
  private let onUploaded: (UploadResult) -> Void
  private let onRejected: (UploadResult) -> Void
  private let onFailed: (UploadFailure) -> Void
  @Environment(\.calmLensBaseURL) private var envBaseURL
  @Environment(\.calmLensCDNBaseURL) private var envCDNBaseURL
  @Environment(\.calmLensTransport) private var envTransport

  /// - Parameters:
  ///   - uploaderId: the uploader
  ///   - token: a client token (`clct_…`) your server signed (`clientTokens.sign`), when the uploader needs one
  ///   - getToken: fetches a new client token from your server for each upload, instead of `token`
  ///   - tokenURL: an endpoint on your server that answers a `POST` of `{ name, type, size }` with `{ token }`
  ///   - projectId: the project whose theme the uploader reads (optional when `token` is a static `clct_…` token)
  ///   - multiple: whether the reader can pick several files
  ///   - accept: the types to offer
  ///   - onUploaded: called with each upload that wasn't rejected
  ///   - onRejected: called with each upload that was blocked or purged, or doesn't meet the
  ///     uploader's face rule
  ///   - onFailed: called with each file that couldn't be uploaded or processed; its row offers Retry
  public init(uploaderId: String, token: String? = nil, getToken: (@Sendable () async throws -> String)? = nil,
    tokenURL: String? = nil, projectId: String? = nil, multiple: Bool = false, accept: [UTType] = [.item], baseURL: String? = nil,
    cdnBaseURL: String? = nil, messages: CalmLensMessages = .uploader, humanCheck: (any HumanCheck)? = nil,
    transport: (any CalmLensTransport)? = nil, filePicker: (any CalmLensFilePicker)? = nil,
    onUploaded: @escaping (UploadResult) -> Void = { _ in }, onRejected: @escaping (UploadResult) -> Void = { _ in },
    onFailed: @escaping (UploadFailure) -> Void = { _ in })
  {
    let effectiveCDN = cdnBaseURL ?? WebViewHumanCheck.defaultCDNBaseURL
    let webCheck = WebViewHumanCheck(cdnBaseURL: effectiveCDN, projectId: projectId)
    _webCheck = StateObject(wrappedValue: webCheck)
    let client = try? CalmLensAppClient(uploaderId: uploaderId, token: token, getToken: getToken, tokenURL: tokenURL,
      projectId: projectId, baseURL: baseURL, cdnBaseURL: effectiveCDN, humanCheck: humanCheck ?? webCheck, transport: transport)
    _model = StateObject(wrappedValue: UploaderModel(client: client, onUploaded: onUploaded, onRejected: onRejected, onFailed: onFailed))
    self.uploaderId = uploaderId
    self.token = token
    self.getToken = getToken
    self.tokenURL = tokenURL
    self.projectId = projectId
    self.multiple = multiple
    self.accept = accept
    self.baseURL = baseURL
    self.cdnBaseURL = cdnBaseURL
    self.messages = messages
    self.humanCheck = humanCheck
    self.transport = transport
    usesWebCheck = humanCheck == nil
    self.filePicker = filePicker
    self.onUploaded = onUploaded
    self.onRejected = onRejected
    self.onFailed = onFailed
  }

  public var body: some View {
    let resolvedBase = baseURL ?? envBaseURL
    let resolvedCDN = cdnBaseURL ?? envCDNBaseURL
    let resolvedTransport = transport ?? envTransport
    VStack(alignment: .leading, spacing: 12) {
      if usesWebCheck { CalmLensHumanCheckHost(webCheck) }
      UploaderContent(model: model, messages: messages, multiple: multiple) {
        if let filePicker {
          Task { model.add(await filePicker.pick(from: .files, multiple: multiple, accept: accept)) }
        } else {
          importing = true
        }
      }
    }
    .siteStyle(model.siteTheme)
    .task(id: "\(uploaderId)|\(token ?? "")|\(tokenURL ?? "")|\(projectId ?? "")|\(resolvedBase ?? "")|\(resolvedCDN)") {
      model.configure(
        uploaderId: uploaderId,
        token: token,
        getToken: getToken,
        tokenURL: tokenURL,
        projectId: projectId,
        baseURL: resolvedBase,
        cdnBaseURL: resolvedCDN,
        humanCheck: humanCheck ?? webCheck,
        transport: resolvedTransport,
        onUploaded: onUploaded,
        onRejected: onRejected,
        onFailed: onFailed
      )
      await model.loadTheme()
    }
    .fileImporter(isPresented: $importing, allowedContentTypes: accept, allowsMultipleSelection: multiple) { result in
      if case .success(let urls) = result { model.add(urls.map { PickedFile(url: $0) }) }
    }
  }
}

struct UploaderContent: View {
  @ObservedObject var model: UploaderModel
  let messages: CalmLensMessages
  let multiple: Bool
  let choose: () -> Void

  @Environment(\.calmLensStyle) private var style

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      Button(multiple ? messages["chooseFiles"] : messages["chooseFile"], action: choose)
        .buttonStyle(.borderedProminent)
        .tint(style.accent)
        .foregroundStyle(style.accentText)
        .accessibilityIdentifier("uploader.choose")
        .frame(maxWidth: .infinity)
        .padding()
        .background(style.surface, in: RoundedRectangle(cornerRadius: style.radius))
        .overlay(RoundedRectangle(cornerRadius: style.radius).strokeBorder(style.border, style: StrokeStyle(lineWidth: 1, dash: [6, 4])))
      ForEach(model.items) { item in UploadRow(item: item, model: model, messages: messages) }
    }
    .padding()
  }
}

/// One file's row: its name, progress and outcome, with retry and remove. The uploader shows one
/// per file, and the media picker one per upload it doesn't list yet.
struct UploadRow: View {
  let item: UploadItem
  @ObservedObject var model: UploaderModel
  let messages: CalmLensMessages

  @Environment(\.calmLensStyle) private var style

  var body: some View { row(item) }

  /// The status icon and colour for a finished, refused or failed file.
  private func statusIndicator(_ item: UploadItem) -> (symbol: String, color: Color, rejected: Bool)? {
    switch item.stage {
    case .failed: ("exclamationmark.circle", style.danger, true)
    case .complete where item.unmetFaceRequirement != nil: ("exclamationmark.circle", style.danger, true)
    case .complete where item.revealed:
      switch item.decision {
      case "blocked", "purged": ("exclamationmark.circle", style.danger, true)
      case "age-restricted", "limited": ("exclamationmark.triangle", style.warning, false)
      case nil: nil
      default: ("checkmark.circle", style.success, false)
      }
    default: nil
    }
  }

  private func row(_ item: UploadItem) -> some View {
    let tag = "uploader.file.\(item.id)"
    let busy = item.stage == .uploading || item.stage == .checking
    let status = statusIndicator(item)
    let isRejected = status?.rejected ?? false
    return VStack(alignment: .leading) {
      HStack(spacing: 8) {
        VStack(alignment: .leading, spacing: 2) {
          Text(item.file.name).fontWeight(.medium).foregroundStyle(style.text).accessibilityIdentifier("\(tag).name")
          HStack(alignment: .firstTextBaseline, spacing: 6) {
            if let status {
              Image(systemName: status.symbol)
                .font(.footnote)
                .foregroundStyle(status.color)
                .accessibilityHidden(true)
            }
            Text(item.message(messages))
              .font(.footnote)
              .foregroundStyle(isRejected ? style.danger : style.muted)
              .accessibilityIdentifier("\(tag).status")
          }
        }
        Spacer()
        if item.stage == .failed {
          Button(messages["retry"]) { model.retry(item.id) }.tint(style.accent).accessibilityIdentifier("\(tag).retry")
        }
        Button { model.remove(item.id) } label: { Image(systemName: "xmark") }
          .buttonStyle(.borderless)
          .tint(style.text)
          .accessibilityLabel(messages.format(busy ? "cancel" : "remove", ["name": item.file.name]))
          .accessibilityIdentifier(busy ? "\(tag).cancel" : "\(tag).remove")
      }
      if item.stage == .uploading {
        if let progress = item.progress {
          ProgressView(value: progress).progressViewStyle(.linear).tint(style.accent)
        } else {
          ProgressView().progressViewStyle(.linear).tint(style.accent)
        }
      }
    }
    .padding(10)
    .background(isRejected ? style.dangerTint : style.background, in: RoundedRectangle(cornerRadius: style.radius))
    .overlay(RoundedRectangle(cornerRadius: style.radius).strokeBorder(isRejected ? style.dangerBorder : style.border))
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier(tag)
  }
}

struct UploadItem: Identifiable {
  enum Stage { case uploading, checking, complete, failed }

  let id: Int
  let file: PickedFile
  var stage = Stage.uploading
  var progress: Double?
  var decision: String?
  var revealed = false
  var unmetFaceRequirement: String?
  var isBlocked: Bool { decision == "blocked" || decision == "purged" }
  var errorCode: String?
  /// The asset, once uploaded.
  var assetId: String?
  /// The media picker looked it up and doesn't list it.
  var unlisted = false
  /// Where it uploads, when that carries on without the app.
  var background: BackgroundItem?
  /// Started before this view opened, so its file can't be read again.
  var restored: Bool { background?.restored == true }

  func message(_ messages: CalmLensMessages) -> String {
    switch stage {
    case .uploading: messages["uploading"]
    case .checking: messages["checking"]
    case .failed: messages.error(errorCode)
    case .complete where unlisted: messages["pickerUploadNotListed"]
    case .complete where unmetFaceRequirement != nil && !isBlocked:
      messages["face-detection/\(unmetFaceRequirement ?? "not-evaluated")"]
    case .complete: revealed ? messages[decision ?? "pending"] : messages["submitted"]
    }
  }
}

/// An item's upload among the uploader's background uploads.
struct BackgroundItem {
  let queue: CalmLensBackgroundUploads
  var id = UUID().uuidString.lowercased()
  var restored = false
}

@MainActor
final class UploaderModel: ObservableObject {
  static let firstCheckDelay: TimeInterval = 1
  static let decisionTimeout: TimeInterval = 120

  @Published var siteTheme: CalmLensTheme?
  func loadTheme() async { siteTheme = try? await client?.getTheme() }
  private var client: CalmLensAppClient?
  private var configuredKey: String?
  var onUploaded: (UploadResult) -> Void
  private var onRejected: (UploadResult) -> Void
  private var onFailed: (UploadFailure) -> Void
  @Published var items: [UploadItem] = []
  private var tasks: [Int: Task<Void, Never>] = [:]
  private var nextKey = 0
  /// Whether the view shows, so background uploads are followed.
  private var following = true
  /// Items whose files the background uploads are still taking.
  private var starting: Set<Int> = []
  /// Sends files from now on, when they should carry on without the app.
  var background: CalmLensBackgroundUploads?

  init(client: CalmLensAppClient?, onUploaded: @escaping (UploadResult) -> Void, onRejected: @escaping (UploadResult) -> Void,
    onFailed: @escaping (UploadFailure) -> Void = { _ in })
  {
    self.client = client
    self.onUploaded = onUploaded
    self.onRejected = onRejected
    self.onFailed = onFailed
  }

  func configure(uploaderId: String, token: String?, getToken: (@Sendable () async throws -> String)?, tokenURL: String?,
    projectId: String?, baseURL: String?, cdnBaseURL: String, humanCheck: any HumanCheck, transport: (any CalmLensTransport)?,
    onUploaded: @escaping (UploadResult) -> Void, onRejected: @escaping (UploadResult) -> Void,
    onFailed: @escaping (UploadFailure) -> Void)
  {
    self.onUploaded = onUploaded
    self.onRejected = onRejected
    self.onFailed = onFailed
    let key = "\(uploaderId)|\(token ?? "")|\(tokenURL ?? "")|\(projectId ?? "")|\(baseURL ?? "")|\(cdnBaseURL)"
    if key != configuredKey {
      configuredKey = key
      if let rebuilt = try? CalmLensAppClient(uploaderId: uploaderId, token: token, getToken: getToken, tokenURL: tokenURL,
        projectId: projectId, baseURL: baseURL, cdnBaseURL: cdnBaseURL, humanCheck: humanCheck, transport: transport)
      {
        client = rebuilt
      }
    }
  }

  /// Uploads through `client` from now on.
  func use(_ client: CalmLensAppClient?) { self.client = client }

  func add(_ files: [PickedFile]) {
    for file in files { start(file, background.map { BackgroundItem(queue: $0) }) }
  }

  private func start(_ file: PickedFile, _ background: BackgroundItem?) {
    let key = nextKey
    nextKey += 1
    items.append(UploadItem(id: key, file: file, background: background))
    tasks[key] = Task { await upload(key) }
  }

  func retry(_ key: Int) {
    update(key) {
      $0.stage = .uploading
      $0.progress = nil
      $0.errorCode = nil
    }
    tasks[key] = Task { await upload(key) }
  }

  func remove(_ key: Int) {
    tasks.removeValue(forKey: key)?.cancel()
    if let index = items.firstIndex(where: { $0.id == key }) {
      items[index].file.cleanup()
      if let background = items.remove(at: index).background { Task { await background.queue.forget(background.id) } }
    }
  }

  /// Follows the background uploads the person signed in now left here, and those of this view it stopped
  /// following. Tries until their token can be fetched, which says whose uploads they are.
  func restore() async {
    guard let background else { return }
    following = true
    var delay: TimeInterval = 2
    while !Task.isCancelled {
      if let uploads = try? await background.uploadsOfCurrentAuthor() {
        if !Task.isCancelled { follow(uploads.filter { $0.status != .cancelled }, background) }
        return
      }
      try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
      delay = min(30, delay * 2)
    }
  }

  private func follow(_ uploads: [BackgroundUpload], _ queue: CalmLensBackgroundUploads) {
    let ids = Set(uploads.map(\.id))
    for item in items where tasks[item.id] == nil && (item.stage == .uploading || item.stage == .checking) {
      guard let background = item.background, background.queue === queue else { continue }
      if ids.contains(background.id) {
        tasks[item.id] = Task { await upload(item.id) }
      } else {
        items.removeAll { $0.id == item.id }
      }
    }
    for upload in uploads where !items.contains(where: { $0.background?.id == upload.id }) {
      start(PickedFile(name: upload.name, contentType: upload.contentType, data: Data()),
        BackgroundItem(queue: queue, id: upload.id, restored: true))
    }
  }

  /// Stops following background uploads, which carry on: whoever follows them next gets their results.
  func detach() {
    following = false
    for item in items where item.background != nil && !starting.contains(item.id) { tasks.removeValue(forKey: item.id)?.cancel() }
  }

  /// Lets go of a finished background upload, now that its outcome was used.
  func forget(_ key: Int) async {
    if let background = items.first(where: { $0.id == key })?.background { await background.queue.forget(background.id) }
  }

  /// The media picker lists the asset now: its row gives way to the asset's tile.
  func listed(_ assetId: String) { items.removeAll { $0.assetId == assetId } }

  /// The media picker doesn't list the asset, so its row says so.
  func unlisted(_ assetId: String) {
    if let index = items.firstIndex(where: { $0.assetId == assetId }) { items[index].unlisted = true }
  }

  private func update(_ key: Int, _ change: (inout UploadItem) -> Void) {
    if let index = items.firstIndex(where: { $0.id == key }) { change(&items[index]) }
  }

  /// Hands the file to the background uploads, unless they have it, and waits for its asset.
  private func uploadInBackground(_ key: Int, _ file: PickedFile, _ background: BackgroundItem,
    onProgress: @escaping @Sendable (Int64, Int64) -> Void) async throws -> UploadedAsset
  {
    if !background.restored {
      starting.insert(key)
      defer { starting.remove(key) }
      // In a task of its own: a cancelled one would leave the file half handed over.
      let handover = Task { try await file.withUpload { try await background.queue.enqueue($0.withIdempotencyKey(background.id)) } }
      _ = try await handover.value
      // Removed before the uploads had it to cancel.
      if !items.contains(where: { $0.id == key }) { await background.queue.forget(background.id) }
      // The view went away meanwhile.
      if !following { tasks.removeValue(forKey: key)?.cancel() }
    }
    try Task.checkCancellation()
    let asset = try await background.queue.outcome(of: background.id, onProgress: onProgress)
    try Task.checkCancellation()
    return asset
  }

  private func upload(_ key: Int) async {
    guard let item = items.first(where: { $0.id == key }) else { return }
    let file = item.file
    let background = item.background
    do {
      guard let client else { throw CalmLensError(code: CalmLensError.invalidConfig, message: "The uploader isn't configured") }
      update(key) { $0.progress = nil }
      let report: @Sendable (Int64, Int64) -> Void = { [weak self] bytesSent, totalBytes in
        let fraction: Double? = totalBytes > 0 ? min(1, max(0, Double(bytesSent) / Double(totalBytes))) : nil
        Task { @MainActor [weak self] in
          self?.update(key) {
            if $0.stage == .uploading { $0.progress = fraction }
          }
        }
      }
      var asset =
        if let background {
          try await uploadInBackground(key, file, background, onProgress: report)
        } else {
          try await file.withUpload { try await client.create($0, onProgress: report) }
        }
      update(key) { $0.stage = .checking }
      let deadline = Date().addingTimeInterval(Self.decisionTimeout)
      var delay = Self.firstCheckDelay
      while !asset.isSettled && Date() < deadline {
        try await Task.sleep(nanoseconds: UInt64(delay * 1_000_000_000))
        if let background {
          // CalmLens has the photo: a lost connection only delays its decision.
          do { asset = try await background.queue.retrieve(asset.id) } catch let error as CalmLensError where error.isRetryable {}
        } else {
          asset = try await client.retrieve(asset.id)
        }
        delay *= 2
      }
      if asset.classificationStatus == "failed" {
        await forget(key)
        update(key) {
          $0.stage = .failed
          // Trying again uploads the file as a new asset.
          if !$0.restored { $0.background = $0.background.map { BackgroundItem(queue: $0.queue) } }
        }
        onFailed(UploadFailure(file: file, errorCode: nil, assetId: asset.id))
        return
      }
      let settled = asset
      update(key) {
        $0.revealed = settled.decisionRevealed
        $0.decision = settled.decision
        $0.unmetFaceRequirement = settled.unmetFaceRequirement
        $0.assetId = settled.id
        $0.stage = .complete
      }
      file.cleanup()
      let result = UploadResult(
        assetId: asset.id, decision: asset.decision, file: file, unmetFaceRequirement: asset.unmetFaceRequirement)
      if asset.decision == "blocked" || asset.decision == "purged" || asset.unmetFaceRequirement != nil {
        await forget(key)
        onRejected(result)
      } else {
        onUploaded(result)
      }
    } catch is CancellationError {
      return
    } catch let failure as CalmLensError {
      if failure.code == CalmLensError.cancelled {
        // Cancelled where it uploads, as when the app clears its background uploads.
        if background != nil && !Task.isCancelled { items.removeAll { $0.id == key } }
        return
      }
      update(key) {
        $0.errorCode = failure.code
        $0.stage = .failed
      }
      // Shown once. One whose file is still here is kept until it's tried again or removed.
      if background?.restored == true { await forget(key) }
      onFailed(UploadFailure(file: file, errorCode: failure.code, assetId: items.first { $0.id == key }?.assetId))
    } catch {
      update(key) {
        $0.errorCode = CalmLensError.transportError
        $0.stage = .failed
      }
      onFailed(UploadFailure(file: file, errorCode: CalmLensError.transportError, assetId: items.first { $0.id == key }?.assetId))
    }
  }
}
#endif
