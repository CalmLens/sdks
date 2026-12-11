#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI

/// Loads an image from a URL. The asset view loads with `URLSession` by default.
public protocol CalmLensImageLoader: Sendable {
  /// The image, or nil when it couldn't be loaded.
  func load(_ url: URL) async -> Image?
}

/// Loads images with `URLSession`.
public struct URLSessionImageLoader: CalmLensImageLoader {
  public init() {}

  public func load(_ url: URL) async -> Image? {
    guard let (data, response) = try? await URLSession.shared.data(from: url), (response as? HTTPURLResponse)?.statusCode ?? 0 < 300 else {
      return nil
    }
    #if os(macOS)
      return NSImage(data: data).map(Image.init(nsImage:))
    #else
      return UIImage(data: data).map(Image.init(uiImage:))
    #endif
  }
}

/// Shows an asset from its asset URL (public, or signed by your server): images at the width that
/// covers the view, over a blurred placeholder; video, audio, documents, text and spreadsheets as
/// their preview still with a button that opens them (with `openURL`, or through `onOpen`).
/// Age-restricted content stays behind its notice until the viewer reveals it; content the CDN
/// refuses shows the unavailable notice. Accessibility identifiers: `asset.image`,
/// `asset.unavailable`, `asset.age-gate`, `asset.reveal` and `asset.open`.
public struct CalmLensAsset: View {
  @StateObject private var model: AssetModel
  private let alt: String?
  private let options: AssetView.Options
  private let messages: CalmLensMessages
  private let imageLoader: any CalmLensImageLoader
  private let onOpen: ((URL) -> Void)?

  /// - Parameters:
  ///   - src: the asset URL (`getAssetURL`, or signed by your server)
  ///   - alt: describes the content; the asset's own alt text by default, `""` for decorative
  ///   - options: the display, viewer claims, lens, transform, widths and streaming
  ///   - onOpen: opens video, audio, documents and other files; `openURL` by default
  public init(src: String, alt: String? = nil, options: AssetView.Options = AssetView.Options(), messages: CalmLensMessages = .uploader,
    transport: (any CalmLensTransport)? = nil, imageLoader: any CalmLensImageLoader = URLSessionImageLoader(), onOpen: ((URL) -> Void)? = nil)
  {
    _model = StateObject(wrappedValue: AssetModel(src: src, claims: options.viewerClaims, transport: transport))
    self.alt = alt
    self.options = options
    self.messages = messages
    self.imageLoader = imageLoader
    self.onOpen = onOpen
  }

  public var body: some View {
    AssetContent(model: model, alt: alt, options: options, messages: messages, imageLoader: imageLoader, onOpen: onOpen)
      .task(id: model.src) { await model.load() }
  }
}

struct AssetContent: View {
  @ObservedObject var model: AssetModel
  let alt: String?
  let options: AssetView.Options
  let messages: CalmLensMessages
  let imageLoader: any CalmLensImageLoader
  let onOpen: ((URL) -> Void)?
  @Environment(\.openURL) private var openURL

  private var view: AssetView {
    var resolved = options
    resolved.viewerClaims = model.claims
    return (try? AssetView.resolve(src: model.src, info: model.info, unavailable: model.unavailable, options: resolved)) ?? AssetView(kind: "unavailable")
  }

  var body: some View {
    let view = view
    let description = alt ?? model.info?["altText"]?.string ?? ""
    ZStack {
      switch view.kind {
      case "pending": RemoteImage(url: view.placeholderURL, loader: imageLoader)
      case "unavailable": notice { Text(messages["unavailable"]).accessibilityIdentifier("asset.unavailable") }
      case "age-restricted":
        RemoteImage(url: view.placeholderURL, loader: imageLoader).blur(radius: 24)
        notice {
          Text(messages["sensitiveTitle"]).font(.headline).accessibilityIdentifier("asset.age-gate")
          Text(messages["sensitiveBody"])
          Button(messages["reveal"]) { Task { await model.reveal() } }.buttonStyle(.borderedProminent).accessibilityIdentifier("asset.reveal")
        }
      case "image", "website":
        RemoteImage(url: view.placeholderURL, loader: imageLoader).blur(radius: 12)
        responsiveImage(view, description)
        if let link = view.link, let url = URL(string: link) {
          Button(messages.format("openWebsite", ["host": url.host ?? link])) { open(url) }
            .buttonStyle(.borderedProminent)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
            .padding(8)
            .accessibilityIdentifier("asset.open")
        }
      default:
        RemoteImage(url: view.poster ?? view.still ?? view.waveformURL, loader: imageLoader)
        Button(view.kind == "video" || view.kind == "audio" ? messages["play"] : view.kind == "document" ? messages["openDocument"] : messages["open"]) {
          if let target = URL(string: view.stream ?? view.src ?? model.src) { open(target) }
        }
        .buttonStyle(.borderedProminent)
        .accessibilityIdentifier("asset.open")
      }
    }
    .frame(maxWidth: .infinity, minHeight: view.width == nil ? 160 : nil)
    .aspectRatio(view.width.flatMap { width in view.height.map { CGFloat(width) / CGFloat(max($0, 1)) } }, contentMode: .fit)
    .clipped()
  }

  private func open(_ url: URL) {
    if let onOpen { onOpen(url) } else { openURL(url) }
  }

  private func notice<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
    VStack(spacing: 6) { content() }
      .foregroundStyle(.white)
      .multilineTextAlignment(.center)
      .padding(12)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .background(Color.black.opacity(0.6))
  }

  /// The image at the smallest width that covers the view, or its only URL.
  private func responsiveImage(_ view: AssetView, _ description: String) -> some View {
    GeometryReader { proxy in
      let pixels = proxy.size.width * displayScale
      let source = view.sources.flatMap { sources in sources.first { CGFloat($0.width) >= pixels } ?? sources.last }
      RemoteImage(url: source?.src ?? view.src, loader: imageLoader)
    }
    .accessibilityElement()
    .accessibilityLabel(description)
    .accessibilityAddTraits(.isImage)
    .accessibilityIdentifier("asset.image")
  }

  @Environment(\.displayScale) private var displayScale
}

struct RemoteImage: View {
  let url: String?
  let loader: any CalmLensImageLoader
  @State private var image: Image?

  var body: some View {
    ZStack { if let image { image.resizable().scaledToFit() } }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .accessibilityHidden(true)
      .task(id: url) {
        image = nil
        if let url, let target = URL(string: url) { image = await loader.load(target) }
      }
  }
}

@MainActor
final class AssetModel: ObservableObject {
  let src: String
  private let transport: (any CalmLensTransport)?
  @Published var claims: ViewerClaims?
  @Published var info: JSONValue?
  @Published var unavailable = false

  init(src: String, claims: ViewerClaims?, transport: (any CalmLensTransport)?) {
    self.src = src
    self.claims = claims
    self.transport = transport
  }

  func load() async {
    do {
      info = try await AssetView.fetchInfo(src: src, viewerClaims: claims, transport: transport)
      unavailable = false
    } catch {
      unavailable = true
    }
  }

  /// Shows age-restricted content: the viewer confirmed their age.
  func reveal() async {
    claims = ViewerClaims(region: claims?.region, ageConfirmed: true)
    await load()
  }
}
