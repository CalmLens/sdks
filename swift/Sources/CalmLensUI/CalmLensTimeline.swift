#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI
#if canImport(AVFoundation)
  import AVFoundation
#endif
#if canImport(UIKit)
  import UIKit
#endif

/// Which end of a range moved.
public enum CalmLensRangeEdge: String, Sendable { case start, end }

/// What waveforms and filmstrips both take.
struct TimelineOptions {
  var currentTime: TimeInterval = 0
  var duration: TimeInterval = 0
  var playing = false
  var range: ClosedRange<TimeInterval>?
  var minRange: TimeInterval = 0.1
  var trackOnly = false
  var label: String?
  var disabled = false
  var messages: CalmLensMessages = .viewer
  var onSeek: ((TimeInterval) -> Void)?
  var onPlayingChange: ((Bool) -> Void)?
  var onRangeChange: ((ClosedRange<TimeInterval>, CalmLensRangeEdge) -> Void)?
  /// The player is waiting for more to play.
  var waiting = false
  var failed = false

  var trims: Bool { range != nil && onRangeChange != nil }
}

/// The control's arithmetic, the same as the JavaScript components' `Timeline`.
enum Timeline {
  /// Seconds as `m:ss` or `h:mm:ss`, with tenths where a clip is cut that finely.
  static func clock(_ seconds: TimeInterval, tenths: Bool = false) -> String {
    let seconds = seconds.isFinite ? max(0, seconds) : 0
    let total = Int(tenths ? (seconds * 10).rounded() : seconds.rounded(.down))
    let whole = tenths ? total / 10 : total
    let hours = whole / 3600
    let minutes = whole % 3600 / 60
    let text = hours > 0 ? String(format: "%d:%02d:%02d", hours, minutes, whole % 60) : String(format: "%d:%02d", minutes, whole % 60)
    return tenths ? "\(text).\(total % 10)" : text
  }

  /// How far an assistive technology's step moves: five seconds, or less of a short sound.
  static func step(_ duration: TimeInterval) -> TimeInterval { duration >= 60 ? 5 : duration >= 10 ? 1 : 0.1 }

  static func clamp(_ value: Double, _ low: Double, _ high: Double) -> Double { min(max(low, high), max(low, value)) }

  /// Where a seek goes: inside the range, when there is one.
  static func seek(_ seconds: TimeInterval, _ range: ClosedRange<TimeInterval>?, _ duration: TimeInterval) -> TimeInterval {
    clamp(seconds, range?.lowerBound ?? 0, min(range?.upperBound ?? duration, duration))
  }

  /// The range with an end moved, in tenths of a second, which is as fine as the times it shows.
  static func trim(_ range: ClosedRange<TimeInterval>, _ edge: CalmLensRangeEdge, to seconds: TimeInterval, minRange: TimeInterval,
    duration: TimeInterval) -> ClosedRange<TimeInterval>
  {
    let tenth = (seconds * 10).rounded() / 10
    let end = min(range.upperBound, duration)
    switch edge {
    case .start: return clamp(tenth, 0, max(0, end - minRange))...end
    case .end:
      let start = min(range.lowerBound, duration)
      return start...clamp(tenth, min(duration, start + minRange), duration)
    }
  }

  /// The handle a finger or pointer takes at `x`, if one is near. Each stands just outside its end.
  static func edge(at x: CGFloat, _ range: ClosedRange<TimeInterval>, width: CGFloat, duration: TimeInterval, reach: CGFloat) -> CalmLensRangeEdge? {
    guard duration > 0 else { return nil }
    let start = abs(x - range.lowerBound / duration * width + handleWidth / 2)
    let end = abs(x - min(range.upperBound, duration) / duration * width - handleWidth / 2)
    guard min(start, end) <= reach else { return nil }
    return start <= end ? .start : .end
  }

  static let handleWidth: CGFloat = 12
}

