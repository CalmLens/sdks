#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI
import UniformTypeIdentifiers

/// How a photo's check went.
public enum EditorPhotoStatus: String, Sendable {
  case checking, accepted, refused

  /// How the photo editor shows a photo with this moderation decision. A check that failed has no
  /// decision: use `refused` yourself when the asset's classification failed.
  public init(decision: String?) {
    switch decision {
    case "allowed", "limited": self = .accepted
    case "age-restricted", "blocked", "purged": self = .refused
    default: self = .checking
    }
  }
}

/// A saved photo in a ``CalmLensPhotoEditor``.
public struct EditorPhoto: Sendable, Equatable, Identifiable {
  /// Your ID for the photo. Use its asset ID, so an upload is replaced by the saved photo.
  public var id: String
  /// Leave it out for a photo that can't be delivered.
  public var url: String?
  public var alt: String?
  public var status: EditorPhotoStatus
  /// Your own note in place of the usual one for its status.
  public var statusText: String?

  public init(id: String, url: String? = nil, alt: String? = nil, status: EditorPhotoStatus = .accepted, statusText: String? = nil) {
    self.id = id
    self.url = url
    self.alt = alt
    self.status = status
    self.statusText = statusText
  }
}

/// A profile's photos: add, remove and reorder them, with each one checked as it uploads. The first
/// is the main photo.
///
/// Accessibility identifiers follow the SDK's UI contract: `photos.photo.<id>` with `.main`,
/// `.status`, `.remove`, `.earlier` and `.later`, `photos.upload.<n>` with `.status`, `.retry`
/// and `.remove`, `photos.add` and `photos.error`.
public struct CalmLensPhotoEditor: View {
  @StateObject private var model: PhotoEditorModel
  @StateObject private var webCheck: WebViewHumanCheck
  @State private var choosing = false
  @State private var source: CalmLensFileSource?
  private let configuration: PhotoEditorConfiguration
  private let uploaderId: String
  private let token: String?
  private let getToken: (@Sendable () async throws -> String)?
  private let tokenURL: String?
  private let projectId: String?
  private let accept: String
  private let baseURL: String?
  private let cdnBaseURL: String?
  private let humanCheck: (any HumanCheck)?
  private let transport: (any CalmLensTransport)?
  private let imageLoader: (any CalmLensImageLoader)?
  private let filePicker: (any CalmLensFilePicker)?
  private let background: Bool
  @Environment(\.calmLensImageLoader) private var envImageLoader
  @Environment(\.calmLensBaseURL) private var envBaseURL
  @Environment(\.calmLensCDNBaseURL) private var envCDNBaseURL
  @Environment(\.calmLensTransport) private var envTransport

