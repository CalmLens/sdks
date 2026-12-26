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
  /// Neither the stream nor the file could be played.
  let failed: Bool
  /// Loads it again after a failure.
  let reload: () -> Void
}

/// Plays an asset's HLS stream, then its rendered file when the stream fails, and follows its
/// WebVTT captions. The video and audio views draw `content` with it.
private struct StreamedMedia<Content: View>: View {
  let src: String
  let stream: Bool
  let captions: Bool
  let viewerClaims: ViewerClaims?
  /// Called when there is nothing left to play, and once something can be.
  var onFailed: () -> Void = {}
  var onLoaded: () -> Void = {}
  @ViewBuilder let content: (StreamedPlayback) -> Content
  @State private var failedStream: URL?
  @State private var failed = false
  @State private var cues: [WebVTTCue] = []
  @State private var activeCue: String?
  @State private var showCaptions = true
  #if canImport(AVKit)
    @State private var player = AVPlayer()
    @State private var currentItemURL: URL?
    /// Where to carry on from once the next file loads, after a failure.
    @State private var resume: MediaPlayback?
    @State private var loaded = false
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
      .onChange(of: assetBaseURL(of: src)) { _ in resume = nil }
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
          if let item = player.currentItem { follow(item) }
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
      return StreamedPlayback(url: url, player: player, hasCaptions: !cues.isEmpty, caption: caption, showCaptions: $showCaptions,
        failed: failed, reload: { load(url) })
    #else
      return StreamedPlayback(url: url, hasCaptions: !cues.isEmpty, caption: caption, showCaptions: $showCaptions, failed: false, reload: {})
    #endif
  }

  #if canImport(AVKit)
    private func syncPlayer(url: URL?) {
      guard currentItemURL != url else { return }
      load(url)
    }

    private func load(_ url: URL?) {
      guard let url else { return }
      currentItemURL = url
      failed = false
      loaded = false
      player.replaceCurrentItem(with: AVPlayerItem(url: url))
    }

    /// Notices an item that failed or loaded.
    private func follow(_ item: AVPlayerItem) {
      if item.status == .failed, !failed {
        let position = player.currentTime().seconds
        resume = resume ?? MediaPlayback(position: position.isFinite ? position : 0, playing: player.timeControlStatus != .paused)
        if let streamURL, currentItemURL == streamURL {
          failedStream = streamURL
        } else {
          failed = true
          player.pause()
          onFailed()
        }
      } else if item.status == .readyToPlay, !loaded {
        loaded = true
        if let resume {
          if resume.position > 0 { Task { await player.seek(toSeconds: resume.position) } }
          if resume.playing { player.play() }
        }
        resume = nil
        onLoaded()
      }
    }
  #endif
}

private struct CaptionsToggle: View {
  @Binding var isOn: Bool
  let label: String
  let identifier: String
  @Environment(\.calmLensIcons) private var icons