/// The control waveforms and filmstrips share: it plays, seeks, shows the time and trims, along
/// whatever `art` draws. `art` is told how much has played, from 0 to 1.
struct TimelineControl<Art: View>: View {
  let options: TimelineOptions
  /// The accessibility identifiers' prefix.
  let id: String
  /// The control's own identifier, when it isn't the prefix.
  var root: String?
  var height: CGFloat = 64
  @ViewBuilder let art: (Double) -> Art

  /// Where the position is dragged to, until it's let go.
  @State private var preview: TimeInterval?
  /// Where it was moved to, until the app's own time catches up.
  @State private var moved: TimeInterval?
  /// The range as it was last trimmed, until the app gives one.
  @State private var trimmed: ClosedRange<TimeInterval>?
  @State private var drag: (edge: CalmLensRangeEdge?, offset: TimeInterval)?
  @Environment(\.calmLensStyle) private var style
  @Environment(\.calmLensIcons) private var icons
  @Environment(\.isEnabled) private var enabled

  private var duration: TimeInterval { options.duration.isFinite ? max(0, options.duration) : 0 }
  private var off: Bool { options.disabled || !enabled || duration <= 0 }
  private var time: TimeInterval { max(0, preview ?? moved ?? options.currentTime) }
  private var range: ClosedRange<TimeInterval>? { options.range == nil ? nil : trimmed ?? options.range }
  private var tenths: Bool { options.range != nil }

  var body: some View {
    VStack(spacing: 4) {
      HStack(spacing: 12) {
        if !options.trackOnly { playButton }
        track.padding(.horizontal, options.trims ? Timeline.handleWidth : 0)
      }
      if !options.trackOnly { times.padding(.leading, 56) }
    }
    // Time runs left to right in every language.
    .environment(\.layoutDirection, .leftToRight)
    .accessibilityElement(children: .contain)
    .accessibilityLabel(options.label ?? "")
    .accessibilityIdentifier(root ?? id)
    .onChange(of: options.currentTime) { _ in moved = nil }
    .onChange(of: options.range) { _ in if drag == nil { trimmed = nil } }
  }

  private var playButton: some View {
    Button { options.onPlayingChange?(!options.playing) } label: {
      ZStack {
        if options.playing, options.waiting { ProgressView().controlSize(.small).tint(style.accentText) }
        else { IconView(options.playing ? icons.pause : icons.play, size: 18) }
      }
      .foregroundStyle(style.accentText)
      .frame(width: 44, height: 44)
      .background(style.accent, in: Circle())
      .contentShape(Circle())
    }
    .buttonStyle(.plain)
    .disabled(options.disabled)
    .opacity(options.disabled ? 0.5 : 1)
    .accessibilityLabel(options.messages[options.playing ? "pause" : "play"])
    .accessibilityAddTraits(.startsMediaSession)
    .accessibilityIdentifier("\(id).play")
  }

  private var track: some View {
    GeometryReader { proxy in
      let width = proxy.size.width
      let x = { (seconds: TimeInterval) in duration > 0 ? CGFloat(Timeline.clamp(seconds / duration, 0, 1)) * width : 0 }
      let clip = range.map { (start: x($0.lowerBound), end: duration > 0 ? x($0.upperBound) : width) }
      ZStack(alignment: .topLeading) {
        art(duration > 0 ? Timeline.clamp(time / duration, 0, 1) : 0)
          .frame(width: width, height: height)
          // Outside the clip, what's drawn is faint.
          .mask(alignment: .leading) {
            if let clip {
              ZStack(alignment: .leading) {
                Color.black.opacity(0.35)
                Color.black.frame(width: max(0, clip.end - clip.start)).offset(x: clip.start)
              }
            } else {
              Color.black
            }
          }
          .allowsHitTesting(false)
          .accessibilityHidden(true)
        if let clip {
          VStack {
            style.accent.frame(height: 2)
            Spacer(minLength: 0)
            style.accent.frame(height: 2)
          }
          .frame(width: max(0, clip.end - clip.start), height: height)
          .offset(x: clip.start)
          .allowsHitTesting(false)
          .accessibilityHidden(true)
        }
        if time > 0, duration > 0 {
          Capsule().fill(style.text).frame(width: 2, height: height).offset(x: x(time) - 1)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
        }
        if options.trims, let clip {
          handle(.start).offset(x: clip.start - Timeline.handleWidth)
          handle(.end).offset(x: clip.end)
        }
        // The handles stand outside the track.
        touches(width, reaching: options.trims ? Timeline.handleWidth : 0)
        position.frame(width: width, height: height)
      }
    }
    .frame(height: height)
  }

