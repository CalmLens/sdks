#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI
#if canImport(AVKit)
  import AVKit
#endif

/// A responsive image for a CalmLens CDN asset URL: picks widths for the view's pixel size, shows
/// a blurred placeholder while loading, and caches decoded bitmaps in memory.
public struct CalmLensImage: View {
  private let src: String
  private let alt: String
  private let widths: [Int]?
  private let lens: String?
  private let transform: CdnTransform?
  private let viewerClaims: ViewerClaims?
  private let contentMode: ContentMode
  private let imageLoader: (any CalmLensImageLoader)?
  private let onLoad: (() -> Void)?
  private let onError: (() -> Void)?
  @Environment(\.calmLensImageLoader) private var envImageLoader
  @Environment(\.calmLensViewerClaims) private var envClaims
  @Environment(\.calmLensStyle) private var style
  @Environment(\.displayScale) private var displayScale
  @State private var loaded = false

  public init(src: String, alt: String = "", widths: [Int]? = nil, lens: String? = nil, transform: CdnTransform? = nil,
    viewerClaims: ViewerClaims? = nil, contentMode: ContentMode = .fit, imageLoader: (any CalmLensImageLoader)? = nil,
    onLoad: (() -> Void)? = nil, onError: (() -> Void)? = nil)
  {
    self.src = src
    self.alt = alt
    self.widths = widths
    self.lens = lens
    self.transform = transform
    self.viewerClaims = viewerClaims
    self.contentMode = contentMode
    self.imageLoader = imageLoader
    self.onLoad = onLoad
    self.onError = onError
  }

  private var resolvedClaims: ViewerClaims? { viewerClaims ?? envClaims }

  private var placeholderURL: String? {
    guard !src.isEmpty else { return nil }
    return try? CdnUrls.appendAssetLocation(assetBaseURL(of: src), resource: "placeholder", viewerClaims: regionOnlyClaims(resolvedClaims))
  }

  private func candidateURL(widthPoints: CGFloat) -> String? {
    guard !src.isEmpty else { return nil }
    let base = assetBaseURL(of: src)
    let targetWidths = (widths ?? AssetView.defaultImageWidths).filter { $0 > 0 }.sorted()
    let pixels = Int((widthPoints * displayScale).rounded(.up))
    let chosenWidth = targetWidths.first { $0 >= pixels } ?? targetWidths.last
    var effectiveTransform = transform
    var effectiveLens = lens
    if let chosenWidth, lens == nil {
      if transform == nil, let builtIn = AssetView.builtInWidthLens(for: chosenWidth) {
        effectiveLens = builtIn
      } else {
        switch transform {
        case .selector(let text)?:
          effectiveTransform = .selector([text, "width=\(chosenWidth)"].filter { !$0.isEmpty }.joined(separator: ","))
        case .options(var opts)?:
          opts["width"] = .number(Double(chosenWidth))
          effectiveTransform = .options(opts)
        case nil:
          effectiveTransform = .selector("width=\(chosenWidth)")
        }
      }
    }
    return try? CdnUrls.appendAssetLocation(base, resource: "rendered", lens: effectiveLens, transform: effectiveTransform,
      viewerClaims: resolvedClaims)
  }

  public var body: some View {
    let loader = imageLoader ?? envImageLoader
    GeometryReader { proxy in
      ZStack {
        if !loaded { RemoteImage(url: placeholderURL, loader: loader, fills: contentMode == .fill).blur(radius: 12, opaque: true) }
        RemoteImage(
          url: candidateURL(widthPoints: max(proxy.size.width, 320)),
          loader: loader,
          loaded: {
            loaded = true
            onLoad?()
          },
          failed: { onError?() },
          fills: contentMode == .fill
        )
      }
    }
    .background(style.surface)
    .clipShape(RoundedRectangle(cornerRadius: style.radius))
    .accessibilityElement()
    .accessibilityLabel(alt)
    .accessibilityAddTraits(.isImage)
    .accessibilityIdentifier("calmlens.image")
  }
}

/// A parsed WebVTT cue.
struct WebVTTCue: Sendable, Equatable {
  let start: TimeInterval
  let end: TimeInterval
  let text: String

  static func parse(_ vtt: String) -> [WebVTTCue] {
    var cues: [WebVTTCue] = []
    let blocks = vtt.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n\n")
    for block in blocks {
      let lines = block.split(separator: "\n", omittingEmptySubsequences: false).map(String.init)
      guard let timingIndex = lines.firstIndex(where: { $0.contains("-->") }) else { continue }
      let parts = lines[timingIndex].components(separatedBy: "-->")
      guard parts.count >= 2,
        let start = parseTimestamp(parts[0]),
        let end = parseTimestamp(parts[1].split(separator: " ").first.map(String.init) ?? parts[1])
      else { continue }
      let body = lines.dropFirst(timingIndex + 1).joined(separator: "\n")
        .replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
        .trimmingCharacters(in: .whitespacesAndNewlines)
      if !body.isEmpty { cues.append(WebVTTCue(start: start, end: end, text: body)) }
    }
    return cues
  }

  private static func parseTimestamp(_ raw: String) -> TimeInterval? {
    let parts = raw.trimmingCharacters(in: .whitespaces).split(separator: ":").map(String.init)
    guard parts.count == 2 || parts.count == 3 else { return nil }
    let secondsPart = Double(parts.last!.replacingOccurrences(of: ",", with: "."))
    guard let seconds = secondsPart else { return nil }
    if parts.count == 2 {
      guard let minutes = Double(parts[0]) else { return nil }
      return minutes * 60 + seconds
    }
    guard let hours = Double(parts[0]), let minutes = Double(parts[1]) else { return nil }
    return hours * 3600 + minutes * 60 + seconds
  }
}