  var body: some View {
    Button {
      isOn.toggle()
    } label: {
      IconView(isOn ? icons.captions : icons.captionsOff, size: 18)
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

/// Plays a CalmLens audio asset (`stream` HLS playlist with rendered fallback) through its
/// waveform, which is its controls, with WebVTT captions when available. The waveform's shape comes
/// from the asset's info.
public struct CalmLensAudio: View {
  private let src: String
  private let stream: Bool
  private let captions: Bool
  private let waveform: Bool
  private let viewerClaims: ViewerClaims?
  private let messages: CalmLensMessages
  private let alt: String?
  /// The info an asset view has read already.
  private var info: JSONValue?
  private var onFailed: () -> Void = {}
  private var onLoaded: () -> Void = {}
  @Environment(\.calmLensViewerClaims) private var envClaims
  @Environment(\.calmLensTransport) private var transport
  @Environment(\.calmLensStyle) private var style
  @State private var ownInfo: JSONValue?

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

  /// An asset view's audio, whose failures the asset view answers.
  init(src: String, stream: Bool, alt: String, viewerClaims: ViewerClaims?, messages: CalmLensMessages, info: JSONValue?,
    onFailed: @escaping () -> Void, onLoaded: @escaping () -> Void)
  {
    self.init(src: src, stream: stream, alt: alt, viewerClaims: viewerClaims, messages: messages)
    self.info = info
    self.onFailed = onFailed
    self.onLoaded = onLoaded
  }

  public var body: some View {
    let claims = viewerClaims ?? envClaims
    let label = alt ?? messages["audioLabel"]
    StreamedMedia(src: src, stream: stream, captions: captions, viewerClaims: claims, onFailed: onFailed, onLoaded: onLoaded) { media in
      VStack(spacing: 8) {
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
          let content = (info ?? ownInfo)?["content"]
          let peaks = content?["rendered"]?["peaks"]?.array?.compactMap(\.double)
          AudioControls(media: media, peaks: peaks, still: content != nil && peaks?.isEmpty != false ? assetResourceURL(src, "preview", claims) : nil,
            waveform: waveform, knownDuration: content?["durationSeconds"]?.double ?? 0, messages: messages)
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
    .task(id: InfoRequest(src: src, region: claims?.region, ageConfirmed: claims?.ageConfirmed ?? false, wanted: waveform && info == nil)) {
      ownInfo = nil
      guard waveform, info == nil, !src.isEmpty else { return }
      // Without it, it still plays and seeks along a plain line.
      let read = try? await AssetView.fetchInfo(src: src, viewerClaims: claims, transport: transport)
      if !Task.isCancelled { ownInfo = read }
    }
  }

  private struct InfoRequest: Hashable {
    let src: String
    let region: String?
    let ageConfirmed: Bool
    let wanted: Bool
  }
}

#if canImport(AVKit)
  extension AVPlayer {
    /// The current item's length in seconds, or nil until it's known.
    fileprivate var knownDuration: TimeInterval? {
      guard let seconds = currentItem?.duration.seconds, seconds.isFinite, seconds > 0 else { return nil }
      return seconds
    }

    @discardableResult fileprivate func seek(toSeconds seconds: TimeInterval) async -> Bool {
      await seek(to: CMTime(seconds: seconds, preferredTimescale: 600), toleranceBefore: .zero, toleranceAfter: .zero)
    }
  }

  /// The waveform as the player's controls.
  private struct AudioControls: View {
    let media: StreamedPlayback
    let peaks: [Double]?
    /// The waveform's picture, for an asset processed before there were peaks.
    let still: URL?
    let waveform: Bool
    let knownDuration: TimeInterval
    let messages: CalmLensMessages
    @Environment(\.calmLensStyle) private var style
    @Environment(\.calmLensImageLoader) private var imageLoader
    @State private var playing = false
    @State private var waiting = false
    @State private var position: TimeInterval = 0
    @State private var duration: TimeInterval = 0
    /// Where it's to start, once it has loaded enough to seek.
    @State private var pending: TimeInterval?
    @State private var seeks = 0
    @State private var picture: Image?

    var body: some View {
      TimelineControl(options: options, id: "calmlens.audio", root: "calmlens.audio.waveform", height: waveform ? 64 : 44) { played in
        if !waveform {
          GeometryReader { proxy in
            ZStack(alignment: .leading) {
              Capsule().fill(style.text.opacity(0.5))
              Capsule().fill(style.accent).frame(width: proxy.size.width * played)
            }
          }
          .frame(height: 5)
          .frame(maxHeight: .infinity)
        } else if let picture {
          picture.resizable()
        } else {
          WaveformArt(peaks: peaks ?? [], played: played)
        }
      }
      .task(id: still) {
        picture = nil
        guard waveform, let still else { return }
        let image = await imageLoader.load(still)
        if !Task.isCancelled { picture = image }
      }
      .task {
        while !Task.isCancelled {
          follow()
          try? await Task.sleep(for: .milliseconds(playing ? 33 : 200))
        }
      }
    }

    private var options: TimelineOptions {
      TimelineOptions(currentTime: position, duration: duration > 0 ? duration : knownDuration, playing: playing, disabled: media.url == nil, messages: messages, onSeek: seek, onPlayingChange: { $0 ? play() : pause() }, waiting: waiting,
        failed: media.failed)
    }

    private func follow() {
      let player = media.player
      playing = player.timeControlStatus != .paused
      waiting = player.timeControlStatus == .waitingToPlayAtSpecifiedRate
      duration = player.knownDuration ?? duration
      if let pending {
        guard player.currentItem?.status == .readyToPlay else { return }
        self.pending = nil
        seek(pending)
        return
      }
      let seconds = player.currentTime().seconds
      // Until a seek is done the player still says where it was.
      if player.currentItem?.status == .readyToPlay, seeks == 0, seconds.isFinite { position = seconds }
    }

    private func seek(_ seconds: TimeInterval) {
      position = seconds
      guard media.player.currentItem?.status == .readyToPlay else {
        pending = seconds
        return
      }
      seeks += 1
      Task {
        await media.player.seek(toSeconds: seconds)
        seeks -= 1
      }
    }

    private func play() {
      if media.failed { media.reload() }
      let end = duration > 0 ? duration : knownDuration
      if end > 0, position >= end - 0.1 { seek(0) }
      media.player.play()
      playing = true
    }

    private func pause() {
      media.player.pause()
      playing = false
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