  /// What assistive technology moves: the touches go to the track, which knows a scroll from a drag.
  private var position: some View {
    Color.clear
      .allowsHitTesting(false)
      .accessibilityElement()
      .accessibilityLabel(options.messages["audioPosition"])
      .accessibilityValue(options.messages.format("audioTime",
        ["time": Timeline.clock(time, tenths: tenths), "duration": Timeline.clock(duration, tenths: tenths)]))
      .accessibilityAdjustableAction { direction in
        let step = Timeline.step(duration)
        switch direction {
        case .increment: seek(time + step)
        case .decrement: seek(time - step)
        @unknown default: break
        }
      }
      .accessibilityAddTraits(.updatesFrequently)
      .disabled(off)
      .accessibilityIdentifier("\(id).position")
      .keyboardSteps(disabled: off) { seek(time + $0 * Timeline.step(duration)) }
  }

  private func handle(_ edge: CalmLensRangeEdge) -> some View {
    let value = (edge == .start ? range?.lowerBound : range.map { min($0.upperBound, duration) }) ?? 0
    return UnevenHandle(edge: edge)
      .fill(style.accent)
      .overlay { Capsule().fill(style.accentText).frame(width: 2, height: height * 0.3) }
      .frame(width: Timeline.handleWidth, height: height)
      .allowsHitTesting(false)
      .accessibilityElement()
      .accessibilityLabel(options.messages[edge == .start ? "clipStart" : "clipEnd"])
      .accessibilityValue(Timeline.clock(value, tenths: true))
      .accessibilityAdjustableAction { direction in
        switch direction {
        case .increment: trim(edge, to: value + 0.1)
        case .decrement: trim(edge, to: value - 0.1)
        @unknown default: break
        }
      }
      .disabled(off)
      .accessibilityIdentifier("\(id).\(edge.rawValue)")
      .keyboardSteps(disabled: off) { trim(edge, to: value + $0 * 0.1) }
  }

  private var times: some View {
    HStack(spacing: 12) {
      if options.failed {
        Text(options.messages["audioFailed"]).foregroundStyle(style.danger).accessibilityIdentifier("\(id).error")
        Spacer(minLength: 0)
      } else {
        Text(Timeline.clock(time, tenths: tenths)).accessibilityIdentifier("\(id).current")
        Spacer(minLength: 0)
        if let range {
          Text("\(Timeline.clock(range.lowerBound, tenths: true)) – \(Timeline.clock(duration > 0 ? min(range.upperBound, duration) : range.upperBound, tenths: true))")
            .accessibilityIdentifier("\(id).clip")
          Spacer(minLength: 0)
        }
        Text(duration > 0 ? Timeline.clock(duration, tenths: tenths) : "–:––").accessibilityIdentifier("\(id).duration")
      }
    }
    .font(.footnote.monospacedDigit())
    .foregroundStyle(style.muted)
    // The position's value already says them.
    .accessibilityHidden(!options.failed)
  }