  /// - Parameters:
  ///   - photos: the saved photos, in order. The first is the main photo
  ///   - uploaderId: the uploader new photos go through
  ///   - maxPhotos: how many photos there can be
  ///   - label: the accessible name of the list of photos
  ///   - accept: the file types to offer, comma-separated: asset types, MIME types or extensions, such as `image` or `.png,.jpg`
  ///   - messages: the editor's own text
  ///   - uploaderMessages: the text for each upload's progress and outcome, such as `face-detection/too-few`
  ///   - filePicker: your app's picker, in place of the system's
  ///   - background: lets uploads carry on after the person leaves the view or the app. When the view
  ///     opens again it shows those still going, and gives `onAdd` those that finished, so `onAdd` must
  ///     accept a photo your webhook already added. Your client tokens must name the end user (`author`):
  ///     the view shows an upload again only to the person who added it. Files go through iOS's own
  ///     background session, not `transport`. See ``handleBackgroundEvents(forSession:completionHandler:)``
  ///     and ``clearBackgroundUploads()``
  ///   - onAdd: an upload finished and wasn't refused. Save it, then pass it in `photos`. Its
  ///     decision can still be pending
  ///   - onReorder: saves a new order. An error puts the old one back and shows its description
  public init(photos: [EditorPhoto], uploaderId: String, token: String? = nil, getToken: (@Sendable () async throws -> String)? = nil,
    tokenURL: String? = nil, projectId: String? = nil, maxPhotos: Int = 6, label: String? = nil, disabled: Bool = false, accept: String = "image/*",
    baseURL: String? = nil, cdnBaseURL: String? = nil, messages: CalmLensMessages = .photos, uploaderMessages: CalmLensMessages = .uploader,
    humanCheck: (any HumanCheck)? = nil, transport: (any CalmLensTransport)? = nil, imageLoader: (any CalmLensImageLoader)? = nil,
    filePicker: (any CalmLensFilePicker)? = nil, background: Bool = false,
    onAdd: (@MainActor (UploadResult) async throws -> Void)? = nil,
    onRemove: (@MainActor (EditorPhoto) async throws -> Void)? = nil,
    onReorder: (@MainActor ([String]) async throws -> Void)? = nil,
    onError: (@MainActor (any Error) -> Void)? = nil)
  {
    let webCheck = WebViewHumanCheck(cdnBaseURL: cdnBaseURL ?? WebViewHumanCheck.defaultCDNBaseURL, projectId: projectId)
    _webCheck = StateObject(wrappedValue: webCheck)
    _model = StateObject(wrappedValue: PhotoEditorModel(client: nil))
    configuration = PhotoEditorConfiguration(photos: photos, maxPhotos: maxPhotos, label: label, disabled: disabled, messages: messages,
      uploaderMessages: uploaderMessages, onAdd: onAdd, onRemove: onRemove, onReorder: onReorder, onError: onError)
    self.uploaderId = uploaderId
    self.token = token
    self.getToken = getToken
    self.tokenURL = tokenURL
    self.projectId = projectId
    self.accept = accept
    self.baseURL = baseURL
    self.cdnBaseURL = cdnBaseURL
    self.humanCheck = humanCheck
    self.transport = transport
    self.imageLoader = imageLoader
    self.filePicker = filePicker
    self.background = background
  }

  /// Call from `application(_:handleEventsForBackgroundURLSession:completionHandler:)` when a photo editor
  /// uploads in the background. Returns false, without keeping the handler, for another session's identifier.
  @discardableResult
  public static func handleBackgroundEvents(forSession identifier: String, completionHandler: @escaping () -> Void) -> Bool {
    guard let uploads = PhotoUploadSessions.uploads(session: identifier) else { return false }
    return uploads.handleEvents(forSession: identifier, completionHandler: completionHandler)
  }

  /// Cancels and forgets every background upload of the app's photo editors. Call it when someone signs
  /// out, before anyone else can sign in.
  public static func clearBackgroundUploads() async {
    for identifier in CalmLensBackgroundUploads.storedSessions() { await PhotoUploadSessions.uploads(session: identifier)?.clear() }
  }

  private var accepted: AcceptedTypes { AcceptedTypes(accept) }
  private var sources: [CalmLensFileSource] { accepted.available(CalmLensFileSource.allCases) }

  public var body: some View {
    let resolvedBase = baseURL ?? envBaseURL
    let resolvedCDN = cdnBaseURL ?? envCDNBaseURL
    VStack(spacing: 0) {
      if humanCheck == nil { CalmLensHumanCheckHost(webCheck) }
      PhotoEditorContent(model: model, uploads: model.uploads, configuration: configuration, imageLoader: imageLoader ?? envImageLoader) {
        if let filePicker {
          Task { model.add(await filePicker.pick(from: .photos, multiple: true, accept: accepted.contentTypes), configuration) }
        } else if sources.count > 1 {
          choosing = true
        } else {
          source = sources.first
        }
      }
      .confirmationDialog(configuration.messages["add"], isPresented: $choosing) {
        ForEach(sources, id: \.self) { choice in
          Button(configuration.uploaderMessages[PickerContent.label(choice)]) { source = choice }
        }
      }
    }
    .siteStyle(model.uploads.siteTheme)
    .fileSources($source, multiple: true, maxCount: max(1, model.free(configuration)), types: accepted) { model.add($0, configuration) }
    .task(id: "\(uploaderId)|\(token ?? "")|\(tokenURL ?? "")|\(projectId ?? "")|\(resolvedBase ?? "")|\(resolvedCDN)|\(background)") {
      let client = try? CalmLensAppClient(uploaderId: uploaderId, token: token, getToken: getToken, tokenURL: tokenURL, projectId: projectId,
        baseURL: resolvedBase, cdnBaseURL: resolvedCDN, humanCheck: humanCheck ?? webCheck, transport: transport ?? envTransport)
      model.use(client)
      // Without somewhere to keep them, photos upload as they do with `background` off.
      let uploads = background ? client.flatMap { PhotoUploadSessions.uploads(client: $0, baseURL: resolvedBase) } : nil
      model.uploads.background = uploads
      async let theme: Void = model.uploads.loadTheme()
      if let client, let uploads {
        await uploads.use(client)
        await model.uploads.restore()
      }
      await theme
    }
    .onDisappear { model.uploads.detach() }
  }
}

