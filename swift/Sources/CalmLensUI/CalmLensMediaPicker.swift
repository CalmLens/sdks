#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI

/// Lets the reader choose one or several of a project's assets: its folders, a search across every
/// folder, and a grid of files to choose from. It returns each chosen asset's ID and CDN URL, to
/// show with ``CalmLensAsset`` or keep. It lists with a client token (`clct_…`) with `read`
/// capability your server signs for the project (`clientTokens.sign`), never an API key.
///
/// With an uploader of the project, the reader can also add new files: a photo or video from the
/// camera, the photo library, or the system's document picker, which holds the device's files and
/// its cloud drives. Each uploads through the uploader, and the picker chooses it once moderation
/// allows it for everyone. Taking photos needs `NSCameraUsageDescription` in your app's
/// Info.plist, and videos `NSMicrophoneUsageDescription` too.
///
/// Accessibility identifiers follow the SDK's UI contract: `picker.search`, `picker.crumb.<n>`,
/// `picker.folder.<n>`, `picker.asset.<id>` with `.name`, `picker.status`, `picker.retry`,
/// `picker.load-more`, `picker.count`, `picker.select`, `picker.cancel` and `picker.add.<source>`,
/// with the uploader's `uploader.file.<n>` rows for uploads it doesn't list yet.
public struct CalmLensMediaPicker: View {
  @StateObject private var model: PickerModel
  @StateObject private var webCheck: WebViewHumanCheck
  @State private var adding: CalmLensFileSource?
  private let projectId: String
  private let token: String?
  private let getToken: (@Sendable () async throws -> String)?
  private let tokenURL: String?
  private let folderId: String?
  private let uploaderId: String?
  private let baseURL: String?
  private let cdnBaseURL: String?
  private let humanCheck: (any HumanCheck)?
  private let transport: (any CalmLensTransport)?
  private let messages: CalmLensMessages
  private let imageLoader: (any CalmLensImageLoader)?
  private let usesWebCheck: Bool
  private let filePicker: (any CalmLensFilePicker)?
  @Environment(\.calmLensImageLoader) private var envImageLoader
  @Environment(\.calmLensBaseURL) private var envBaseURL
  @Environment(\.calmLensCDNBaseURL) private var envCDNBaseURL
  @Environment(\.calmLensTransport) private var envTransport

  /// - Parameters:
  ///   - projectId: the project whose assets are listed
  ///   - token: a client token (`clct_…`) with `read` (and optional `upload`) capability from your server (`clientTokens.sign`)
  ///   - getToken: fetches a fresh client token from your server, when there's no `token` and once it expires
  ///   - tokenURL: an endpoint on your server that answers a `POST` of `{ projectId }` with `{ token }`
  ///   - multiple: whether the reader can choose several assets
  ///   - maxSelected: the most assets that can be chosen with `multiple`
  ///   - accept: the file types to list, as in an HTML `accept` attribute: `image/*`, `video/mp4`
  ///   - folderId: the folder ID shown first, nil for the token's root folder or the project root
  ///   - uploaderId: an uploader of the project, to let the reader add new files through it
  ///   - sources: where the reader can add files from, with an uploader; the camera shows only on
  ///     devices that have one
  ///   - filePicker: picks the files in place of the system's pickers
  ///   - onSelect: called with the chosen assets when the reader presses the select button
  ///   - onCancel: called when the reader presses the cancel button, which shows only with it
  ///   - onSelectionChange: called whenever the chosen assets change
  public init(projectId: String, token: String? = nil, getToken: (@Sendable () async throws -> String)? = nil,
    tokenURL: String? = nil, multiple: Bool = false, maxSelected: Int? = nil, accept: String? = nil,
    folderId: String? = nil, uploaderId: String? = nil,
    sources: [CalmLensFileSource] = CalmLensFileSource.allCases, baseURL: String? = nil,
    cdnBaseURL: String? = nil, messages: CalmLensMessages = .uploader,
    humanCheck: (any HumanCheck)? = nil, transport: (any CalmLensTransport)? = nil,
    imageLoader: (any CalmLensImageLoader)? = nil, filePicker: (any CalmLensFilePicker)? = nil,
    onSelect: @escaping ([PickedAsset]) -> Void, onCancel: (() -> Void)? = nil, onSelectionChange: (([PickedAsset]) -> Void)? = nil)
  {
    let effectiveCDN = cdnBaseURL ?? WebViewHumanCheck.defaultCDNBaseURL
    let webCheck = WebViewHumanCheck(cdnBaseURL: effectiveCDN, projectId: projectId)
    _webCheck = StateObject(wrappedValue: webCheck)
    let client = try? CalmLensPickerClient(projectId: projectId, token: token, getToken: getToken, tokenURL: tokenURL, baseURL: baseURL,
      transport: transport)
    let uploader = uploaderId.flatMap {
      try? CalmLensAppClient(uploaderId: $0, token: token, getToken: getToken, tokenURL: tokenURL, projectId: projectId, baseURL: baseURL,
        cdnBaseURL: effectiveCDN, humanCheck: humanCheck ?? webCheck, transport: transport)
    }
    // The system's pickers offer only what the device has; an app's own picker offers every source.
    let offered = filePicker == nil ? AcceptedTypes(accept).available(sources) : sources
    _model = StateObject(wrappedValue: PickerModel(client: client, multiple: multiple, maxSelected: maxSelected, accept: accept,
      folderId: folderId, uploads: uploaderId != nil, uploader: uploader, sources: uploaderId == nil ? [] : offered, onSelect: onSelect,
      onCancel: onCancel,
      onSelectionChange: onSelectionChange))
    self.projectId = projectId
    self.token = token
    self.getToken = getToken
    self.tokenURL = tokenURL
    self.folderId = folderId
    self.uploaderId = uploaderId
    self.baseURL = baseURL
    self.cdnBaseURL = cdnBaseURL
    self.humanCheck = humanCheck
    self.transport = transport
    self.messages = messages
    self.imageLoader = imageLoader
    usesWebCheck = uploaderId != nil && humanCheck == nil
    self.filePicker = filePicker
  }