  @ViewBuilder private func touches(_ width: CGFloat, reaching pad: CGFloat) -> some View {
    #if os(iOS) || os(visionOS)
      TrackTouches(enabled: !off, began: { begin($0 - pad, width, reach: 24) }, moved: { move($0 - pad, width) }, ended: { end($0 - pad, width) },
        cancelled: cancel)
        .frame(width: width + 2 * pad, height: height)
        .offset(x: -pad)
        .accessibilityHidden(true)
    #else
      Color.clear.contentShape(Rectangle())
        .gesture(
          DragGesture(minimumDistance: 0)
            .onChanged { value in
              if drag == nil { begin(value.startLocation.x - pad, width, reach: 14) }
              move(value.location.x - pad, width)
            }
            .onEnded { end($0.location.x - pad, width) },
          including: off ? .none : .all)
        .frame(width: width + 2 * pad, height: height)
        .offset(x: -pad)
        .accessibilityHidden(true)
    #endif
  }

  private func seconds(_ x: CGFloat, _ width: CGFloat) -> TimeInterval { width > 0 ? Double(x / width) * duration : 0 }

  private func begin(_ x: CGFloat, _ width: CGFloat, reach: CGFloat) {
    guard options.trims, let range, let edge = Timeline.edge(at: x, range, width: width, duration: duration, reach: reach) else {
      drag = (nil, 0)
      return
    }
    drag = (edge, (edge == .start ? range.lowerBound : min(range.upperBound, duration)) - seconds(x, width))
  }

  private func move(_ x: CGFloat, _ width: CGFloat) {
    guard let drag else { return }
    if let edge = drag.edge { trim(edge, to: seconds(x, width) + drag.offset) } else { preview = Timeline.clamp(seconds(x, width), 0, duration) }
  }

  private func end(_ x: CGFloat, _ width: CGFloat) {
    let edge = drag?.edge
    cancel()
    if edge == nil { seek(seconds(x, width)) }
  }

  private func cancel() {
    drag = nil
    preview = nil
  }

  private func seek(_ seconds: TimeInterval) {
    guard !off else { return }
    let time = Timeline.seek(seconds, range, duration)
    moved = time
    options.onSeek?(time)
  }

  private func trim(_ edge: CalmLensRangeEdge, to seconds: TimeInterval) {
    guard !off, let range, let onRangeChange = options.onRangeChange else { return }
    let next = Timeline.trim(range, edge, to: seconds, minRange: options.minRange, duration: duration)
    guard next != range else { return }
    trimmed = next
    onRangeChange(next, edge)
  }
}

extension View {
  /// Moves a control by -1 or 1 with a Mac's arrow keys.
  @ViewBuilder fileprivate func keyboardSteps(disabled: Bool, _ step: @escaping (Double) -> Void) -> some View {
    #if os(macOS)
      focusable(!disabled).onMoveCommand { direction in
        switch direction {
        case .right, .up: step(1)
        case .left, .down: step(-1)
        @unknown default: break
        }
      }
    #else
      self
    #endif
  }
}

/// A handle's outline, rounded on the side away from the clip.
private struct UnevenHandle: Shape {
  let edge: CalmLensRangeEdge

  func path(in rect: CGRect) -> Path {
    var path = Path(roundedRect: rect, cornerRadius: 4)
    path.addRect(CGRect(x: edge == .start ? rect.midX : rect.minX, y: rect.minY, width: rect.width / 2, height: rect.height))
    return path
  }
}

