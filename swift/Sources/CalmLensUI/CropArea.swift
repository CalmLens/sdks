#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import SwiftUI

/// The part of an image to keep, in the image's own pixels before it's turned, and how to turn it.
public struct CalmLensImageCrop: Sendable, Hashable {
  public enum Shape: String, Sendable { case rectangle, circle }
  /// `horizontal` mirrors it left to right.
  public enum Flip: String, Sendable { case horizontal = "h" }

  public var x: Double
  public var y: Double
  public var width: Double
  public var height: Double
  /// How far to turn it clockwise, after any flip: 0, 90, 180 or 270.
  public var rotate: Int
  public var flip: Flip?
  public var shape: Shape

  public init(x: Double, y: Double, width: Double, height: Double, rotate: Int = 0, flip: Flip? = nil, shape: Shape = .rectangle) {
    self.x = x
    self.y = y
    self.width = width
    self.height = height
    self.rotate = rotate
    self.flip = flip
    self.shape = shape
  }
}

/// A crop as a CDN transform, to deliver the image cropped without uploading it again. Add a `width`
/// or a `format` as you would to any other. A circle's corners are transparent, in formats that can be.
public func cropTransform(_ crop: CalmLensImageCrop) -> CdnTransform {
  var options: [String: TransformValue] = [
    "trim": .options(["left": .number(crop.x), "top": .number(crop.y), "width": .number(crop.width), "height": .number(crop.height)])
  ]
  if crop.rotate != 0 { options["rotate"] = .number(Double(crop.rotate)) }
  if let flip = crop.flip { options["flip"] = .string(flip.rawValue) }
  if crop.shape == .circle { options["radius"] = "max" }
  return .options(options)
}

/// How an image is turned: by quarter turns clockwise, then mirrored left to right.
struct CropTurn: Equatable {
  var quarters = 0
  var mirrored = false

  /// A quarter turn clockwise of what is seen, which is the other way round in a mirror.
  var clockwise: CropTurn { CropTurn(quarters: (quarters + (mirrored ? 3 : 1)) % 4, mirrored: mirrored) }
}

/// The corners last, so one is on top where it meets an edge.
enum CropHandle: String, CaseIterable {
  case n, e, s, w, nw, ne, sw, se

  var isWest: Bool { rawValue.hasSuffix("w") }
  var isEast: Bool { rawValue.hasSuffix("e") }
  var isNorth: Bool { rawValue.hasPrefix("n") }
  var isSouth: Bool { rawValue.hasPrefix("s") }
  var isCorner: Bool { rawValue.count == 2 }
}

extension CGSize {
  fileprivate var turned: CGSize { CGSize(width: height, height: width) }
}

/// The cropper's arithmetic, the same as the JavaScript components'. Areas are in an image's pixels.
enum CropArea {
  static func clamp(_ value: CGFloat, _ low: CGFloat, _ high: CGFloat) -> CGFloat { min(max(value, low), high) }

  /// The smallest a selection can be on each side, so it can always be picked up again.
  private static func minimumSide(_ image: CGSize) -> CGFloat { max(1, min(image.width, image.height) / 20) }

  /// The largest area of a ratio in the middle of the image: all of it, without a ratio.
  static func largest(_ image: CGSize, ratio: CGFloat? = nil) -> CGRect {
    guard let ratio, ratio > 0 else { return CGRect(origin: .zero, size: image) }
    let width = min(image.width, image.height * ratio)
    let height = width / ratio
    return CGRect(x: (image.width - width) / 2, y: (image.height - height) / 2, width: width, height: height)
  }

  static func move(_ area: CGRect, in image: CGSize, dx: CGFloat, dy: CGFloat) -> CGRect {
    CGRect(x: clamp(area.minX + dx, 0, image.width - area.width), y: clamp(area.minY + dy, 0, image.height - area.height),
      width: area.width, height: area.height)
  }

  /// The same area of the image once it's turned a quarter clockwise.
  static func turn(_ area: CGRect, in image: CGSize) -> CGRect {
    CGRect(x: image.height - area.minY - area.height, y: area.minX, width: area.height, height: area.width)
  }

  static func mirror(_ area: CGRect, in image: CGSize) -> CGRect {
    CGRect(x: image.width - area.minX - area.width, y: area.minY, width: area.width, height: area.height)
  }

