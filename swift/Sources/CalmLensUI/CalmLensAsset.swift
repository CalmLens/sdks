#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI

/// Where a player was when it failed, so it resumes there beneath a fresh URL or the file.
public struct MediaPlayback: Sendable, Equatable {
  /// Seconds from the start.
  public var position: TimeInterval
  public var playing: Bool

  public init(position: TimeInterval = 0, playing: Bool = false) {
    self.position = position
    self.playing = playing
  }
}

/// A video or audio file or stream for the app's player, with what to tell the view as it plays.
public struct CalmLensMediaSource: Identifiable {
  /// `video` or `audio`.
  public let kind: String
  /// What to play: the adaptive stream (an HLS playlist, which AVPlayer plays) when it is ready, or
  /// the rendered file. When the stream fails the view hands the player the file.
  public let url: URL
  /// Whether `url` is the HLS stream.
  public let streaming: Bool
  /// The preview still, if the asset has one: a video's poster or an audio waveform.
  public let poster: URL?
  /// Audio's waveform peaks from 0 to 1.
  public let peaks: [Double]?
  /// WebVTT captions when available.
  public let captions: AssetView.Captions?
  /// Describes the media.
  public let alt: String
  /// Where to resume once `url` has loaded, after a failure.
  public let resumeFrom: MediaPlayback?
  /// Call when the player fails, with where it was: a stream gives way to the file; a file plays
  /// again once beneath a fresh asset URL from `onExpired`, and otherwise the CDN decides between
  /// the unavailable and age notices.
  public let failed: (MediaPlayback?) -> Void
  /// Call once the player has loaded `url`, so a later expiry can fetch a fresh URL again.
  public let loaded: () -> Void

  /// Changes whenever the player should start again: a new URL or a resume point.
  public var id: String { "\(url.absoluteString)#\(resumeFrom?.position ?? -1)" }
}

/// Shows an asset from its asset URL (public, or signed by your server): images at the width that
/// covers the view, over a blurred placeholder; video and audio in the app's `player`; without one,
/// audio through its waveform, and video as its preview still with a button that opens it; documents,
/// text and spreadsheets in their viewers. With `onOpen`, files that don't show here are their preview
/// still with a button that opens them. A signed URL that
/// expires is replaced by a fresh one from `onExpired`. Age-restricted content stays behind its
/// notice until the viewer reveals it; content the CDN refuses shows the unavailable notice.
/// Accessibility identifiers: `asset.image`, `asset.unavailable`, `asset.age-gate`, `asset.reveal`
/// and `asset.open`.
public struct CalmLensAsset: View {
  @StateObject private var model: AssetModel
  private let src: String
  private let alt: String?
  private let options: AssetView.Options
  private let messages: CalmLensMessages
  private let imageLoader: (any CalmLensImageLoader)?
  private let transport: (any CalmLensTransport)?
  private let onExpired: (@Sendable () async throws -> String)?
  private let onOpen: ((URL) -> Void)?
  private var player: ((CalmLensMediaSource) -> AnyView)?

  /// - Parameters:
  ///   - src: the asset URL (`getAssetURL`, or signed by your server)
  ///   - alt: describes the content; the asset's own alt text by default, `""` for decorative
  ///   - options: the display, viewer claims, lens, transform, widths and streaming
  ///   - onExpired: returns a fresh asset URL, signed by your server, once a signed one expires;
  ///     without it an expired URL shows the unavailable notice
  ///   - onOpen: opens video, audio, documents and other files; `openURL` by default
  public init(src: String, alt: String? = nil, options: AssetView.Options = AssetView.Options(), messages: CalmLensMessages = .uploader,
    transport: (any CalmLensTransport)? = nil, imageLoader: (any CalmLensImageLoader)? = nil,
    onExpired: (@Sendable () async throws -> String)? = nil, onOpen: ((URL) -> Void)? = nil)
  {
    _model = StateObject(wrappedValue: AssetModel(src: src, claims: options.viewerClaims, transport: transport, onExpired: onExpired))
    self.src = src
    self.alt = alt
    self.options = options
    self.messages = messages
    self.imageLoader = imageLoader
    self.transport = transport
    self.onExpired = onExpired
    self.onOpen = onOpen
    player = nil
  }