#if os(iOS) || os(visionOS)
  /// A tap or a sideways drag. SwiftUI's own drag would take a scroll that starts here too.
  private struct TrackTouches: UIViewRepresentable {
    let enabled: Bool
    let began: (CGFloat) -> Void
    let moved: (CGFloat) -> Void
    let ended: (CGFloat) -> Void
    let cancelled: () -> Void

    func makeUIView(context: Context) -> UIView {
      let view = UIView()
      let pan = UIPanGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.pan))
      pan.maximumNumberOfTouches = 1
      pan.delegate = context.coordinator
      view.addGestureRecognizer(pan)
      view.addGestureRecognizer(UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.tap)))
      return view
    }

    func updateUIView(_ view: UIView, context: Context) {
      context.coordinator.touches = self
      view.isUserInteractionEnabled = enabled
    }

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    @MainActor final class Coordinator: NSObject, UIGestureRecognizerDelegate {
      var touches: TrackTouches
      /// Where the finger went down: a quick drag is far from there before it's recognised.
      private var down: CGFloat = 0

      init(_ touches: TrackTouches) { self.touches = touches }

      @objc func tap(_ tap: UITapGestureRecognizer) {
        let x = tap.location(in: tap.view).x
        touches.began(x)
        touches.ended(x)
      }

      @objc func pan(_ pan: UIPanGestureRecognizer) {
        let x = pan.location(in: pan.view).x
        switch pan.state {
        case .began:
          touches.began(down)
          touches.moved(x)
        case .changed: touches.moved(x)
        case .ended: touches.ended(x)
        default: touches.cancelled()
        }
      }

      func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        down = touch.location(in: recognizer.view).x
        return true
      }

      func gestureRecognizerShouldBegin(_ recognizer: UIGestureRecognizer) -> Bool {
        guard let pan = recognizer as? UIPanGestureRecognizer else { return true }
        let velocity = pan.velocity(in: pan.view)
        return abs(velocity.x) > abs(velocity.y)
      }
    }
  }
#endif

/// The waveform's shape: rounded segments of one width, as tall as the audio is loud.
enum WaveformShape {
  static let segmentWidth: CGFloat = 5
  /// From one segment to the next, about.
  static let pitch: CGFloat = 9
  /// Above 1, so the difference between loud and quiet is easier to see.
  static let contrast = 1.4

  static func count(_ width: CGFloat) -> Int { max(1, Int((width / pitch).rounded())) }

  /// How loud the audio is at `count` points, from peaks of any number.
  private static func loudness(_ peaks: [Double], _ count: Int) -> [Double] {
    let at = { (index: Int) in peaks.indices.contains(index) && peaks[index].isFinite ? min(1, max(0, peaks[index])) : 0 }
    return (0..<count).map { point in
      if peaks.count < count {
        let position = Double(point * max(0, peaks.count - 1)) / Double(max(1, count - 1))
        let before = Int(position)
        return at(before) + (at(min(before + 1, peaks.count - 1)) - at(before)) * (position - Double(before))
      }
      let start = point * peaks.count / count
      let end = (point + 1) * peaks.count / count
      let values = (start..<end).map(at)
      // The average evens out a click, and the loudest keeps a beat.
      return 0.6 * values.reduce(0, +) / Double(values.count) + 0.4 * (values.max() ?? 0)
    }
  }

  /// Each segment's height, from 0 to 1. The loudest is 1, however quiet the recording.
  static func heights(_ peaks: [Double], _ count: Int) -> [Double] {
    let loudness = loudness(peaks, count)
    let loudest = loudness.max() ?? 0
    // Next to nothing is a silence, not a quiet recording.
    guard loudest > 0.01 else { return loudness.map { _ in 0 } }
    return loudness.map { pow($0 / loudest, contrast) }
  }

  /// The segments in a space of `size`. A silent one is a dot.
  static func path(_ peaks: [Double], in size: CGSize, inset: CGFloat) -> Path {
    let count = count(size.width)
    let pitch = size.width / CGFloat(count)
    let room = max(0, size.height - 2 * inset - segmentWidth)
    return Path { path in
      for (index, value) in heights(peaks, count).enumerated() {
        let height = value * room + segmentWidth
        path.addRoundedRect(
          in: CGRect(x: (CGFloat(index) + 0.5) * pitch - segmentWidth / 2, y: (size.height - height) / 2, width: segmentWidth, height: height),
          cornerSize: CGSize(width: segmentWidth / 2, height: segmentWidth / 2))
      }
    }
  }
}

/// The segments, with the part that has played in the accent colour.
struct WaveformArt: View {
  let peaks: [Double]
  let played: Double
  /// Clear of the clip's outline.
  var inset: CGFloat = 1
  @Environment(\.calmLensStyle) private var style