  public var body: some View {
    let resolvedBase = baseURL ?? envBaseURL
    let resolvedCDN = cdnBaseURL ?? envCDNBaseURL
    let resolvedTransport = transport ?? envTransport
    VStack(spacing: 0) {
      if usesWebCheck { CalmLensHumanCheckHost(webCheck) }
      PickerContent(model: model, messages: messages, imageLoader: imageLoader ?? envImageLoader) { source in
        if let filePicker {
          Task { model.upload(await filePicker.pick(from: source, multiple: model.multiple, accept: model.types.contentTypes)) }
        } else {
          adding = source
        }
      }
    }
    .fileSources($adding, multiple: model.multiple, maxCount: model.maxSelected, types: model.types) { model.upload($0) }
    .task(id: "\(projectId)|\(token ?? "")|\(tokenURL ?? "")|\(folderId ?? "")|\(uploaderId ?? "")|\(resolvedBase ?? "")|\(resolvedCDN)") {
      model.configureClient(
        projectId: projectId,
        token: token,
        getToken: getToken,
        tokenURL: tokenURL,
        folderId: folderId,
        uploaderId: uploaderId,
        baseURL: resolvedBase,
        cdnBaseURL: resolvedCDN,
        humanCheck: humanCheck ?? webCheck,
        transport: resolvedTransport
      )
      await model.loadIfNeeded()
    }
  }
}

/// The picker's state: the folder or search shown, its assets and folders, and the choice.
@MainActor
final class PickerModel: ObservableObject {
  static let searchDelay: UInt64 = 250_000_000

  private var client: CalmLensPickerClient?
  private var configuredKey: String?
  let multiple: Bool
  let maxSelected: Int?
  private let accept: String?
  let types: AcceptedTypes
  /// Uploads the files the reader adds, when the picker has an uploader.
  private(set) var uploads: UploaderModel?
  /// Where the reader can add files from; none without an uploader.
  let sources: [CalmLensFileSource]
  private let onSelect: ([PickedAsset]) -> Void
  let onCancel: (() -> Void)?
  private let onSelectionChange: (([PickedAsset]) -> Void)?

  @Published private(set) var rootFolderId: String?
  @Published private(set) var trail: [PickerFolder] = []
  @Published private(set) var search = ""
  @Published private(set) var items: [PickedAsset] = []
  @Published private(set) var folders: [PickerFolder] = []
  @Published private(set) var cursor: String?
  @Published private(set) var loading = false
  @Published private(set) var errorCode: String?
  @Published private(set) var selected: [PickedAsset] = []
  private var started = false
  private var generation = 0
  private var searchTask: Task<Void, Never>?