/// Plays a CalmLens video asset (`stream` HLS playlist with rendered fallback) and overlays WebVTT captions when available.
public struct CalmLensVideo: View {
  private let src: String
  private let stream: Bool
  private let captions: Bool
  private let viewerClaims: ViewerClaims?
  private let messages: CalmLensMessages
  private let alt: String?
  @Environment(\.calmLensViewerClaims) private var envClaims
  @Environment(\.calmLensStyle) private var style
  @State private var fallbackToFile = false
  @State private var cues: [WebVTTCue] = []
  @State private var activeCue: String?
  @State private var showCaptions = true
  #if canImport(AVKit)
    @State private var player = AVPlayer()
    @State private var currentItemURL: URL?
  #endif

  public init(src: String, stream: Bool = true, captions: Bool = true, alt: String? = nil,
    viewerClaims: ViewerClaims? = nil, messages: CalmLensMessages = .viewer)
  {
    self.src = src
    self.stream = stream
    self.captions = captions
    self.alt = alt
    self.viewerClaims = viewerClaims
    self.messages = messages
  }

  private var resolvedClaims: ViewerClaims? { viewerClaims ?? envClaims }

  private var streamURL: URL? {
    guard stream && !fallbackToFile, !src.isEmpty else { return nil }
    return (try? CdnUrls.appendAssetLocation(assetBaseURL(of: src), resource: "hls", viewerClaims: resolvedClaims))
      .flatMap(URL.init(string:))
  }

  private var renderedURL: URL? {
    guard !src.isEmpty else { return nil }
    return (try? CdnUrls.appendAssetLocation(assetBaseURL(of: src), resource: "rendered", viewerClaims: resolvedClaims))
      .flatMap(URL.init(string:))
  }

  private var captionsURL: URL? {
    guard captions, !src.isEmpty else { return nil }
    return (try? CdnUrls.appendAssetLocation(assetBaseURL(of: src), resource: "captions", viewerClaims: resolvedClaims))
      .flatMap(URL.init(string:))
  }

  public var body: some View {
    let targetURL = streamURL ?? renderedURL
    ZStack(alignment: .bottom) {
      #if canImport(AVKit)
        VideoPlayer(player: player)
          .onAppear { syncPlayer(url: targetURL) }
          .onChange(of: targetURL) { next in syncPlayer(url: next) }
          .onDisappear { player.pause() }
      #else
        if let targetURL { Link(messages["play"], destination: targetURL) }
      #endif
      if showCaptions, let activeCue {
        Text(activeCue)
          .font(.callout.weight(.medium))
          .foregroundStyle(.white)
          .multilineTextAlignment(.center)
          .padding(.horizontal, 10)
          .padding(.vertical, 6)
          .background(Color.black.opacity(0.75), in: RoundedRectangle(cornerRadius: 6))
          .padding(.bottom, 44)
          .padding(.horizontal, 12)
          .accessibilityLabel(activeCue)
          .accessibilityIdentifier("calmlens.video.caption")
      }
      if !cues.isEmpty {
        HStack {
          Spacer()
          Button {
            showCaptions.toggle()
          } label: {
            Image(systemName: showCaptions ? "captions.bubble.fill" : "captions.bubble")
              .padding(8)
              .background(.ultraThinMaterial, in: Circle())
          }
          .accessibilityLabel(messages["captions"])
          .accessibilityIdentifier("calmlens.video.captions-toggle")
          .padding(8)
        }
        .frame(maxHeight: .infinity, alignment: .topTrailing)
      }
    }
    .background(style.surface)
    .clipShape(RoundedRectangle(cornerRadius: style.radius))
    .accessibilityLabel(alt ?? messages["videoLabel"])
    .task(id: captionsURL?.absoluteString ?? "") {
      cues = []
      activeCue = nil
      guard let captionsURL,
        let (data, response) = try? await URLSession.shared.data(from: captionsURL),
        (response as? HTTPURLResponse)?.statusCode ?? 0 == 200,
        let raw = String(data: data, encoding: .utf8)
      else { return }
      cues = WebVTTCue.parse(raw)
    }
    #if canImport(AVKit)
      .task(id: "\(targetURL?.absoluteString ?? "")|\(cues.count)") {
        guard targetURL != nil else { return }
        while !Task.isCancelled {
          if let item = player.currentItem, item.status == .failed, !fallbackToFile, streamURL != nil {
            fallbackToFile = true
          }
          let time = player.currentTime().seconds
          if time.isFinite, !cues.isEmpty {
            activeCue = cues.first(where: { time >= $0.start && time <= $0.end })?.text
          } else {
            activeCue = nil
          }
          try? await Task.sleep(for: .milliseconds(200))
        }
      }
    #endif
  }

  #if canImport(AVKit)
    private func syncPlayer(url: URL?) {
      guard let url, currentItemURL != url else { return }
      currentItemURL = url
      player.replaceCurrentItem(with: AVPlayerItem(url: url))
    }
  #endif
}

private func assetBaseURL(of url: String) -> String {
  var path = String(url.split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false).first ?? "")
  while path.hasSuffix("/") { path.removeLast() }
  let parts = path.split(separator: "/", omittingEmptySubsequences: false)
  guard let assets = parts.lastIndex(of: "assets"), assets >= 3, parts.count > assets + 3 else { return path }
  return parts[0..<(assets + 3)].joined(separator: "/")
}

private func regionOnlyClaims(_ claims: ViewerClaims?) -> ViewerClaims? {
  guard let region = claims?.region, !region.isEmpty else { return nil }
  return ViewerClaims(region: region, ageConfirmed: false)
}
#endif