  /// Drags a corner to a point, keeping the opposite corner still and the ratio, if there is one. An
  /// edge, which has no ratio to keep, only moves itself.
  static func resize(_ area: CGRect, in image: CGSize, _ handle: CropHandle, to point: CGPoint, ratio: CGFloat? = nil) -> CGRect {
    let anchorX = handle.isWest ? area.minX + area.width : area.minX
    let anchorY = handle.isNorth ? area.minY + area.height : area.minY
    let roomX = handle.isWest ? anchorX : image.width - anchorX
    let roomY = handle.isNorth ? anchorY : image.height - anchorY
    let minimum = minimumSide(image)
    var width = area.width
    var height = area.height
    if handle.isWest || handle.isEast {
      width = clamp(handle.isWest ? anchorX - point.x : point.x - anchorX, min(minimum, roomX), roomX)
    }
    if handle.isNorth || handle.isSouth {
      height = clamp(handle.isNorth ? anchorY - point.y : point.y - anchorY, min(minimum, roomY), roomY)
    }
    if let ratio, ratio > 0 {
      width = min(max(width, height * ratio), roomX, roomY * ratio)
      height = width / ratio
    }
    return CGRect(x: handle.isWest ? anchorX - width : anchorX, y: handle.isNorth ? anchorY - height : anchorY, width: width, height: height)
  }

  /// The CDN turns an image after flipping it, and the cropper mirrors what is already turned.
  private static func opposite(_ quarters: Int) -> Int { (4 - quarters) % 4 }

  private static func turn(_ area: CGRect, in size: CGSize, times: Int) -> (area: CGRect, size: CGSize) {
    (0..<times).reduce((area, size)) { from, _ in (turn(from.0, in: from.1), from.1.turned) }
  }

  /// An area of the turned image as a crop of the image itself, in whole pixels.
  static func crop(_ area: CGRect, of image: CGSize, _ turn: CropTurn, _ shape: CalmLensImageCrop.Shape) -> CalmLensImageCrop {
    let turned = turn.quarters % 2 == 1 ? image.turned : image
    let upright = self.turn(turn.mirrored ? mirror(area, in: turned) : area, in: turned, times: opposite(turn.quarters)).area
    let x = upright.minX.rounded()
    let y = upright.minY.rounded()
    let width = max(1, (upright.minX + upright.width).rounded() - x)
    let height = max(1, (upright.minY + upright.height).rounded() - y)
    return CalmLensImageCrop(x: x, y: y, width: width, height: shape == .circle ? width : height,
      rotate: (turn.mirrored ? opposite(turn.quarters) : turn.quarters) * 90, flip: turn.mirrored ? .horizontal : nil, shape: shape)
  }

  /// The other way: what to select, and how the image is turned, for a crop.
  static func area(_ crop: CalmLensImageCrop, of image: CGSize) -> (area: CGRect, size: CGSize, turn: CropTurn) {
    let quarters = ((crop.rotate / 90) % 4 + 4) % 4
    let mirrored = crop.flip == .horizontal
    let turn = CropTurn(quarters: mirrored ? opposite(quarters) : quarters, mirrored: mirrored)
    let width = clamp(crop.width, 1, image.width)
    let height = clamp(crop.height, 1, image.height)
    let upright = CGRect(x: clamp(crop.x, 0, image.width - width), y: clamp(crop.y, 0, image.height - height), width: width, height: height)
    let turned = self.turn(upright, in: image, times: turn.quarters)
    return (mirrored ? mirror(turned.area, in: turned.size) : turned.area, turned.size, turn)
  }
}

/// What can be selected: a shape, of any proportions unless it has a ratio.
struct CropChoice: Equatable {
  let shape: CalmLensImageCrop.Shape
  let label: String
  var ratio: CGFloat?

  static func all(_ shapes: [CalmLensImageCrop.Shape], aspectRatio: CGFloat?, _ messages: CalmLensMessages, _ image: CGSize) -> [CropChoice] {
    (shapes.isEmpty ? [.rectangle] : shapes).flatMap { shape -> [CropChoice] in
      if shape == .circle { return [CropChoice(shape: shape, label: messages["cropCircle"], ratio: 1)] }
      if let aspectRatio, aspectRatio > 0 { return [CropChoice(shape: shape, label: messages["cropRectangle"], ratio: aspectRatio)] }
      let tall = image.height > image.width
      return [
        CropChoice(shape: shape, label: messages["cropFree"]),
        CropChoice(shape: shape, label: messages["cropSquare"], ratio: 1),
      ] + [(4, 3), (16, 9)].map { (long: CGFloat, short: CGFloat) in
        CropChoice(shape: shape, label: tall ? "\(Int(short)):\(Int(long))" : "\(Int(long)):\(Int(short))", ratio: tall ? short / long : long / short)
      }
    }
  }
}