  /// An asset view that plays video and audio in the app's player, such as AVKit's `VideoPlayer`.
  ///
  /// ```swift
  /// CalmLensAsset(src: url, onExpired: fetchFreshURL) { media in
  ///   VideoPlayer(player: AVPlayer(url: media.url))
  /// }
  /// ```
  ///
  /// Call the source's `failed` when the player fails and `loaded` once it has loaded, so the view
  /// can fall back from the stream to the file and refresh an expired URL.
  public init<Player: View>(src: String, alt: String? = nil, options: AssetView.Options = AssetView.Options(),
    messages: CalmLensMessages = .uploader, transport: (any CalmLensTransport)? = nil,
    imageLoader: (any CalmLensImageLoader)? = nil, onExpired: (@Sendable () async throws -> String)? = nil,
    onOpen: ((URL) -> Void)? = nil, @ViewBuilder player: @escaping (CalmLensMediaSource) -> Player)
  {
    self.init(src: src, alt: alt, options: options, messages: messages, transport: transport, imageLoader: imageLoader, onExpired: onExpired,
      onOpen: onOpen)
    self.player = { AnyView(player($0)) }
  }

  @Environment(\.calmLensImageLoader) private var envImageLoader
  @Environment(\.calmLensViewerClaims) private var envClaims
  @Environment(\.calmLensTransport) private var envTransport

  private var resolvedOptions: AssetView.Options {
    var copy = options
    if copy.viewerClaims == nil { copy.viewerClaims = envClaims }
    return copy
  }

  public var body: some View {
    let effectiveOptions = resolvedOptions
    AssetContent(
      model: model,
      alt: alt,
      options: effectiveOptions,
      messages: messages,
      imageLoader: imageLoader ?? envImageLoader,
      onOpen: onOpen,
      player: player
    )
    .task(id: "\(src)|\(effectiveOptions.viewerClaims?.region ?? "")|\(effectiveOptions.viewerClaims?.ageConfirmed ?? false)") {
      model.configure(src: src, claims: effectiveOptions.viewerClaims, transport: transport ?? envTransport, onExpired: onExpired)
      await model.load()
    }
  }
}

struct AssetContent: View {
  @ObservedObject var model: AssetModel
  let alt: String?
  let options: AssetView.Options
  let messages: CalmLensMessages
  let imageLoader: any CalmLensImageLoader
  let onOpen: ((URL) -> Void)?
  var player: ((CalmLensMediaSource) -> AnyView)?
  @Environment(\.openURL) private var openURL
  @Environment(\.calmLensStyle) private var style

  @State private var originalText: String?

  private var view: AssetView {
    var resolved = options
    resolved.viewerClaims = model.claims
    return (try? AssetView.resolve(src: model.src, info: model.shownInfo, unavailable: model.unavailable || model.failed, options: resolved))
      ?? AssetView(kind: "unavailable")
  }