/// The background uploads of the app's photo editors: a session for each uploader and API, apart from any
/// the app makes for itself. Its identifier says which, so iOS can wake the app for it before a view opens.
@MainActor
enum PhotoUploadSessions {
  private static let prefix = "com.calmlens.photo-editor."
  private static var open: [String: CalmLensBackgroundUploads] = [:]

  static func identifier(uploaderId: String, baseURL: String?) -> String {
    prefix + uploaderId + (baseURL.map { "." + CdnUrls.encodeComponent($0) } ?? "")
  }

  static func uploads(client: CalmLensAppClient, baseURL: String?) -> CalmLensBackgroundUploads? {
    uploads(identifier(uploaderId: client.uploaderId, baseURL: baseURL), client)
  }

  /// Those of a session an earlier launch may have made, or nil when it isn't a photo editor's.
  static func uploads(session identifier: String) -> CalmLensBackgroundUploads? {
    guard let (uploaderId, baseURL) = uploader(identifier) else { return nil }
    // Until a view brings its own client, nothing here can fetch a token.
    let client = try? CalmLensAppClient(uploaderId: uploaderId, getToken: { throw CalmLensBackgroundUploads.noTokens }, baseURL: baseURL)
    return client.flatMap { uploads(identifier, $0) }
  }

  static func uploader(_ identifier: String) -> (uploaderId: String, baseURL: String?)? {
    guard identifier.hasPrefix(prefix) else { return nil }
    let parts = identifier.dropFirst(prefix.count).split(separator: ".", maxSplits: 1).map(String.init)
    guard let uploaderId = parts.first else { return nil }
    return (uploaderId, parts.count > 1 ? parts[1].removingPercentEncoding : nil)
  }

  private static func uploads(_ identifier: String, _ client: CalmLensAppClient) -> CalmLensBackgroundUploads? {
    if let uploads = open[identifier] { return uploads }
    let uploads = try? CalmLensBackgroundUploads(client: client, sessionIdentifier: identifier)
    open[identifier] = uploads
    return uploads
  }
}

struct PhotoEditorConfiguration {
  var photos: [EditorPhoto]
  var maxPhotos: Int
  var label: String?
  var disabled: Bool
  var messages: CalmLensMessages
  var uploaderMessages: CalmLensMessages
  var onAdd: (@MainActor (UploadResult) async throws -> Void)?
  var onRemove: (@MainActor (EditorPhoto) async throws -> Void)?
  var onReorder: (@MainActor ([String]) async throws -> Void)?
  var onError: (@MainActor (any Error) -> Void)?
}

@MainActor
final class PhotoEditorModel: ObservableObject {
  let uploads: UploaderModel
  @Published private(set) var error: String?
  @Published private(set) var removing: Set<String> = []
  /// The order on screen while a move is being saved, and the photos it reorders.
  @Published private var order: (base: [EditorPhoto], ids: [String])?
  /// The photos there were when each upload was saved: it shows until they change.
  @Published private var saved: [Int: [EditorPhoto]] = [:]
  /// What the app last gave the view, for an upload that finishes later.
  private var latest: PhotoEditorConfiguration?

  init(client: CalmLensAppClient?) {
    uploads = UploaderModel(client: client, onUploaded: { _ in }, onRejected: { _ in })
    uploads.onUploaded = { [weak self] result in Task { await self?.save(result) } }
  }

  func use(_ client: CalmLensAppClient?) { uploads.use(client) }

  /// Keeps the app's newest photos and callbacks. The view calls it each time it draws.
  func sync(_ editor: PhotoEditorConfiguration) { latest = editor }