  init(client: CalmLensPickerClient?, multiple: Bool, maxSelected: Int?, accept: String?, folderId: String? = nil,
    uploads: Bool = false, uploader: CalmLensAppClient? = nil, sources: [CalmLensFileSource] = [],
    onSelect: @escaping ([PickedAsset]) -> Void,
    onCancel: (() -> Void)?, onSelectionChange: (([PickedAsset]) -> Void)?)
  {
    self.client = client
    self.multiple = multiple
    self.maxSelected = maxSelected
    self.accept = accept
    types = AcceptedTypes(accept)
    self.sources = sources
    self.rootFolderId = folderId
    self.onSelect = onSelect
    self.onCancel = onCancel
    self.onSelectionChange = onSelectionChange
    // Without a client the uploader isn't configured, and its rows say so.
    if uploads {
      self.uploads = UploaderModel(client: uploader, onUploaded: { [weak self] result in
        Task { await self?.uploaded(result) }
      }, onRejected: { _ in })
    }
  }

  func configureClient(projectId: String, token: String?, getToken: (@Sendable () async throws -> String)?, tokenURL: String?,
    folderId: String?, uploaderId: String?, baseURL: String?, cdnBaseURL: String, humanCheck: any HumanCheck,
    transport: (any CalmLensTransport)?)
  {
    let key = "\(projectId)|\(token ?? "")|\(tokenURL ?? "")|\(folderId ?? "")|\(uploaderId ?? "")|\(baseURL ?? "")|\(cdnBaseURL)"
    guard key != configuredKey else { return }
    configuredKey = key
    if rootFolderId != folderId {
      rootFolderId = folderId
      trail = []
    }
    if let rebuilt = try? CalmLensPickerClient(projectId: projectId, token: token, getToken: getToken, tokenURL: tokenURL, baseURL: baseURL,
      transport: transport)
    {
      client = rebuilt
    }
    if let uploaderId {
      uploads?.configure(uploaderId: uploaderId, token: token, getToken: getToken, tokenURL: tokenURL, projectId: projectId,
        baseURL: baseURL, cdnBaseURL: cdnBaseURL, humanCheck: humanCheck, transport: transport,
        onUploaded: { [weak self] result in Task { await self?.uploaded(result) } }, onRejected: { _ in }, onFailed: { _ in })
    }
  }

  /// Uploads the files the reader added.
  func upload(_ files: [PickedFile]) {
    uploads?.add(files)
  }

  /// Offers an upload once the picker lists it, chosen as if the reader tapped it; an upload it
  /// doesn't list, because moderation hasn't allowed it for everyone or it's outside the picker's
  /// folder or types, keeps its row, which says so.
  func uploaded(_ result: UploadResult) async {
    guard let uploads, let client else { return }
    let shown = uploads.items.first { $0.assetId == result.assetId }
    // A decision the reader sees that isn't allowed is never listed: its row already says why.
    if let shown, shown.revealed, shown.decision != "allowed" { return }
    let found = try? await client.list(PickerQuery(ids: [result.assetId], accept: accept))
    guard let asset = found?.items.first(where: { $0.id == result.assetId }) else {
      uploads.unlisted(result.assetId)
      return
    }
    if !items.contains(where: { $0.id == asset.id }) { items.insert(asset, at: 0) }
    uploads.listed(asset.id)
    if !isSelected(asset) { toggle(asset) }
  }

  var currentFolderId: String? { trail.last?.id ?? rootFolderId }

  func loadIfNeeded() async {
    if started { return }
    started = true
    await load()
  }

  func load(more: Bool = false) async {
    generation += 1
    let current = generation
    loading = true
    errorCode = nil
    if !more {
      items = []
      folders = []
      cursor = nil
    }
    guard let client else {
      loading = false
      errorCode = "client-token/missing"
      return
    }
    do {
      let page = try await client.list(PickerQuery(folderId: currentFolderId, search: search, accept: accept, cursor: more ? cursor : nil))
      guard current == generation else { return }
      let known = Set(items.map(\.id))
      items += page.items.filter { !known.contains($0.id) }
      if !more { folders = search.isEmpty ? page.folders : [] }
      cursor = page.nextCursor
    } catch {
      guard current == generation else { return }
      errorCode = (error as? CalmLensError)?.code ?? CalmLensError.transportError
    }
    loading = false
  }

  func open(_ folder: PickerFolder) {
    searchTask?.cancel()
    trail.append(folder)
    search = ""
    Task { await load() }
  }

