#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI
#if canImport(AVKit)
  import AVKit
#endif
#if os(macOS)
  import AppKit
#else
  import UIKit
#endif

/// What to show for an error the app's code threw: the views' own text for a CalmLens error code,
/// else the error's description when it has one, else `fallback`.
func failureText(_ error: any Error, _ messages: CalmLensMessages, fallback: String) -> String {
  if let error = error as? CalmLensError { return messages.has(error.code) ? messages[error.code] : fallback }
  let described = (error as? any LocalizedError)?.errorDescription ?? (error as NSError).userInfo[NSLocalizedDescriptionKey] as? String
  return described.flatMap { $0.isEmpty ? nil : $0 } ?? fallback
}

/// Has VoiceOver read `text` out, for a change the reader can't see.
@MainActor func announce(_ text: String) {
  guard !text.isEmpty else { return }
  #if os(macOS)
    guard let window = NSApplication.shared.mainWindow else { return }
    NSAccessibility.post(element: window, notification: .announcementRequested,
      userInfo: [.announcement: text, .priority: NSAccessibilityPriorityLevel.high.rawValue])
  #else
    UIAccessibility.post(notification: .announcement, argument: text)
  #endif
}

/// `url` when it is a web address or a file on the device, which are safe to load.
func safeMediaURL(_ url: String?) -> URL? {
  guard let url, let parsed = URL(string: url), ["https", "http", "file"].contains(parsed.scheme?.lowercased() ?? "") else { return nil }
  return parsed
}

/// An error under a form or list, with its icon.
struct ProblemText: View {
  let text: String
  let id: String

  @Environment(\.calmLensStyle) private var style
  @Environment(\.calmLensIcons) private var icons

  init(_ text: String, id: String) {
    self.text = text
    self.id = id
  }

  var body: some View {
    HStack(spacing: 6) {
      IconView(icons.error, size: 14)
      Text(text).accessibilityIdentifier(id)
    }
    .font(.footnote)
    .foregroundStyle(style.danger)
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

/// A picture, video or voice clip from the app's own address.
struct AttachedMedia: View {
  enum Kind { case image, video, audio }

  let kind: Kind
  let url: URL
  let label: String
  let id: String
  /// The media's width over its height. Without it, an image takes its own once it has loaded.
  var aspectRatio: CGFloat?
  let imageLoader: any CalmLensImageLoader
  /// Called when an image has taken its own shape.
  var resized: () -> Void = {}

  @State private var ownRatio: CGFloat?
  private var ratio: CGFloat { aspectRatio ?? ownRatio ?? 4 / 3 }

  @Environment(\.calmLensStyle) private var style

  var body: some View {
    switch kind {
    case .image:
      RemoteImage(url: url.absoluteString, loader: imageLoader, measured: { own in
        guard aspectRatio == nil, ownRatio == nil else { return }
        ownRatio = own
        resized()
      })
        .aspectRatio(ratio, contentMode: .fit)
        .background(style.surface)
        .clipShape(RoundedRectangle(cornerRadius: style.radius))
        .accessibilityElement()
        .accessibilityLabel(label)
        .accessibilityAddTraits(.isImage)
        .accessibilityIdentifier(id)
    case .video:
      VideoClip(url: url)
        .aspectRatio(ratio, contentMode: .fit)
        .clipShape(RoundedRectangle(cornerRadius: style.radius))
        .accessibilityLabel(label)
        .accessibilityIdentifier(id)
    case .audio:
      AudioClip(url: url, label: label).accessibilityIdentifier(id)
    }
  }
}

private struct VideoClip: View {
  let url: URL
  #if canImport(AVKit)
    @State private var player = AVPlayer()

    var body: some View {
      VideoPlayer(player: player)
        .task(id: url) { player.replaceCurrentItem(with: AVPlayerItem(url: url)) }
        .onDisappear { player.pause() }
    }
  #else
    var body: some View { Link(url.lastPathComponent, destination: url) }
  #endif
}

private struct AudioClip: View {
  let url: URL
  let label: String

  #if canImport(AVKit)
    @State private var player = AVPlayer()
    @State private var playing = false
    @Environment(\.calmLensIcons) private var icons

    var body: some View {
      Button {
        playing.toggle()
        if playing { player.play() } else { player.pause() }
      } label: {
        Label { Text(label) } icon: { IconView(playing ? icons.pause : icons.play) }
      }
      .buttonStyle(.borderless)
      .accessibilityAddTraits(.startsMediaSession)
      .task(id: url) {
        player.replaceCurrentItem(with: AVPlayerItem(url: url))
        // Back to the start once it ends, so the next press plays it again.
        for await ended in NotificationCenter.default.notifications(named: AVPlayerItem.didPlayToEndTimeNotification).map({ $0.object as? AVPlayerItem })
        where ended === player.currentItem {
          playing = false
          await player.seek(to: .zero)
        }
      }
      .onDisappear { player.pause() }
    }
  #else
    var body: some View { Link(label, destination: url) }
  #endif
}
#endif