  var body: some View {
    let view = view
    let extracted = model.shownInfo?["content"]?["extractedText"]?["content"]?.string
    let description = alt ?? model.info?["altText"]?.string ?? ""
    ZStack {
      switch view.kind {
      case "pending": RemoteImage(url: view.placeholderURL, loader: imageLoader)
      case "unavailable":
        Text(messages["unavailable"])
          .foregroundStyle(style.text)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(style.surface)
          .accessibilityIdentifier("asset.unavailable")
      case "age-restricted":
        RemoteImage(url: view.placeholderURL, loader: imageLoader, fills: true).blur(radius: 24, opaque: true)
        notice {
          Text(messages["sensitiveTitle"]).font(.headline).accessibilityIdentifier("asset.age-gate")
          Text(messages["sensitiveBody"])
          Button(messages["reveal"]) { Task { await model.reveal() } }.buttonStyle(.borderedProminent).tint(style.accent)
            .accessibilityIdentifier("asset.reveal")
        }
      case "image", "website":
        RemoteImage(url: view.placeholderURL, loader: imageLoader).blur(radius: 12, opaque: true)
        responsiveImage(view, description)
        if let link = view.link, let url = URL(string: link) {
          Button(messages.format("openWebsite", ["host": url.host ?? link])) { open(url) }
            .buttonStyle(.borderedProminent)
            .tint(style.accent)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomTrailing)
            .padding(8)
            .accessibilityIdentifier("asset.open")
        }
      case "document" where onOpen == nil:
        if let url = view.src.flatMap(URL.init(string:)) { CalmLensDocument(url: url, messages: messages).id(url) }
      case "text":
        Group {
          if let text = extracted ?? originalText { CalmLensText(text: text) }
          else { ProgressView() }
        }.task(id: model.src) {
          originalText = nil
          guard extracted == nil else { return }
          do {
            let result = try await model.fetchText()
            try Task.checkCancellation()
            originalText = result
            model.loaded()
          } catch { if !Task.isCancelled { await model.resourceFailed() } }
        }
      case "spreadsheet" where extracted != nil:
        CalmLensSpreadsheet(text: extracted ?? "").id(model.src)
      case "audio" where playsAudio(view):
        CalmLensAudio(src: model.src, stream: view.stream != nil, alt: description.isEmpty ? CalmLensMessages.viewer["audioLabel"] : description,
          viewerClaims: model.claims, messages: messages, info: model.shownInfo, onFailed: { Task { await model.resourceFailed() } },
          onLoaded: { model.loaded() })
      case "video" where player != nil, "audio" where player != nil:
        if let source = mediaSource(view, description), let player { player(source).id(source.id) }
      default:
        RemoteImage(url: view.poster ?? view.still ?? view.waveformURL, loader: imageLoader)
        Button(view.kind == "video" || view.kind == "audio" ? messages["play"] : view.kind == "document" ? messages["openDocument"] : messages["open"]) {
          if let target = URL(string: view.stream ?? view.src ?? model.src) { open(target) }
        }
        .buttonStyle(.borderedProminent)
        .tint(style.accent)
        .accessibilityIdentifier("asset.open")
      }
    }
    .frame(maxWidth: .infinity, minHeight: view.width == nil && !playsAudio(view) ? 160 : nil)
    .aspectRatio(playsAudio(view) ? nil : view.width.flatMap { width in view.height.map { CGFloat(width) / CGFloat(max($0, 1)) } }, contentMode: .fit)
    .background(style.surface)
    .clipShape(RoundedRectangle(cornerRadius: style.radius))
  }

  /// Whether audio plays here, rather than in the app's player or through `onOpen`.
  private func playsAudio(_ view: AssetView) -> Bool { view.kind == "audio" && player == nil && onOpen == nil && (view.stream ?? view.src) != nil }

  /// What the app's player plays: the stream until it fails, then the file.
  private func mediaSource(_ view: AssetView, _ description: String) -> CalmLensMediaSource? {
    let model = model
    let stream = view.stream.flatMap { $0 == model.failedStream ? nil : $0 }
    guard let address = stream ?? view.src, let url = URL(string: address) else { return nil }
    return CalmLensMediaSource(kind: view.kind, url: url, streaming: stream != nil,
      poster: (view.poster ?? view.waveformURL).flatMap(URL.init(string:)), peaks: view.peaks, captions: view.captions,
      alt: description, resumeFrom: model.resume,
      failed: { playback in Task { await model.mediaFailed(playback, stream: stream) } }, loaded: { model.loaded() })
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
      let model = model
      RemoteImage(url: source?.src ?? view.src, loader: imageLoader, loaded: { model.loaded() },
        failed: { Task { await model.resourceFailed() } })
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
  var loaded: () -> Void = {}
  var failed: () -> Void = {}
  /// Fills the frame, cropping the image, rather than fitting inside it.
  var fills = false
  /// Told the image's width over its height once it's shown, when it fits inside the frame.
  var measured: ((CGFloat) -> Void)?
  @State private var image: Image?

  var body: some View {
    ZStack {
      if let image {
        image.resizable().aspectRatio(contentMode: fills ? .fill : .fit).background(GeometryReader { proxy in
          Color.clear.onAppear {
            if proxy.size.width > 0, proxy.size.height > 0 { measured?(proxy.size.width / proxy.size.height) }
          }
        })
      }
    }
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .accessibilityHidden(true)
      .task(id: url) {
        image = nil
        guard let url, let target = URL(string: url) else { return }
        image = await loader.load(target)
        if Task.isCancelled { return }
        if image == nil { failed() } else { loaded() }
      }
  }
}