  var body: some View {
    Canvas { context, size in
      let shape = WaveformShape.path(peaks, in: size, inset: inset)
      let x = size.width * played
      var before = context
      before.clip(to: Path(CGRect(x: 0, y: 0, width: x, height: size.height)))
      before.fill(shape, with: .color(style.accent))
      var after = context
      after.clip(to: Path(CGRect(x: x, y: 0, width: size.width - x, height: size.height)))
      // At least 3:1 on the page, in light and dark.
      after.fill(shape, with: .color(style.text.opacity(0.5)))
    }
  }
}

/// Audio's waveform, which is also its controls: press play, and tap or drag along it to seek. Give
/// it your player's time, and move the player in `onSeek` and `onPlayingChange`:
///
/// ```swift
/// CalmLensWaveform(peaks: peaks, currentTime: time, duration: length, playing: playing,
///   onSeek: { player.seek(to: $0) }, onPlayingChange: { $0 ? player.play() : player.pause() })
/// ```
///
/// `CalmLensAudio` plays an asset through one by itself.
public struct CalmLensWaveform: View {
  private let peaks: [Double]
  private let options: TimelineOptions

  /// - Parameters:
  ///   - peaks: how loud the audio is, from 0 to 1 and evenly spaced: `content.rendered.peaks` of
  ///     an asset's info
  ///   - currentTime: the position, in seconds
  ///   - duration: the length, in seconds
  ///   - range: marks the part that plays. With `onRangeChange`, it has a handle at each end
  ///   - minRange: the shortest `range` the handles leave, in seconds
  ///   - trackOnly: leaves out the play button and the times
  ///   - label: what it plays, for VoiceOver
  ///   - onSeek: the reader moved to this many seconds
  ///   - onPlayingChange: the reader pressed play (`true`) or pause
  ///   - onRangeChange: the reader is moving a handle. Pass the range you keep back as `range`
  public init(peaks: [Double], currentTime: TimeInterval = 0, duration: TimeInterval = 0, playing: Bool = false,
    range: ClosedRange<TimeInterval>? = nil, minRange: TimeInterval = 0.1, trackOnly: Bool = false, label: String? = nil,
    disabled: Bool = false, messages: CalmLensMessages = .viewer, onSeek: ((TimeInterval) -> Void)? = nil,
    onPlayingChange: ((Bool) -> Void)? = nil, onRangeChange: ((ClosedRange<TimeInterval>, CalmLensRangeEdge) -> Void)? = nil)
  {
    self.peaks = peaks
    options = TimelineOptions(currentTime: currentTime, duration: duration, playing: playing, range: range, minRange: minRange,
      trackOnly: trackOnly, label: label, disabled: disabled, messages: messages, onSeek: onSeek, onPlayingChange: onPlayingChange,
      onRangeChange: onRangeChange)
  }

  public var body: some View {
    TimelineControl(options: options, id: "calmlens.waveform") { played in
      WaveformArt(peaks: peaks, played: played, inset: options.trims ? 7 : 1)
    }
  }
}

/// A video's frames along its length, which are also its controls: press play, and tap or drag
/// along them to seek. Give it your player's time, and move the player in `onSeek` and
/// `onPlayingChange`. With `range` and `onRangeChange`, it trims.
public struct CalmLensFilmstrip: View {
  private let src: String
  private let options: TimelineOptions
  @State private var ownDuration: TimeInterval = 0

