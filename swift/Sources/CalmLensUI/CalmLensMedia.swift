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

/// What a video or audio view shows at a moment.
private struct StreamedPlayback {
  /// The stream, or the rendered file once the stream failed.
  let url: URL?
  #if canImport(AVKit)
    let player: AVPlayer
  #endif
  let hasCaptions: Bool
  /// The caption to show now, unless captions are switched off.
  let caption: String?
  let showCaptions: Binding<Bool>
}

/// Plays an asset's HLS stream, then its rendered file when the stream fails, and follows its
/// WebVTT captions. The video and audio views draw `content` with it.
private struct StreamedMedia<Content: View>: View {
  let src: String
  let stream: Bool
  let captions: Bool
  let viewerClaims: ViewerClaims?
  @ViewBuilder let content: (StreamedPlayback) -> Content
  @State private var failedStream: URL?
  @State private var cues: [WebVTTCue] = []
  @State private var activeCue: String?
  @State private var showCaptions = true
  #if canImport(AVKit)
    @State private var player = AVPlayer()
    @State private var currentItemURL: URL?
  #endif

  private var streamURL: URL? {
    guard stream, let url = assetResourceURL(src, "hls", viewerClaims), url != failedStream else { return nil }
    return url
  }

  private var captionsURL: URL? { captions ? assetResourceURL(src, "captions", viewerClaims) : nil }