/// One asset view's connection to the CDN, as JavaScript's `AssetSession`: it reads the asset's
/// info, retries a resource that failed once beneath a fresh asset URL from `onExpired`, and then,
/// or without `onExpired`, asks the CDN again whether the viewer may see the asset.
@MainActor
final class AssetModel: ObservableObject {
  private var given: String
  @Published private(set) var src: String
  private var transport: (any CalmLensTransport)?
  private var onExpired: (@Sendable () async throws -> String)?
  @Published var claims: ViewerClaims?
  @Published var info: JSONValue?
  /// The availability the CDN gave when a resource failed, over the info's.
  @Published private(set) var availability: String?
  /// The CDN refused the asset, or its URL expired with no fresh one.
  @Published private(set) var unavailable = false
  /// The asset is available but what was shown of it failed to load.
  @Published private(set) var failed = false
  /// The stream that failed, after which the file plays.
  @Published private(set) var failedStream: String?
  /// Where the player resumes after a failure.
  @Published private(set) var resume: MediaPlayback?
  private var refreshing = false
  private var generation = 0

  init(src: String, claims: ViewerClaims?, transport: (any CalmLensTransport)?, onExpired: (@Sendable () async throws -> String)? = nil) {
    given = src
    self.src = src
    self.claims = claims
    self.transport = transport
    self.onExpired = onExpired
  }

  func configure(src: String, claims: ViewerClaims?, transport: (any CalmLensTransport)?, onExpired: (@Sendable () async throws -> String)?) {
    self.transport = transport
    self.onExpired = onExpired
    use(src)
    if claims != self.claims {
      self.claims = claims
      availability = nil
    }
  }

  /// The info with the CDN's later answer about availability.
  var shownInfo: JSONValue? {
    guard let availability, case .object(var o)? = info else { return info }
    o["availability"] = .string(availability)
    return .object(o)
  }

  /// Starts over when the app gives another asset URL.
  func use(_ src: String) {
    guard src != given else { return }
    given = src
    self.src = src
    generation += 1
    info = nil
    availability = nil
    unavailable = false
    failed = false
    failedStream = nil
    resume = nil
    refreshing = false
  }

  func load() async {
    let generation = generation
    do {
      let info = try await AssetView.fetchInfo(src: src, viewerClaims: claims, transport: transport)
      guard generation == self.generation else { return }
      self.info = info
      unavailable = false
    } catch {
      if generation == self.generation { await refused(error) }
    }
  }

  /// Shows age-restricted content: the viewer confirmed their age.
  func reveal() async {
    claims = ViewerClaims(region: claims?.region, ageConfirmed: true)
    availability = nil
    await load()
  }

  /// A resource that was shown failed to load.
  func resourceFailed() async {
    guard !unavailable, !failed else { return }
    if onExpired != nil, !refreshing {
      let previous = src
      guard let fresh = await refresh() else { return }
      // The same URL won't load again: check availability as if there were nothing to refresh.
      if fresh == previous { await resourceFailed() } else { await load() }
      return
    }
    let generation = generation
    do {
      let info = try await AssetView.fetchInfo(src: src, viewerClaims: claims, transport: transport)
      guard generation == self.generation else { return }
      let availability = info["availability"]?.string ?? "unavailable"
      if availability == "available" { failed = true } else { self.availability = availability }
    } catch {
      if generation == self.generation { await refused(error) }
    }
  }

  /// A resource loaded: a later failure may refresh the asset URL again.
  func loaded() { refreshing = false }

  func fetchText() async throws -> String {
    try await AssetView.fetchText(src: src, viewerClaims: claims, transport: transport)
  }

  /// The app's player failed: a stream gives way to the file, a file is a failed resource.
  func mediaFailed(_ playback: MediaPlayback?, stream: String?) async {
    resume = playback ?? MediaPlayback()
    if let stream { failedStream = stream } else { await resourceFailed() }
  }

  /// A fresh asset URL from `onExpired`, or nil (showing the unavailable notice) without one.
  private func refresh() async -> String? {
    let generation = generation
    guard let onExpired else {
      unavailable = true
      return nil
    }
    refreshing = true
    let fresh = try? await onExpired()
    guard generation == self.generation else { return nil }
    guard let fresh, !fresh.isEmpty else {
      unavailable = true
      return nil
    }
    src = fresh
    return fresh
  }

  /// The info couldn't be read: an expired signed URL is refreshed, anything else is unavailable.
  private func refused(_ error: any Error) async {
    let code = (error as? CalmLensError)?.code
    if code == CalmLensError.signedURLExpired, onExpired != nil, !refreshing {
      if await refresh() != nil { await load() }
      return
    }
    if code == CalmLensError.ageConfirmationRequired {
      availability = "age-restricted"
      if info == nil { info = .object(["availability": .string("age-restricted")]) }
    } else {
      unavailable = true
    }
  }
}
#endif