/// Everything the cropper's controls change. Areas and points are in the turned image's own pixels.
struct CropState: Equatable {
  static let maxZoom: CGFloat = 5
  static let zoomStep: CGFloat = 1.25
  /// Room around the image for the handles on its edges.
  static let padding: CGFloat = 20
  /// How far a small image is enlarged to fill the frame.
  private static let maxFit: CGFloat = 3
  /// How far a step goes, as a part of the image's longer side.
  private static let keyStep: CGFloat = 0.02

  let image: CGSize
  let choices: [CropChoice]
  private(set) var choice: CropChoice
  private(set) var turn = CropTurn()
  /// The turned image's.
  private(set) var size: CGSize
  private(set) var area: CGRect
  private(set) var zoom: CGFloat = 1
  /// The point in the middle of the frame.
  private(set) var center: CGPoint
  private(set) var frame = CGSize.zero

  init(image: CGSize, choices: [CropChoice], crop: CalmLensImageCrop? = nil) {
    self.image = image
    self.choices = choices
    choice = choices[0]
    size = image
    area = CropArea.largest(image, ratio: choices[0].ratio)
    center = CGPoint(x: image.width / 2, y: image.height / 2)
    if let crop { set(crop) }
  }

  var crop: CalmLensImageCrop { CropArea.crop(area, of: image, turn, choice.shape) }

  /// Points of the screen to one of the image's pixels.
  var scale: CGFloat {
    let width = frame.width - 2 * Self.padding
    let height = frame.height - 2 * Self.padding
    guard width > 0, height > 0 else { return zoom }
    return min(width / size.width, height / size.height, Self.maxFit) * zoom
  }

  /// Where the image's top left is in the frame.
  var origin: CGPoint { CGPoint(x: frame.width / 2 - center.x * scale, y: frame.height / 2 - center.y * scale) }

  /// The selection in the frame.
  var selection: CGRect {
    CGRect(x: origin.x + area.minX * scale, y: origin.y + area.minY * scale, width: area.width * scale, height: area.height * scale)
  }

  var isUnchanged: Bool {
    let start = CropArea.largest(image, ratio: choices[0].ratio)
    return choice == choices[0] && turn == CropTurn() && zoom == 1
      && zip([area.minX, area.minY, area.width, area.height], [start.minX, start.minY, start.width, start.height]).allSatisfy { abs($0 - $1) < 0.5 }
  }

  /// Selects a crop, or all there is without one.
  mutating func set(_ crop: CalmLensImageCrop?) {
    guard let crop else { return reset() }
    (area, size, turn) = CropArea.area(crop, of: image)
    let ratio = area.width / area.height
    let fits = { (next: CropChoice) in next.shape == crop.shape && (next.ratio.map { abs($0 / ratio - 1) < 0.01 } ?? true) }
    // The one that's chosen stays, when it can.
    if !fits(choice) { choice = choices.first(where: fits) ?? choices[0] }
    zoom = 1
    settle()
  }

  mutating func reset() {
    turn = CropTurn()
    size = image
    start(choices[0])
  }

  mutating func start(_ next: CropChoice) {
    choice = next
    area = CropArea.largest(size, ratio: next.ratio)
    zoom = 1
    settle()
  }

  mutating func rotate() {
    area = CropArea.turn(area, in: size)
    size = size.turned
    turn = turn.clockwise
    // A ratio is of what is seen, so a turned one no longer has it
    if let ratio = choice.ratio, ratio != 1 { area = CropArea.largest(size, ratio: ratio) }
    zoom = 1
    settle()
  }

  mutating func mirror() {
    area = CropArea.mirror(area, in: size)
    center.x = size.width - center.x
    turn.mirrored.toggle()
    settle()
  }

  mutating func fit(_ frame: CGSize) {
    self.frame = frame
    settle()
  }

  /// Zooms with one point of the image staying where it is in the frame.
  mutating func zoom(to next: CGFloat, about: CGPoint) {
    let before = scale
    zoom = CropArea.clamp(next, 1, Self.maxZoom)
    let ratio = before / scale
    center = CGPoint(x: about.x + (center.x - about.x) * ratio, y: about.y + (center.y - about.y) * ratio)
    settle()
  }