  /// The saved photos, in the order on screen.
  func photos(_ editor: PhotoEditorConfiguration) -> [EditorPhoto] {
    guard let order, order.base == editor.photos else { return editor.photos }
    return order.ids.compactMap { id in editor.photos.first { $0.id == id } }
  }

  /// The uploads `photos` doesn't have yet.
  func pending(_ editor: PhotoEditorConfiguration) -> [UploadItem] {
    uploads.items.filter { item in
      if let base = saved[item.id], base != editor.photos { return false }
      return !editor.photos.contains { $0.id == item.assetId }
    }
  }

  func free(_ editor: PhotoEditorConfiguration) -> Int { max(0, editor.maxPhotos - editor.photos.count - pending(editor).count) }

  /// Lets go of what `photos` has now.
  func settle(_ editor: PhotoEditorConfiguration) {
    let shown = Set(pending(editor).map(\.id))
    for item in uploads.items where !shown.contains(item.id) { drop(item.id) }
    if let order, order.base != editor.photos { self.order = nil }
  }

  private func drop(_ key: Int) {
    saved[key] = nil
    uploads.remove(key)
  }

  private func fail(_ failure: any Error, _ editor: PhotoEditorConfiguration, _ key: String) {
    let text = failureText(failure, editor.messages, fallback: editor.messages[key])
    error = text
    announce(text)
    editor.onError?(failure)
  }

  func add(_ files: [PickedFile], _ editor: PhotoEditorConfiguration) {
    guard !editor.disabled else { return }
    let free = free(editor)
    error = files.count > free ? editor.uploaderMessages.format("file/too-many", ["limit": free]) : nil
    files.dropFirst(free).forEach { $0.cleanup() }
    uploads.add(Array(files.prefix(free)))
  }

  private func save(_ result: UploadResult) async {
    guard let editor = latest, let key = uploads.items.first(where: { $0.assetId == result.assetId })?.id else { return }
    do {
      try await editor.onAdd?(result)
      saved[key] = editor.photos
      await uploads.forget(key)
    } catch {
      drop(key)
      fail(error, latest ?? editor, "saveFailed")
    }
  }

  func remove(_ photo: EditorPhoto, _ editor: PhotoEditorConfiguration) async {
    guard removing.insert(photo.id).inserted else { return }
    error = nil
    do { try await editor.onRemove?(photo) } catch { fail(error, editor, "removeFailed") }
    removing.remove(photo.id)
  }

  func move(_ id: String, to target: Int, _ editor: PhotoEditorConfiguration) async {
    var ids = photos(editor).map(\.id)
    guard let from = ids.firstIndex(of: id), ids.indices.contains(target), from != target else { return }
    ids.remove(at: from)
    ids.insert(id, at: target)
    order = (editor.photos, ids)
    error = nil
    announce(editor.messages.format("moved", ["number": target + 1, "total": ids.count]))
    do {
      try await editor.onReorder?(ids)
    } catch {
      if order?.ids == ids { order = nil }
      fail(error, editor, "moveFailed")
    }
  }
}

struct PhotoEditorContent: View {
  @ObservedObject var model: PhotoEditorModel
  @ObservedObject var uploads: UploaderModel
  let configuration: PhotoEditorConfiguration
  let imageLoader: any CalmLensImageLoader
  let choose: () -> Void

  @Environment(\.calmLensStyle) private var style
  @Environment(\.dynamicTypeSize) private var textSize

  private var messages: CalmLensMessages { configuration.messages }

  /// Fewer photos to a row with larger text, so a photo's note doesn't cover its buttons.
  private var columns: Int { textSize >= .accessibility4 ? 1 : textSize.isAccessibilitySize ? 2 : 3 }