  func openCrumb(_ index: Int?) {
    searchTask?.cancel()
    if let index {
      trail = Array(trail.prefix(index + 1))
    } else {
      trail = []
    }
    search = ""
    Task { await load() }
  }

  /// Searches every folder for `text` once the reader stops typing.
  func setSearch(_ text: String) {
    search = text
    searchTask?.cancel()
    searchTask = Task {
      try? await Task.sleep(nanoseconds: Self.searchDelay)
      if Task.isCancelled { return }
      await load()
    }
  }

  func isSelected(_ asset: PickedAsset) -> Bool { selected.contains { $0.id == asset.id } }

  func toggle(_ asset: PickedAsset) {
    if isSelected(asset) {
      selected.removeAll { $0.id == asset.id }
    } else if !multiple {
      selected = [asset]
    } else if maxSelected.map({ selected.count < $0 }) ?? true {
      selected.append(asset)
    } else {
      return
    }
    onSelectionChange?(selected)
  }

  func choose() {
    if !selected.isEmpty { onSelect(selected) }
  }
}

struct PickerContent: View {
  @ObservedObject var model: PickerModel
  let messages: CalmLensMessages
  let imageLoader: any CalmLensImageLoader
  /// Asks for files from a source, to upload.
  let add: (CalmLensFileSource) -> Void

  @Environment(\.calmLensStyle) private var style