  /// Zooms into what is selected.
  mutating func zoom(to next: CGFloat) {
    center = CGPoint(x: area.midX, y: area.midY)
    zoom(to: next, about: center)
  }

  /// Moves the selection by steps, as the arrow keys do on the web.
  mutating func step(_ across: CGFloat, _ down: CGFloat) {
    area = CropArea.move(area, in: size, dx: across * stepSize, dy: down * stepSize)
    if zoom > 1 { center = CGPoint(x: area.midX, y: area.midY) }
    settle()
  }

  /// Makes the selection larger or smaller by steps. With a ratio, either changes both sides.
  mutating func grow(_ across: CGFloat, _ down: CGFloat) {
    let ratio = choice.ratio
    let width = area.width + (ratio == nil ? across : across != 0 ? across : down) * stepSize
    let height = ratio.map { width / $0 } ?? area.height + down * stepSize
    area = CropArea.resize(area, in: size, .se, to: CGPoint(x: area.minX + width, y: area.minY + height), ratio: ratio)
    if zoom > 1 { center = CGPoint(x: area.midX, y: area.midY) }
    settle()
  }

  private var stepSize: CGFloat { max(1, max(size.width, size.height) * Self.keyStep / zoom) }

  /// Keeps an image larger than the frame over it, and any other in its middle.
  private mutating func settle() {
    let scale = scale
    let keep = { (value: CGFloat, side: CGFloat, room: CGFloat) -> CGFloat in
      let half = (room / 2 - Self.padding) / scale
      return half * 2 >= side ? side / 2 : CropArea.clamp(value, half, side - half)
    }
    center = CGPoint(x: keep(center.x, size.width, frame.width), y: keep(center.y, size.height, frame.height))
  }

  func point(at place: CGPoint) -> CGPoint { CGPoint(x: (place.x - origin.x) / scale, y: (place.y - origin.y) / scale) }

  /// What a drag from here does, if anything.
  func drag(from place: CGPoint) -> CropDrag? {
    let selection = selection
    if let handle = CropHandle.allCases.reversed().first(where: { (choice.ratio == nil || $0.isCorner) && Self.reach($0, selection).contains(place) }) {
      return .resize(handle)
    }
    if selection.contains(place), area.width < size.width - 0.5 || area.height < size.height - 0.5 { return .move }
    return zoom > 1 ? .pan : nil
  }

  /// Where a handle is taken: mostly outside the selection, so a small one can still be moved.
  private static func reach(_ handle: CropHandle, _ area: CGRect) -> CGRect {
    let outside: CGFloat = 26
    let inside: CGFloat = 18
    let left = handle.isWest ? area.minX - outside : handle.isEast ? area.maxX - inside : area.minX
    let right = handle.isWest ? area.minX + inside : handle.isEast ? area.maxX + outside : area.maxX
    let top = handle.isNorth ? area.minY - outside : handle.isSouth ? area.maxY - inside : area.minY
    let bottom = handle.isNorth ? area.minY + inside : handle.isSouth ? area.maxY + outside : area.maxY
    return CGRect(x: left, y: top, width: right - left, height: bottom - top)
  }

  /// This, dragged by so many points of the screen.
  func dragged(_ drag: CropDrag, by distance: CGSize) -> CropState {
    var next = self
    let dx = distance.width / scale
    let dy = distance.height / scale
    switch drag {
    case .resize(let handle):
      // By how far the finger went, so a corner doesn't jump to it.
      let point = CGPoint(x: (handle.isEast ? area.maxX : area.minX) + dx, y: (handle.isSouth ? area.maxY : area.minY) + dy)
      next.area = CropArea.resize(area, in: size, handle, to: point, ratio: choice.ratio)
    case .move: next.area = CropArea.move(area, in: size, dx: dx, dy: dy)
    case .pan: next.center = CGPoint(x: center.x - dx, y: center.y - dy)
    }
    next.settle()
    return next
  }

  /// This, pinched from one place to another, which the fingers can move to together.
  func pinched(by change: CGFloat, from place: CGPoint, to moved: CGPoint) -> CropState {
    var next = self
    let about = point(at: place)
    next.zoom(to: zoom * change, about: about)
    let now = next.point(at: moved)
    next.center = CGPoint(x: next.center.x + about.x - now.x, y: next.center.y + about.y - now.y)
    next.settle()
    return next
  }
}

enum CropDrag: Equatable {
  case resize(CropHandle)
  case move
  case pan
}
#endif
