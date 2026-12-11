#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI

/// Lets the reader choose one or several of a site's assets: its folders, a search across every
/// folder, and a grid of files to choose from. It returns each chosen asset's ID and CDN URL, to
/// show with ``CalmLensAsset`` or keep. It lists with a picker token your server creates for the
/// site (`sites.createPickerToken`), never an API key. Accessibility identifiers follow the SDK's
/// UI contract: `picker.search`, `picker.crumb.<n>`, `picker.folder.<n>`, `picker.asset.<id>` with
/// `.name`, `picker.status`, `picker.retry`, `picker.load-more`, `picker.count`, `picker.select` and
/// `picker.cancel`.
public struct CalmLensMediaPicker: View {
  @StateObject private var model: PickerModel
  private let messages: CalmLensMessages
  private let imageLoader: any CalmLensImageLoader

  /// - Parameters:
  ///   - siteId: the site whose assets are listed
  ///   - pickerToken: a picker token from your server (`sites.createPickerToken`)
  ///   - pickerTokens: fetches a fresh picker token from your server, when there's no `pickerToken` and once it expires
  ///   - multiple: whether the reader can choose several assets
  ///   - maxSelected: the most assets that can be chosen with `multiple`
  ///   - accept: the file types to list, as in an HTML `accept` attribute: `image/*`, `video/mp4`
  ///   - folder: the folder shown first, `/` (the top) by default
  ///   - onSelect: called with the chosen assets when the reader presses the select button
  ///   - onCancel: called when the reader presses the cancel button, which shows only with it
  ///   - onSelectionChange: called whenever the chosen assets change
  public init(siteId: String, pickerToken: String? = nil, pickerTokens: (@Sendable () async throws -> String)? = nil,
    multiple: Bool = false, maxSelected: Int? = nil, accept: String? = nil, folder: String = "/", baseURL: String? = nil,
    messages: CalmLensMessages = .uploader, transport: (any CalmLensTransport)? = nil,
    imageLoader: any CalmLensImageLoader = URLSessionImageLoader(), onSelect: @escaping ([PickedAsset]) -> Void,
    onCancel: (() -> Void)? = nil, onSelectionChange: (([PickedAsset]) -> Void)? = nil)
  {
    let client = try? CalmLensPickerClient(siteId: siteId, token: pickerToken, getToken: pickerTokens, baseURL: baseURL,
      transport: transport)
    _model = StateObject(wrappedValue: PickerModel(client: client, multiple: multiple, maxSelected: maxSelected, accept: accept,
      folder: folder, onSelect: onSelect, onCancel: onCancel, onSelectionChange: onSelectionChange))
    self.messages = messages
    self.imageLoader = imageLoader
  }

  public var body: some View {
    PickerContent(model: model, messages: messages, imageLoader: imageLoader)
      .task { await model.loadIfNeeded() }
  }
}

/// The picker's state: the folder or search shown, its assets and folders, and the choice.
@MainActor
final class PickerModel: ObservableObject {
  static let searchDelay: UInt64 = 250_000_000

  private let client: CalmLensPickerClient?
  let multiple: Bool
  let maxSelected: Int?
  private let accept: String?
  private let onSelect: ([PickedAsset]) -> Void
  let onCancel: (() -> Void)?
  private let onSelectionChange: (([PickedAsset]) -> Void)?

  @Published private(set) var folder: String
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

  init(client: CalmLensPickerClient?, multiple: Bool, maxSelected: Int?, accept: String?, folder: String,
    onSelect: @escaping ([PickedAsset]) -> Void, onCancel: (() -> Void)?, onSelectionChange: (([PickedAsset]) -> Void)?)
  {
    self.client = client
    self.multiple = multiple
    self.maxSelected = maxSelected
    self.accept = accept
    self.folder = Self.normalise(folder)
    self.onSelect = onSelect
    self.onCancel = onCancel
    self.onSelectionChange = onSelectionChange
  }

  static func normalise(_ folder: String) -> String { "/" + folder.split(separator: "/").joined(separator: "/") }

  /// The folders from the top down to the one shown, for the path.
  var path: [PickerFolder] {
    let parts = folder.split(separator: "/").map(String.init)
    return parts.indices.map { PickerFolder(path: "/" + parts[...$0].joined(separator: "/"), name: parts[$0]) }
  }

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
      errorCode = "picker/token-missing"
      return
    }
    do {
      let page = try await client.list(PickerQuery(folder: folder, search: search, accept: accept, cursor: more ? cursor : nil))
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

  func open(_ folder: String) {
    searchTask?.cancel()
    self.folder = Self.normalise(folder)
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

  @Environment(\.calmLensStyle) private var style

  private var status: String? {
    if model.loading { return messages["pickerLoading"] }
    if let code = model.errorCode { return messages.has(code) ? messages[code] : messages["pickerFailed"] }
    if model.items.isEmpty { return model.search.isEmpty ? messages["pickerEmpty"] : messages["pickerNoMatches"] }
    return nil
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      TextField(messages["pickerSearch"], text: Binding(get: { model.search }, set: { model.setSearch($0) }))
        .textFieldStyle(.roundedBorder)
        .accessibilityLabel(messages["pickerSearch"])
        .accessibilityIdentifier("picker.search")
      crumbs
      if !model.folders.isEmpty { folderList }
      ScrollView {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 96), spacing: 8)], spacing: 8) {
          ForEach(model.items) { asset in tile(asset) }
        }
        if let status {
          Text(status)
            .foregroundStyle(style.muted)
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

  private var crumbs: some View {
    let all = [PickerFolder(path: "/", name: messages["pickerAllFiles"])] + model.path
    return ScrollView(.horizontal, showsIndicators: false) {
      HStack(spacing: 4) {
        ForEach(Array(all.enumerated()), id: \.offset) { index, crumb in
          if index > 0 { Image(systemName: "chevron.right").font(.caption).foregroundStyle(style.muted).accessibilityHidden(true) }
          let current = index == all.count - 1 && model.search.isEmpty
          Button(crumb.name) { model.open(crumb.path) }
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
            model.open(folder.path)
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