  var body: some View {
    let _ = model.sync(configuration)
    let photos = model.photos(configuration)
    let pending = model.pending(configuration)
    let free = model.free(configuration)
    VStack(alignment: .leading, spacing: 10) {
      LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 10), count: columns), spacing: 10) {
        ForEach(Array(photos.enumerated()), id: \.element.id) { index, photo in saved(photo, index, photos.count) }
        ForEach(pending) { upload($0) }
        if free > 0 { addSlot(first: photos.isEmpty && pending.isEmpty) }
        if free > 1 { ForEach(1..<free, id: \.self) { _ in emptySlot } }
      }
      .accessibilityElement(children: .contain)
      .accessibilityLabel(configuration.label ?? messages["label"])
      if let error = model.error { ProblemText(error, id: "photos.error") }
    }
    .onChange(of: configuration.photos) { _ in model.settle(configuration) }
  }

  private func slot<Content: View>(refused: Bool = false, @ViewBuilder _ content: () -> Content) -> some View {
    style.surface
      .aspectRatio(3 / 4, contentMode: .fit)
      .overlay(content: content)
      .clipShape(RoundedRectangle(cornerRadius: style.radius))
      .contentShape(RoundedRectangle(cornerRadius: style.radius))
      .overlay(RoundedRectangle(cornerRadius: style.radius).strokeBorder(refused ? style.dangerBorder : style.border).allowsHitTesting(false))
  }

  private func saved(_ photo: EditorPhoto, _ index: Int, _ total: Int) -> some View {
    let tag = "photos.photo.\(photo.id)"
    let number = ["number": index + 1]
    let canMove = configuration.onReorder != nil && total > 1
    let note = photo.statusText ?? (photo.status == .accepted ? nil : messages[photo.status.rawValue])
    let tile = slot(refused: photo.status == .refused) {
      ZStack {
        if safeMediaURL(photo.url) == nil {
          Image(systemName: "photo").font(.title2).foregroundStyle(style.muted).accessibilityHidden(true)
        }
        // As an overlay the picture takes the tile's size. A wide one would stretch the tile instead,
        // and push the buttons out of view.
        Color.clear
          .overlay { RemoteImage(url: safeMediaURL(photo.url)?.absoluteString, loader: imageLoader, fills: true) }
          .clipped()
          // What's cropped off would still take taps meant for the next tile's buttons.
          .allowsHitTesting(false)
          .accessibilityElement()
          .accessibilityLabel(photo.alt ?? messages.format("photo", number))
          .accessibilityAddTraits(.isImage)
          .accessibilityIdentifier(tag)
        VStack(spacing: 0) {
          HStack(alignment: .top) {
            Spacer(minLength: 0)
            if configuration.onRemove != nil {
              action("xmark", messages.format("remove", number), disabled: model.removing.contains(photo.id)) {
                Task { await model.remove(photo, configuration) }
              }
              .accessibilityIdentifier("\(tag).remove")
            }
          }
          Spacer(minLength: 0)
          if canMove {
            HStack {
              action("chevron.backward", messages.format("earlier", number), disabled: index == 0) { move(photo.id, index - 1) }
                .accessibilityIdentifier("\(tag).earlier")
              Spacer(minLength: 0)
              action("chevron.forward", messages.format("later", number), disabled: index == total - 1) { move(photo.id, index + 1) }
                .accessibilityIdentifier("\(tag).later")
            }
          }
          if index == 0 { strip { Text(messages["main"]).fontWeight(.semibold).accessibilityIdentifier("\(tag).main") } }
          if let note { strip { Text(note).accessibilityIdentifier("\(tag).status") } }
        }
      }
    }
    return Group {
      if canMove && !configuration.disabled {
        tile.draggable(photo.id).dropDestination(for: String.self) { dropped, _ in
          guard let id = dropped.first, id != photo.id, configuration.photos.contains(where: { $0.id == id }) else { return false }
          move(id, index)
          return true
        }
      } else {
        tile
      }
    }
  }

  private func move(_ id: String, _ target: Int) { Task { await model.move(id, to: target, configuration) } }

  private func upload(_ item: UploadItem) -> some View {
    let tag = "photos.upload.\(item.id)"
    let busy = item.stage == .uploading || item.stage == .checking
    let refused = item.stage == .failed || (item.stage == .complete && (item.isBlocked || item.unmetFaceRequirement != nil))
    let canRetry = item.stage == .failed && !item.restored && item.errorCode?.hasPrefix("file/") != true
    return slot(refused: refused) {
      ZStack {
        PickedPreview(file: item.file)
        VStack(spacing: 0) {
          HStack {
            if busy { ProgressView().controlSize(.small).padding(6).background(.regularMaterial, in: Circle()).padding(6) }
            Spacer(minLength: 0)
            action("xmark", configuration.uploaderMessages.format(busy ? "cancel" : "remove", ["name": item.file.name])) { uploads.remove(item.id) }
              .accessibilityIdentifier("\(tag).remove")
          }
          Spacer(minLength: 0)
          strip {
            VStack(spacing: 4) {
              Text(refused || busy ? item.message(configuration.uploaderMessages) : messages["checking"]).accessibilityIdentifier("\(tag).status")
              if canRetry {
                Button(messages["retry"]) { uploads.retry(item.id) }
                  .buttonStyle(.borderless)
                  .fontWeight(.semibold)
                  .tint(style.accent)
                  .accessibilityIdentifier("\(tag).retry")
              }
            }
          }
        }
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityIdentifier(tag)
  }

  private func addSlot(first: Bool) -> some View {
    Button(action: choose) {
      VStack(spacing: 6) {
        Image(systemName: "plus").font(.title2).accessibilityHidden(true)
        Text(messages[first ? "addMain" : "add"]).font(.footnote).multilineTextAlignment(.center)
      }
      .foregroundStyle(configuration.disabled ? style.muted : style.accent)
      .padding(6)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .disabled(configuration.disabled)
    .accessibilityIdentifier("photos.add")
    .aspectRatio(3 / 4, contentMode: .fit)
    .background(style.surface, in: RoundedRectangle(cornerRadius: style.radius))
    .overlay(dashed)
  }

  private var emptySlot: some View {
    Color.clear.aspectRatio(3 / 4, contentMode: .fit).overlay(dashed).accessibilityHidden(true)
  }

  private var dashed: some View {
    RoundedRectangle(cornerRadius: style.radius).strokeBorder(style.border, style: StrokeStyle(lineWidth: 1, dash: [6, 4])).allowsHitTesting(false)
  }

  private func strip<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
    content().font(.caption).foregroundStyle(.primary).multilineTextAlignment(.center).padding(6).frame(maxWidth: .infinity).background(.regularMaterial)
  }

  private func action(_ symbol: String, _ label: String, disabled: Bool = false, _ run: @escaping () -> Void) -> some View {
    Button(action: run) {
      Image(systemName: symbol)
        .font(.caption.weight(.semibold))
        .foregroundStyle(disabled || configuration.disabled ? .secondary : .primary)
        .frame(width: 28, height: 28)
        .background(.regularMaterial, in: Circle())
        .padding(8)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .disabled(disabled || configuration.disabled)
    .accessibilityLabel(label)
  }
}

/// A picked photo, before it has an address.
private struct PickedPreview: View {
  let file: PickedFile
  @State private var image: PlatformImage?

  var body: some View {
    GeometryReader { proxy in
      if let image {
        #if os(macOS)
          Image(nsImage: image).resizable().scaledToFill().frame(width: proxy.size.width, height: proxy.size.height)
        #else
          Image(uiImage: image).resizable().scaledToFill().frame(width: proxy.size.width, height: proxy.size.height)
        #endif
      }
    }
    .allowsHitTesting(false)
    .accessibilityElement()
    .accessibilityLabel(file.name)
    .accessibilityAddTraits(.isImage)
    .task { image = await file.thumbnail() }
  }
}

extension PickedFile {
  /// The picture at a size to show in a list, or nil when it isn't one.
  func thumbnail() async -> PlatformImage? {
    let data: Data?
    switch source {
    case .data(let bytes): data = bytes
    case .url(let url):
      let scoped = url.startAccessingSecurityScopedResource()
      defer { if scoped { url.stopAccessingSecurityScopedResource() } }
      data = try? Data(contentsOf: url, options: .mappedIfSafe)
    }
    return data.flatMap { URLSessionImageLoader.decodeImage(from: $0, maxPixelSize: 600) }
  }
}

extension EditorPhoto {
  init?(json: JSONValue) {
    guard let id = json["id"]?.string else { return nil }
    self.init(id: id, url: json["url"]?.string, alt: json["alt"]?.string,
      status: json["status"]?.string.flatMap(EditorPhotoStatus.init(rawValue:)) ?? .accepted, statusText: json["statusText"]?.string)
  }
}
#endif