  /// - Parameters:
  ///   - src: the video file to take the frames from, on the web or the device; not a stream
  ///   - currentTime: the position, in seconds
  ///   - duration: the length, in seconds; the file's own until you give one
  ///   - range: marks the part that plays. With `onRangeChange`, it has a handle at each end
  ///   - minRange: the shortest `range` the handles leave, in seconds
  ///   - trackOnly: leaves out the play button and the times
  ///   - label: what it plays, for VoiceOver
  ///   - onSeek: the reader moved to this many seconds
  ///   - onPlayingChange: the reader pressed play (`true`) or pause
  ///   - onRangeChange: the reader is moving a handle. Pass the range you keep back as `range`
  public init(src: String, currentTime: TimeInterval = 0, duration: TimeInterval = 0, playing: Bool = false,
    range: ClosedRange<TimeInterval>? = nil, minRange: TimeInterval = 0.1, trackOnly: Bool = false, label: String? = nil,
    disabled: Bool = false, messages: CalmLensMessages = .viewer, onSeek: ((TimeInterval) -> Void)? = nil,
    onPlayingChange: ((Bool) -> Void)? = nil, onRangeChange: ((ClosedRange<TimeInterval>, CalmLensRangeEdge) -> Void)? = nil)
  {
    self.src = src
    options = TimelineOptions(currentTime: currentTime, duration: duration, playing: playing, range: range, minRange: minRange,
      trackOnly: trackOnly, label: label, disabled: disabled, messages: messages, onSeek: onSeek, onPlayingChange: onPlayingChange,
      onRangeChange: onRangeChange)
  }

  public var body: some View {
    var options = options
    if options.duration <= 0 { options.duration = ownDuration }
    return TimelineControl(options: options, id: "calmlens.filmstrip") { _ in FilmstripFrames(src: src, duration: $ownDuration) }
  }
}

/// The frames, drawn as they're read.
private struct FilmstripFrames: View {
  let src: String
  @Binding var duration: TimeInterval
  @State private var frames: [CGImage?] = []
  @Environment(\.calmLensStyle) private var style
  @Environment(\.displayScale) private var displayScale

  private struct Reading: Hashable {
    let src: String
    let width: Int
  }

  var body: some View {
    GeometryReader { proxy in
      HStack(spacing: 0) {
        ForEach(frames.indices, id: \.self) { index in
          Color.clear
            .overlay { if let frame = frames[index] { Image(decorative: frame, scale: displayScale).resizable().scaledToFill() } }
            .clipped()
        }
      }
      .frame(width: proxy.size.width, height: proxy.size.height)
      .background(style.surface)
      .clipShape(RoundedRectangle(cornerRadius: 4))
      .task(id: Reading(src: src, width: Int(proxy.size.width))) { await read(proxy.size) }
    }
  }

  private func read(_ size: CGSize) async {
    frames = []
    duration = 0
    #if canImport(AVFoundation)
      guard size.width > 0, size.height > 0, let url = safeMediaURL(src) else { return }
      let asset = AVURLAsset(url: url)
      guard let length = try? await asset.load(.duration).seconds, length.isFinite, length > 0,
        let video = try? await asset.loadTracks(withMediaType: .video).first,
        let (natural, transform) = try? await video.load(.naturalSize, .preferredTransform), !Task.isCancelled
      else { return }
      duration = length
      let shape = natural.applying(transform)
      guard shape.width != 0, shape.height != 0 else { return }
      let fits = Int((size.width / (size.height * abs(shape.width / shape.height))).rounded())
      let count = min(16, max(4, fits))
      frames = Array(repeating: nil, count: count)
      let generator = AVAssetImageGenerator(asset: asset)
      generator.appliesPreferredTrackTransform = true
      // Close enough to tell the frames apart, without decoding every one between.
      let near = CMTime(seconds: length / Double(count) / 2, preferredTimescale: 600)
      generator.requestedTimeToleranceBefore = near
      generator.requestedTimeToleranceAfter = near
      generator.maximumSize = CGSize(width: 0, height: size.height * displayScale)
      let times = (0..<count).map { CMTime(seconds: min(max(0, length - 0.05), (Double($0) + 0.5) / Double(count) * length), preferredTimescale: 600) }
      for await result in generator.images(for: times) {
        if Task.isCancelled { return }
        if case .success(let requested, let image, _) = result, let index = times.firstIndex(of: requested) { frames[index] = image }
      }
    #endif
  }
}
#endif