  private var status: String? {
    if model.loading { return messages["pickerLoading"] }
    if let code = model.errorCode { return messages.has(code) ? messages[code] : messages["pickerFailed"] }
    if model.items.isEmpty { return model.search.isEmpty ? messages["pickerEmpty"] : messages["pickerNoMatches"] }
    return nil
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      HStack(spacing: 8) {
        TextField(messages["pickerSearch"], text: Binding(get: { model.search }, set: { model.setSearch($0) }))
          .textFieldStyle(.roundedBorder)
          .accessibilityLabel(messages["pickerSearch"])
          .accessibilityIdentifier("picker.search")
        if !model.sources.isEmpty { sourceButtons }
      }
      crumbs
      if !model.folders.isEmpty { folderList }
      if let uploads = model.uploads { UploadRows(model: uploads, messages: messages) }
      ScrollView {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), spacing: 8)], spacing: 8) {
          ForEach(model.items) { asset in tile(asset) }
        }
        if let status {
          Text(status)
            .foregroundStyle(model.errorCode != nil && !model.loading ? style.danger : style.muted)
            .frame(maxWidth: .infinity)
            .padding()
            .accessibilityIdentifier("picker.status")
        }
        if model.errorCode != nil && !model.loading {
          Button(messages["retry"]) { Task { await model.load() } }
            .accessibilityIdentifier("picker.retry")
        }
        if model.cursor != nil && !model.loading && model.errorCode == nil {
          Button(messages["pickerLoadMore"]) { Task { await model.load(more: true) } }
            .buttonStyle(.bordered)
            .accessibilityIdentifier("picker.load-more")
        }
      }
      .accessibilityLabel(messages["pickerFiles"])
      footer
    }
    .padding()
    .foregroundStyle(style.text)
    .background(style.background)
  }

  /// A button for each place the reader can add files from.
  private var sourceButtons: some View {
    HStack(spacing: 4) {
      ForEach(model.sources, id: \.self) { source in
        Button { add(source) } label: {
          Image(systemName: Self.symbol(source)).frame(width: 32, height: 32)
        }
        .buttonStyle(.borderless)
        .tint(style.accent)
        .accessibilityLabel(messages[Self.label(source)])
        .accessibilityIdentifier("picker.add.\(source.rawValue)")
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(messages["pickerAdd"])
  }

  static func symbol(_ source: CalmLensFileSource) -> String {
    switch source {
    case .camera: "camera"
    case .photos: "photo.on.rectangle"
    case .files: "folder"
    }
  }

  static func label(_ source: CalmLensFileSource) -> String {
    switch source {
    case .camera: "useCamera"
    case .photos: "pickerPhotoLibrary"
    case .files: "pickerBrowseFiles"
    }
  }

  private var crumbs: some View {
    let all: [(trailIndex: Int?, name: String)] = [(nil, messages["pickerAllFiles"])] + model.trail.enumerated().map { ($0.offset, $0.element.name) }
    return ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 4) {
        ForEach(Array(all.enumerated()), id: \.offset) { index, crumb in
          if index > 0 { Image(systemName: "chevron.right").font(.caption).foregroundStyle(style.muted).accessibilityHidden(true) }
          let current = index == all.count - 1 && model.search.isEmpty
          Button(crumb.name) { model.openCrumb(crumb.trailIndex) }
            .buttonStyle(.plain)
            .fontWeight(current ? .semibold : .regular)
            .foregroundStyle(current ? style.text : style.accent)
            .accessibilityAddTraits(current ? .isSelected : [])
            .accessibilityIdentifier("picker.crumb.\(index)")
        }
      }
    }
    .accessibilityLabel(messages["pickerPath"])
  }

  private var folderList: some View {
    ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 8) {
        ForEach(Array(model.folders.enumerated()), id: \.offset) { index, folder in
          Button {
            model.open(folder)
          } label: {
            Label(folder.name, systemImage: "folder")
              .padding(.horizontal, 12)
              .padding(.vertical, 8)
              .background(style.surface, in: RoundedRectangle(cornerRadius: style.radius))
              .overlay(RoundedRectangle(cornerRadius: style.radius).strokeBorder(style.border))
          }
          .buttonStyle(.plain)
          .accessibilityIdentifier("picker.folder.\(index)")
        }
      }
    }
    .accessibilityLabel(messages["pickerFolders"])
  }

  private func tile(_ asset: PickedAsset) -> some View {
    let selected = model.isSelected(asset)
    return Button {
      model.toggle(asset)
    } label: {
      VStack(alignment: .leading, spacing: 4) {
        ZStack(alignment: .topTrailing) {
          Rectangle()
            .fill(style.surface)
            .frame(maxWidth: .infinity)
            .frame(height: 96)
            .overlay {
              if let preview = asset.previewURL {
                RemoteImage(url: preview, loader: imageLoader, fills: true)
              } else {
                Image(systemName: Self.symbol(asset.kind)).font(.title).foregroundStyle(style.muted)
              }
            }
            .clipShape(RoundedRectangle(cornerRadius: style.radius))
          .overlay(RoundedRectangle(cornerRadius: style.radius).strokeBorder(selected ? style.accent : style.border, lineWidth: selected ? 3 : 1))
          if selected {
            Image(systemName: "checkmark.circle.fill")
              .foregroundStyle(style.accentText, style.accent)
              .font(.title3)
              .padding(6)
              .accessibilityHidden(true)
          }
        }
        Text(asset.name)
          .font(.caption)
          .frame(maxWidth: .infinity, alignment: .leading)
          .lineLimit(1)
          .truncationMode(.middle)
          .accessibilityIdentifier("picker.asset.\(asset.id).name")
      }
    }
    .buttonStyle(.plain)
    .accessibilityElement(children: .combine)
    .accessibilityLabel(asset.altText ?? asset.name)
    .accessibilityAddTraits(selected ? .isSelected : [])
    .accessibilityIdentifier("picker.asset.\(asset.id)")
  }

  private var footer: some View {
    HStack(spacing: 8) {
      if !model.selected.isEmpty {
        Text(messages.format("pickerSelectedCount", ["count": model.selected.count]))
          .foregroundStyle(style.muted)
          .accessibilityIdentifier("picker.count")
      }
      Spacer()
      if let onCancel = model.onCancel {
        Button(messages["pickerCancel"], action: onCancel)
          .buttonStyle(.bordered)
          .accessibilityIdentifier("picker.cancel")
      }
      Button(messages["pickerSelect"]) { model.choose() }
        .buttonStyle(.borderedProminent)
        .tint(style.accent)
        // The view's text colour would otherwise reach the label; the disabled button keeps the
        // system's own.
        .foregroundStyle(model.selected.isEmpty ? style.muted : style.accentText)
        .disabled(model.selected.isEmpty)
        .accessibilityIdentifier("picker.select")
    }
  }

  static func symbol(_ kind: String) -> String {
    switch kind {
    case "image": "photo"
    case "video": "film"
    case "audio": "waveform"
    case "document": "doc.text"
    default: "doc"
    }
  }
}

/// The rows of the uploads the picker doesn't list yet.
struct UploadRows: View {
  @ObservedObject var model: UploaderModel
  let messages: CalmLensMessages

  var body: some View {
    ForEach(model.items) { item in UploadRow(item: item, model: model, messages: messages) }
  }
}
#endif