  var body: some View {
    let targetURL = streamURL ?? assetResourceURL(src, "rendered", viewerClaims)
    content(playback(of: targetURL))
    #if canImport(AVKit)
      .onAppear { syncPlayer(url: targetURL) }
      .onChange(of: targetURL) { next in syncPlayer(url: next) }
      .onDisappear { player.pause() }
    #endif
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
          if let item = player.currentItem, item.status == .failed, let streamURL, currentItemURL == streamURL {
            failedStream = streamURL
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

  private func playback(of url: URL?) -> StreamedPlayback {
    let caption = showCaptions ? activeCue : nil
    #if canImport(AVKit)
      return StreamedPlayback(url: url, player: player, hasCaptions: !cues.isEmpty, caption: caption, showCaptions: $showCaptions)
    #else
      return StreamedPlayback(url: url, hasCaptions: !cues.isEmpty, caption: caption, showCaptions: $showCaptions)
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

private struct CaptionsToggle: View {
  @Binding var isOn: Bool
  let label: String
  let identifier: String

  var body: some View {
    Button {
      isOn.toggle()
    } label: {
      Image(systemName: isOn ? "captions.bubble.fill" : "captions.bubble")
        .padding(8)
        .background(.ultraThinMaterial, in: Circle())
    }
    .accessibilityLabel(label)
    .accessibilityIdentifier(identifier)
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

  public var body: some View {
    StreamedMedia(src: src, stream: stream, captions: captions, viewerClaims: viewerClaims ?? envClaims) { media in
      ZStack(alignment: .bottom) {
        #if canImport(AVKit)
          VideoPlayer(player: media.player)
        #else
          if let url = media.url { Link(messages["play"], destination: url) }
        #endif
        if let caption = media.caption {
          Text(caption)
            .font(.callout.weight(.medium))
            .foregroundStyle(.white)
            .multilineTextAlignment(.center)
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(Color.black.opacity(0.75), in: RoundedRectangle(cornerRadius: 6))
            .padding(.bottom, 44)
            .padding(.horizontal, 12)
            .accessibilityLabel(caption)
            .accessibilityIdentifier("calmlens.video.caption")
        }
        if media.hasCaptions {
          HStack {
            Spacer()
            CaptionsToggle(isOn: media.showCaptions, label: messages["captions"], identifier: "calmlens.video.captions-toggle")
              .padding(8)
          }
          .frame(maxHeight: .infinity, alignment: .topTrailing)
        }
      }
      .background(style.surface)
      .clipShape(RoundedRectangle(cornerRadius: style.radius))
      .accessibilityLabel(alt ?? messages["videoLabel"])
    }
  }
}

/// Plays a CalmLens audio asset (`stream` HLS playlist with rendered fallback) below its waveform,
/// which seeks when tapped, with WebVTT captions when available.
public struct CalmLensAudio: View {
  private let src: String
  private let stream: Bool
  private let captions: Bool
  private let waveform: Bool
  private let viewerClaims: ViewerClaims?
  private let messages: CalmLensMessages
  private let alt: String?
  @Environment(\.calmLensImageLoader) private var imageLoader
  @Environment(\.calmLensViewerClaims) private var envClaims
  @Environment(\.calmLensStyle) private var style
  @State private var still: Image?
  /// The waveform that couldn't be loaded, whose space is given up.
  @State private var missingWaveform: URL?

  public init(src: String, stream: Bool = true, captions: Bool = true, waveform: Bool = true, alt: String? = nil,
    viewerClaims: ViewerClaims? = nil, messages: CalmLensMessages = .viewer)
  {
    self.src = src
    self.stream = stream
    self.captions = captions
    self.waveform = waveform
    self.alt = alt
    self.viewerClaims = viewerClaims
    self.messages = messages
  }

  public var body: some View {
    let claims = viewerClaims ?? envClaims
    let label = alt ?? messages["audioLabel"]
    let waveformURL = waveform ? assetResourceURL(src, "preview", claims) : nil
    StreamedMedia(src: src, stream: stream, captions: captions, viewerClaims: claims) { media in
      VStack(spacing: 8) {
        if let waveformURL, waveformURL != missingWaveform { waveformImage(media) }
        if media.hasCaptions {
          HStack(spacing: 8) {
            Text(media.caption ?? "")
              .font(.callout)
              .foregroundStyle(style.text)
              .frame(maxWidth: .infinity, alignment: .leading)
              .accessibilityIdentifier("calmlens.audio.caption")
            CaptionsToggle(isOn: media.showCaptions, label: messages["captions"], identifier: "calmlens.audio.captions-toggle")
          }
        }
        #if canImport(AVKit)
          AudioControls(player: media.player, label: label, playLabel: messages["play"])
        #else
          if let url = media.url { Link(messages["play"], destination: url) }
        #endif
      }
      .padding(12)
      .frame(maxWidth: .infinity)
      .background(style.surface)
      .clipShape(RoundedRectangle(cornerRadius: style.radius))
      .accessibilityElement(children: .contain)
      .accessibilityLabel(label)
      .accessibilityIdentifier("calmlens.audio")
    }
    .task(id: waveformURL) {
      still = nil
      missingWaveform = nil
      guard let waveformURL else { return }
      let image = await imageLoader.load(waveformURL)
      if Task.isCancelled { return }
      still = image
      if image == nil { missingWaveform = waveformURL }
    }
  }

  private func waveformImage(_ media: StreamedPlayback) -> some View {
    GeometryReader { proxy in
      ZStack {
        if let still { still.resizable() }
      }
      .frame(width: proxy.size.width, height: proxy.size.height)
      .contentShape(Rectangle())
      #if canImport(AVKit)
        .onTapGesture { point in media.player.seek(toFraction: point.x / max(proxy.size.width, 1)) }
      #endif
    }
    .frame(height: 64)
    // Time runs left to right in every language.
    .environment(\.layoutDirection, .leftToRight)
    .accessibilityHidden(true)
  }
}

#if canImport(AVKit)
  extension AVPlayer {
    /// The current item's length in seconds, or nil until it's known.
    fileprivate var knownDuration: TimeInterval? {
      guard let seconds = currentItem?.duration.seconds, seconds.isFinite, seconds > 0 else { return nil }
      return seconds
    }

    fileprivate func seek(toSeconds seconds: TimeInterval) { seek(to: CMTime(seconds: seconds, preferredTimescale: 600)) }

    fileprivate func seek(toFraction fraction: Double) {
      guard let knownDuration else { return }
      seek(toSeconds: knownDuration * min(1, max(0, fraction)))
    }
  }

  /// Play and pause, a position to drag and the time: AVKit's own player leaves room for a picture.
  private struct AudioControls: View {
    let player: AVPlayer
    let label: String
    let playLabel: String
    @Environment(\.calmLensStyle) private var style
    @State private var playing = false
    @State private var position: TimeInterval = 0
    @State private var duration: TimeInterval?
    @State private var dragging = false

    var body: some View {
      HStack(spacing: 12) {
        Button(action: toggle) {
          Image(systemName: playing ? "pause.fill" : "play.fill")
            .font(.title2)
            .frame(width: 44, height: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(style.accent)
        .accessibilityLabel(playLabel)
        .accessibilityAddTraits(playing ? [.startsMediaSession, .isSelected] : .startsMediaSession)
        .accessibilityIdentifier("calmlens.audio.play")
        Slider(
          value: Binding(
            get: { min(position, duration ?? 1) },
            set: { next in
              position = next
              player.seek(toSeconds: next)
            }),
          in: 0...(duration ?? 1)
        ) { dragging = $0 }
          .tint(style.accent)
          .disabled(duration == nil)
          .accessibilityLabel(label)
          .accessibilityValue(time)
          .accessibilityIdentifier("calmlens.audio.position")
        Text(time)
          .font(.footnote.monospacedDigit())
          .foregroundStyle(style.muted)
          .fixedSize()
          .accessibilityHidden(true)
      }
      .environment(\.layoutDirection, .leftToRight)
      .task {
        while !Task.isCancelled {
          playing = player.timeControlStatus != .paused
          duration = player.knownDuration
          let seconds = player.currentTime().seconds
          if !dragging, seconds.isFinite { position = seconds }
          try? await Task.sleep(for: .milliseconds(200))
        }
      }
    }

    private var time: String {
      func clock(_ seconds: TimeInterval) -> String {
        Duration.seconds(seconds.rounded(.down)).formatted(.time(pattern: seconds >= 3600 ? .hourMinuteSecond : .minuteSecond))
      }
      return duration.map { "\(clock(position)) / \(clock($0))" } ?? clock(position)
    }

    private func toggle() {
      if player.timeControlStatus != .paused {
        player.pause()
        playing = false
        return
      }
      if let duration, player.currentTime().seconds >= duration - 0.1 { player.seek(toSeconds: 0) }
      player.play()
      playing = true
    }
  }
#endif

/// One of an asset's resources, such as its stream, for the viewer.
private func assetResourceURL(_ src: String, _ resource: String, _ claims: ViewerClaims?) -> URL? {
  guard !src.isEmpty else { return nil }
  return (try? CdnUrls.appendAssetLocation(assetBaseURL(of: src), resource: resource, viewerClaims: claims)).flatMap(URL.init(string:))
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
