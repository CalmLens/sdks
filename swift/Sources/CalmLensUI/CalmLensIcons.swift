#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
import SwiftUI

/// The views' icons, by the same names as the JavaScript components' `icons`. Each is a symbol or
/// an image of your own, shown in the colour of the text around it; those left out keep the
/// system's symbol:
///
/// ```swift
/// CalmLensAudio(src: url)
///   .calmLensIcons(CalmLensIcons(play: Image("Play"), pause: Image("Pause")))
/// ```
public struct CalmLensIcons: Sendable {
  public var play: Image
  public var pause: Image
  public var star: Image
  public var starFilled: Image
  /// Adds a reaction.
  public var react: Image
  public var report: Image
  /// Opens a menu of more actions.
  public var more: Image
  public var attach: Image
  public var send: Image
  /// Adds a photo.
  public var add: Image
  /// Removes, cancels or closes.
  public var remove: Image
  /// Marks what's chosen.
  public var check: Image
  public var success: Image
  public var warning: Image
  public var error: Image
  public var camera: Image
  public var folder: Image
  /// The photo library, and an image without a preview.
  public var image: Image
  public var video: Image
  public var audio: Image
  public var document: Image
  /// Any other file.
  public var file: Image
  /// Goes back, such as moving a photo earlier.
  public var previousPage: Image
  /// Goes on, such as into a folder.
  public var nextPage: Image
  /// The captions show.
  public var captions: Image
  public var captionsOff: Image
  /// Turns an image.
  public var rotate: Image
  /// Mirrors an image left to right.
  public var mirror: Image
  public var zoomIn: Image
  public var zoomOut: Image
  /// Drags a page to its place.
  public var grip: Image

  public init(play: Image = Image(systemName: "play.fill"), pause: Image = Image(systemName: "pause.fill"),
    star: Image = Image(systemName: "star"), starFilled: Image = Image(systemName: "star.fill"),
    react: Image = Image(systemName: "face.smiling"), report: Image = Image(systemName: "flag"),
    more: Image = Image(systemName: "ellipsis"), attach: Image = Image(systemName: "paperclip"),
    send: Image = Image(systemName: "arrow.up"), add: Image = Image(systemName: "plus"),
    remove: Image = Image(systemName: "xmark"), check: Image = Image(systemName: "checkmark"),
    success: Image = Image(systemName: "checkmark.circle"), warning: Image = Image(systemName: "exclamationmark.triangle"),
    error: Image = Image(systemName: "exclamationmark.circle"), camera: Image = Image(systemName: "camera"),
    folder: Image = Image(systemName: "folder"), image: Image = Image(systemName: "photo"),
    video: Image = Image(systemName: "film"), audio: Image = Image(systemName: "waveform"),
    document: Image = Image(systemName: "doc.text"), file: Image = Image(systemName: "doc"),
    previousPage: Image = Image(systemName: "chevron.backward"), nextPage: Image = Image(systemName: "chevron.forward"),
    captions: Image = Image(systemName: "captions.bubble.fill"), captionsOff: Image = Image(systemName: "captions.bubble"),
    rotate: Image = Image(systemName: "rotate.right"),
    mirror: Image = Image(systemName: "arrow.left.and.right.righttriangle.left.righttriangle.right"),
    zoomIn: Image = Image(systemName: "plus"), zoomOut: Image = Image(systemName: "minus"),
    grip: Image = Image(systemName: "line.3.horizontal"))
  {
    self.play = play
    self.pause = pause
    self.star = star
    self.starFilled = starFilled
    self.react = react
    self.report = report
    self.more = more
    self.attach = attach
    self.send = send
    self.add = add
    self.remove = remove
    self.check = check
    self.success = success
    self.warning = warning
    self.error = error
    self.camera = camera
    self.folder = folder
    self.image = image
    self.video = video
    self.audio = audio
    self.document = document
    self.file = file
    self.previousPage = previousPage
    self.nextPage = nextPage
    self.captions = captions
    self.captionsOff = captionsOff
    self.rotate = rotate
    self.mirror = mirror
    self.zoomIn = zoomIn
    self.zoomOut = zoomOut
    self.grip = grip
  }

  func source(_ source: CalmLensFileSource) -> Image {
    switch source {
    case .camera: camera
    case .photos: image
    case .files: folder
    }
  }

  /// The icon for an asset's kind.
  func kind(_ kind: String) -> Image {
    switch kind {
    case "image": image
    case "video": video
    case "audio": audio
    case "document": document
    default: file
    }
  }
}

private struct CalmLensIconsKey: EnvironmentKey {
  static let defaultValue = CalmLensIcons()
}

extension EnvironmentValues {
  var calmLensIcons: CalmLensIcons {
    get { self[CalmLensIconsKey.self] }
    set { self[CalmLensIconsKey.self] = newValue }
  }
}

extension View {
  /// Sets the icons of the CalmLens views inside this view.
  public func calmLensIcons(_ icons: CalmLensIcons) -> some View { environment(\.calmLensIcons, icons) }
}

/// One of the icons at a size, whether it's a symbol or an image. It grows with the reader's text.
struct IconView: View {
  let icon: Image
  @ScaledMetric private var size: CGFloat

  init(_ icon: Image, size: CGFloat = 16) {
    self.icon = icon
    _size = ScaledMetric(wrappedValue: size)
  }

  var body: some View {
    icon.renderingMode(.template).resizable().scaledToFit().frame(width: size, height: size).accessibilityHidden(true)
  }
}
#endif
