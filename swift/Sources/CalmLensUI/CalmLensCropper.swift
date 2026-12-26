#if canImport(SwiftUI)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import ImageIO
import SwiftUI
#if canImport(UIKit)
  import UIKit
#endif

/// Chooses what part of an image to keep: drag the corners and edges, pinch to zoom, and turn or
/// mirror it. It doesn't change the image. `cropTransform` makes a CDN transform of the crop:
///
/// ```swift
/// CalmLensCropper(src: url, value: crop) { crop = $0 }
/// ```
public struct CalmLensCropper: View {
  private let src: String
  private let imageSize: CGSize?
  private let value: CalmLensImageCrop?
  private let aspectRatio: CGFloat?
  private let shapes: [CalmLensImageCrop.Shape]
  private let label: String?
  private let disabled: Bool
  private let messages: CalmLensMessages
  private let onChange: ((CalmLensImageCrop) -> Void)?

  @State private var loaded: (src: String, image: Image, size: CGSize)?
  @State private var failed = false
  @State private var state: CropState?
  /// Crops the app was told of and hasn't passed back yet: it can be a few behind a drag.
  @State private var sent: Set<CalmLensImageCrop> = []
  @State private var dragging = false
  @AccessibilityFocusState private var areaFocused: Bool
  @Environment(\.calmLensStyle) private var style
  @Environment(\.calmLensIcons) private var icons
  @Environment(\.calmLensImageLoader) private var imageLoader
  @Environment(\.isEnabled) private var enabled

  /// - Parameters:
  ///   - src: the image, on the web or the device
  ///   - imageSize: the image's full size in pixels, when `src` is a smaller copy of it, so crops are
  ///     in its own pixels. Give it with an image loader of your own that signs its requests too
  ///   - value: the crop to show. Without one, it starts with as much of the image as it can keep
  ///   - aspectRatio: the only width over height to offer for a rectangle
  ///   - shapes: the shapes to offer, the first already chosen
  ///   - label: names the cropper for VoiceOver
  ///   - onChange: the crop changed, while it's dragged too
  public init(src: String, imageSize: CGSize? = nil, value: CalmLensImageCrop? = nil, aspectRatio: CGFloat? = nil,
    shapes: [CalmLensImageCrop.Shape] = [.rectangle], label: String? = nil, disabled: Bool = false, messages: CalmLensMessages = .uploader,
    onChange: ((CalmLensImageCrop) -> Void)? = nil)
  {
    self.src = src
    self.imageSize = imageSize
    self.value = value
    self.aspectRatio = aspectRatio
    self.shapes = shapes
    self.label = label
    self.disabled = disabled
    self.messages = messages
    self.onChange = onChange
  }

  private var off: Bool { disabled || !enabled }

  public var body: some View {
    Group {
      if failed || safeMediaURL(src) == nil {
        Text(messages["cropFailed"])
          .multilineTextAlignment(.center)
          .foregroundStyle(style.muted)
          .padding(.vertical, 40)
          .padding(.horizontal, 24)
          .frame(maxWidth: .infinity)
          .background(style.surface, in: RoundedRectangle(cornerRadius: style.radius))
          .overlay(RoundedRectangle(cornerRadius: style.radius).strokeBorder(style.border))
          .accessibilityIdentifier("calmlens.cropper.failed")
      } else {
        panel
      }
    }
    .task(id: src) { await load() }
    .onChange(of: value) { value in
      guard state != nil else { return }
      if value == state?.crop { sent = [] }
      else if value.map({ !sent.contains($0) }) ?? true { state?.set(value) }
    }
    .onChange(of: Setup(choices: options, size: size)) { _ in build(state?.crop) }
  }

  /// What the controls are made from.
  private struct Setup: Equatable {
    let choices: [CropChoice]
    let size: CGSize?
  }

  private var options: [CropChoice] { CropChoice.all(shapes, aspectRatio: aspectRatio, messages, size ?? CGSize(width: 1, height: 1)) }
  private var size: CGSize? { imageSize ?? loaded?.size }

  private func load() async {
    failed = false
    if loaded?.src != src {
      loaded = nil
      state = nil
    }
    guard let url = safeMediaURL(src) else { return }
    let image = await CropImage.load(url, imageLoader, size: imageSize)
    if Task.isCancelled { return }
    guard let image else {
      failed = true
      return
    }
    // Shown again, such as on returning to a tab: what was chosen stays.
    let crop = state?.crop ?? value
    loaded = (src, image.image, image.size)
    build(crop)
  }

  private func build(_ crop: CalmLensImageCrop?) {
    guard loaded != nil, let size, size.width > 0, size.height > 0 else { return }
    let frame = state?.frame ?? .zero
    var next = CropState(image: size, choices: options, crop: crop)
    next.fit(frame)
    state = next
  }

  private func change(_ change: (inout CropState) -> Void) {
    guard !off, var next = state else { return }
    let before = next.crop
    change(&next)
    state = next
    let crop = next.crop
    guard crop != before else { return }
    sent.insert(crop)
    onChange?(crop)
  }

  private var panel: some View {
    VStack(alignment: .leading, spacing: 12) {
      frame
      tools.disabled(off || state == nil)
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(label ?? messages["cropTitle"])
    .accessibilityIdentifier("calmlens.cropper")
  }

  private var frame: some View {
    GeometryReader { proxy in
      ZStack(alignment: .topLeading) {
        // Dark in every theme, as photos are judged against it.
        Color(red: 24 / 255, green: 24 / 255, blue: 27 / 255)
        if let shown = state.map({ fitted($0, proxy.size) }), let loaded {
          Checkerboard(area: CGRect(x: shown.origin.x, y: shown.origin.y, width: shown.size.width * shown.scale, height: shown.size.height * shown.scale))
            .allowsHitTesting(false)
            .accessibilityHidden(true)
          picture(loaded.image, shown)
          CropOverlay(state: shown, handles: !off, grid: dragging || areaFocused).allowsHitTesting(false).accessibilityHidden(true)
          Text(verbatim: "\(Int(shown.area.width.rounded())) × \(Int(shown.area.height.rounded()))")
            .font(.footnote.monospacedDigit())
            .foregroundStyle(.white)
            .padding(.vertical, 3)
            .padding(.horizontal, 8)
            .background(.black.opacity(0.75), in: RoundedRectangle(cornerRadius: 6))
            .padding(.bottom, 8)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottom)
            .opacity(dragging ? 1 : 0)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
          touches(proxy.size)
          area(shown)
        }
      }
      .onAppear { state?.fit(proxy.size) }
      .onChange(of: proxy.size) { state?.fit($0) }
    }
    .frame(minHeight: 240, idealHeight: 360, maxHeight: .infinity)
    .clipShape(RoundedRectangle(cornerRadius: style.radius))
    // The image isn't the other way round in a language that is.
    .environment(\.layoutDirection, .leftToRight)
  }

  private func fitted(_ state: CropState, _ frame: CGSize) -> CropState {
    guard state.frame != frame else { return state }
    var state = state
    state.fit(frame)
    return state
  }

  private func picture(_ image: Image, _ state: CropState) -> some View {
    let width = state.size.width * state.scale
    let height = state.size.height * state.scale
    let sideways = state.turn.quarters % 2 == 1
    return image.resizable()
      .frame(width: sideways ? height : width, height: sideways ? width : height)
      .rotationEffect(.degrees(Double(state.turn.quarters) * 90))
      .scaleEffect(x: state.turn.mirrored ? -1 : 1)
      .frame(width: width, height: height)
      .offset(x: state.origin.x, y: state.origin.y)
      .allowsHitTesting(false)
      .accessibilityHidden(true)
  }

  /// What assistive technology moves and resizes: a finger's touches go to the frame.
  private func area(_ state: CropState) -> some View {
    let selection = state.selection.intersection(CGRect(origin: .zero, size: state.frame))
    let place = ["width": state.area.width, "height": state.area.height, "x": state.area.minX, "y": state.area.minY]
    return Color.clear
      .allowsHitTesting(false)
      .frame(width: max(0, selection.width), height: max(0, selection.height))
      .accessibilityElement()
      .accessibilityLabel(messages["cropArea"])
      .accessibilityValue(messages.format("cropPosition", place.mapValues { Int($0.rounded()) }))
      .accessibilityActions {
        if !off {
          ForEach(CropStep.all(ratio: state.choice.ratio != nil), id: \.message) { step in
            Button(messages[step.message]) { change(step.apply) }
          }
        }
      }
      .accessibilityFocused($areaFocused)
      .accessibilityIdentifier("calmlens.cropper.area")
      .cropKeys(disabled: off) { across, down, resizes in
        change { if resizes { $0.grow(across, down) } else { $0.step(across, down) } }
      }
      .offset(x: selection.minX, y: selection.minY)
  }

  @ViewBuilder private func touches(_ frame: CGSize) -> some View {
    #if os(iOS) || os(visionOS)
      CropTouches(enabled: !off, state: { state.map { fitted($0, frame) } }, moved: { next in change { $0 = next } }, dragging: $dragging)
        .accessibilityHidden(true)
    #else
      CropPointer(state: { state.map { fitted($0, frame) } }, moved: { next in change { $0 = next } }, dragging: $dragging)
        .allowsHitTesting(!off)
        .accessibilityHidden(true)
    #endif
  }

  private var tools: some View {
    ViewThatFits(in: .horizontal) {
      HStack(spacing: 16) {
        shapeChoices(HStack(spacing: 4) { choices }).fixedSize()
        Spacer(minLength: 0)
        adjust.fixedSize()
        reset.fixedSize()
      }
      VStack(alignment: .leading, spacing: 8) {
        shapeChoices(FlowLayout { choices })
        HStack(spacing: 4) {
          adjust
          Spacer(minLength: 0)
          reset
        }
      }
    }
  }

  private func shapeChoices(_ row: some View) -> some View {
    row.accessibilityElement(children: .contain).accessibilityLabel(messages["cropShape"])
  }

  @ViewBuilder private var choices: some View {
    let choices = state?.choices ?? options
    if choices.count > 1 {
      ForEach(Array(choices.enumerated()), id: \.offset) { index, choice in
        let chosen = choice == state?.choice ?? choices[0]
        Button { if !chosen { change { $0.start(choice) } } } label: {
          Text(choice.label)
            .padding(.horizontal, 10)
            .frame(minWidth: Self.target, minHeight: Self.target)
            .background(chosen ? style.accent.opacity(0.1) : .clear, in: RoundedRectangle(cornerRadius: corner))
            .overlay(RoundedRectangle(cornerRadius: corner).strokeBorder(chosen ? style.accent : .clear))
            .contentShape(Rectangle())
        }
        .buttonStyle(CropButtonStyle())
        .accessibilityAddTraits(chosen ? .isSelected : [])
        .accessibilityIdentifier("calmlens.cropper.shape.\(index)")
      }
    }
  }

  private var adjust: some View {
    let zoom = state?.zoom ?? 1
    return HStack(spacing: 4) {
      tool(icons.rotate, "cropRotate", "rotate") { $0.rotate() }
      tool(icons.mirror, "cropFlip", "mirror") { $0.mirror() }
      tool(icons.zoomOut, "zoomOut", "zoomOut") { $0.zoom(to: $0.zoom / CropState.zoomStep) }.disabled(zoom <= 1)
      Slider(value: Binding(get: { zoom }, set: { next in change { $0.zoom(to: next) } }), in: 1...CropState.maxZoom)
        .tint(style.accent)
        .frame(minWidth: 60, idealWidth: 120, maxWidth: 120)
        .accessibilityLabel(messages["cropZoom"])
        .accessibilityValue("\(Int((zoom * 100).rounded()))%")
        .accessibilityIdentifier("calmlens.cropper.zoom")
      tool(icons.zoomIn, "zoomIn", "zoomIn") { $0.zoom(to: $0.zoom * CropState.zoomStep) }.disabled(zoom >= CropState.maxZoom)
    }
  }

  private func tool(_ icon: Image, _ message: String, _ id: String, _ action: @escaping (inout CropState) -> Void) -> some View {
    Button { change(action) } label: {
      IconView(icon, size: 18).frame(width: Self.target, height: Self.target).contentShape(Rectangle())
    }
    .buttonStyle(CropButtonStyle())
    .accessibilityLabel(messages[message])
    .accessibilityIdentifier("calmlens.cropper.\(id)")
  }

  /// Kept in its place while there's nothing to reset, so nothing around it moves.
  private var reset: some View {
    let hidden = state?.isUnchanged ?? true
    return Button {
      change { $0.reset() }
      areaFocused = true
    } label: {
      Text(messages["cropReset"]).lineLimit(1).padding(.horizontal, 8).frame(minHeight: Self.target).contentShape(Rectangle())
    }
    .buttonStyle(CropButtonStyle())
    .opacity(hidden ? 0 : 1)
    .disabled(hidden)
    .accessibilityHidden(hidden)
    .accessibilityIdentifier("calmlens.cropper.reset")
  }

  private var corner: CGFloat { style.radius * 2 / 3 }
  #if os(macOS)
    private static let target: CGFloat = 32
  #else
    private static let target: CGFloat = 44
  #endif
}

private struct CropButtonStyle: ButtonStyle {
  @Environment(\.calmLensStyle) private var style
  @Environment(\.isEnabled) private var enabled

  func makeBody(configuration: Configuration) -> some View {
    configuration.label.foregroundStyle(style.text).opacity(!enabled ? 0.35 : configuration.isPressed ? 0.6 : 1)
  }
}

/// A way to change the selection without dragging.
struct CropStep {
  let message: String
  let apply: (inout CropState) -> Void

  static func all(ratio: Bool) -> [CropStep] {
    [
      CropStep(message: "cropMoveLeft") { $0.step(-1, 0) },
      CropStep(message: "cropMoveRight") { $0.step(1, 0) },
      CropStep(message: "cropMoveUp") { $0.step(0, -1) },
      CropStep(message: "cropMoveDown") { $0.step(0, 1) },
    ] + (ratio
      ? [CropStep(message: "cropLarger") { $0.grow(1, 0) }, CropStep(message: "cropSmaller") { $0.grow(-1, 0) }]
      : [
        CropStep(message: "cropWider") { $0.grow(1, 0) }, CropStep(message: "cropNarrower") { $0.grow(-1, 0) },
        CropStep(message: "cropTaller") { $0.grow(0, 1) }, CropStep(message: "cropShorter") { $0.grow(0, -1) },
      ])
  }
}

/// What shows through a transparent image.
private struct Checkerboard: View {
  /// Where the image is, which can be larger than the frame.
  let area: CGRect

  var body: some View {
    Canvas { context, size in
      let seen = area.intersection(CGRect(origin: .zero, size: size))
      guard !seen.isEmpty else { return }
      context.clip(to: Path(seen))
      context.fill(Path(seen), with: .color(.white))
      var squares = Path()
      let side: CGFloat = 8
      let steps = { (from: CGFloat, to: CGFloat) in Int((from / side).rounded(.down))..<Int((to / side).rounded(.up)) }
      for row in steps(seen.minY - area.minY, seen.maxY - area.minY) {
        for column in steps(seen.minX - area.minX, seen.maxX - area.minX) where (row + column) % 2 == 0 {
          squares.addRect(CGRect(x: area.minX + CGFloat(column) * side, y: area.minY + CGFloat(row) * side, width: side, height: side))
        }
      }
      context.fill(squares, with: .color(Color(white: 212 / 255)))
    }
  }
}

/// The selection's outline, handles and thirds, with what's left out dimmed.
private struct CropOverlay: View {
  let state: CropState
  let handles: Bool
  let grid: Bool

  var body: some View {
    Canvas { context, size in
      let area = state.selection
      let round = state.choice.shape == .circle
      let outline = round ? Path(ellipseIn: area) : Path(area)
      var outside = Path(CGRect(origin: .zero, size: size))
      outside.addPath(outline)
      context.fill(outside, with: .color(.black.opacity(0.6)), style: FillStyle(eoFill: true))
      if grid {
        var thirds = Path()
        for part in [area.width / 3, area.width * 2 / 3] {
          thirds.addRect(CGRect(x: area.minX + part, y: area.minY, width: 1, height: area.height))
        }
        for part in [area.height / 3, area.height * 2 / 3] {
          thirds.addRect(CGRect(x: area.minX, y: area.minY + part, width: area.width, height: 1))
        }
        var clipped = context
        clipped.clip(to: outline)
        clipped.fill(thirds, with: .color(.white.opacity(0.6)))
      }
      context.stroke(round ? Path(ellipseIn: area.insetBy(dx: 0.5, dy: 0.5)) : Path(area.insetBy(dx: 0.5, dy: 0.5)), with: .color(.white))
      guard handles else { return }
      context.addFilter(.shadow(color: .black.opacity(0.6), radius: 1))
      context.fill(marks(area.insetBy(dx: -3, dy: -3)), with: .color(.white))
    }
  }

  /// A corner is an L and an edge is a bar.
  private func marks(_ box: CGRect) -> Path {
    let thick: CGFloat = 4
    let long: CGFloat = 20
    let bar: CGFloat = 24
    var path = Path()
    for x in [box.minX, box.maxX - long] {
      for y in [box.minY, box.maxY - thick] { path.addRect(CGRect(x: x, y: y, width: long, height: thick)) }
    }
    for x in [box.minX, box.maxX - thick] {
      for y in [box.minY, box.maxY - long] { path.addRect(CGRect(x: x, y: y, width: thick, height: long)) }
    }
    guard state.choice.ratio == nil else { return path }
    for y in [box.minY, box.maxY - thick] { path.addRect(CGRect(x: box.midX - bar / 2, y: y, width: bar, height: thick)) }
    for x in [box.minX, box.maxX - thick] { path.addRect(CGRect(x: x, y: box.midY - bar / 2, width: thick, height: bar)) }
    return path
  }
}

extension View {
  /// A Mac's arrow keys move the selection, and with Shift resize it.
  @ViewBuilder fileprivate func cropKeys(disabled: Bool, _ step: @escaping (CGFloat, CGFloat, Bool) -> Void) -> some View {
    #if os(macOS)
      focusable(!disabled).onMoveCommand { direction in
        let resizes = NSEvent.modifierFlags.contains(.shift)
        switch direction {
        case .left: step(-1, 0, resizes)
        case .right: step(1, 0, resizes)
        case .up: step(0, -1, resizes)
        case .down: step(0, 1, resizes)
        @unknown default: break
        }
      }
    #else
      self
    #endif
  }
}

#if os(iOS) || os(visionOS)
  /// One finger drags and two zoom. A finger with nothing to drag scrolls what the cropper is in.
  private struct CropTouches: UIViewRepresentable {
    let enabled: Bool
    let state: () -> CropState?
    let moved: (CropState) -> Void
    @Binding var dragging: Bool

    func makeUIView(context: Context) -> UIView {
      let view = UIView()
      view.isMultipleTouchEnabled = true
      view.addGestureRecognizer(context.coordinator.recognizer)
      return view
    }

    func updateUIView(_ view: UIView, context: Context) {
      context.coordinator.recognizer.touches = self
      view.isUserInteractionEnabled = enabled
    }

    func makeCoordinator() -> Coordinator { Coordinator(self) }

    @MainActor final class Coordinator {
      let recognizer: Recognizer
      init(_ touches: CropTouches) { recognizer = Recognizer(touches) }
    }

    /// It begins as soon as a finger is on something to drag, before a scroll view can.
    final class Recognizer: UIGestureRecognizer {
      var touches: CropTouches
      private var fingers: [UITouch] = []
      private var began: (state: CropState, places: [CGPoint], drag: CropDrag?)?

      init(_ touches: CropTouches) {
        self.touches = touches
        super.init(target: nil, action: nil)
      }

      override func touchesBegan(_ new: Set<UITouch>, with event: UIEvent) {
        for touch in new {
          if fingers.count < 2 { fingers.append(touch) } else { ignore(touch, for: event) }
        }
        guard let state = touches.state() else { return }
        let places = fingers.map { $0.location(in: view) }
        let drag = places.count == 1 ? state.drag(from: places[0]) : nil
        began = (state, places, drag)
        guard drag != nil || places.count == 2 else { return }
        if self.state == .possible { self.state = .began }
        touches.dragging = drag != nil
      }

      override func touchesMoved(_ changed: Set<UITouch>, with event: UIEvent) {
        guard state == .began || state == .changed, let began, began.places.count == fingers.count else { return }
        state = .changed
        let places = fingers.map { $0.location(in: view) }
        if places.count == 2 {
          let change = Self.distance(places) / Self.distance(began.places)
          touches.moved(began.state.pinched(by: change, from: Self.middle(began.places), to: Self.middle(places)))
        } else if let drag = began.drag {
          touches.moved(began.state.dragged(drag, by: CGSize(width: places[0].x - began.places[0].x, height: places[0].y - began.places[0].y)))
        }
      }

      override func touchesEnded(_ ended: Set<UITouch>, with event: UIEvent) { lift(ended, .ended) }
      override func touchesCancelled(_ cancelled: Set<UITouch>, with event: UIEvent) { lift(cancelled, .cancelled) }

      private func lift(_ lifted: Set<UITouch>, _ end: UIGestureRecognizer.State) {
        fingers.removeAll(where: lifted.contains)
        began = nil
        touches.dragging = false
        guard fingers.isEmpty else { return }
        state = state == .possible ? .failed : end
      }

      override func reset() {
        super.reset()
        fingers = []
        began = nil
        if touches.dragging { touches.dragging = false }
      }

      private static func distance(_ places: [CGPoint]) -> CGFloat { max(1, hypot(places[1].x - places[0].x, places[1].y - places[0].y)) }
      private static func middle(_ places: [CGPoint]) -> CGPoint {
        CGPoint(x: (places[0].x + places[1].x) / 2, y: (places[0].y + places[1].y) / 2)
      }
    }
  }
#else
  private struct CropPointer: View {
    let state: () -> CropState?
    let moved: (CropState) -> Void
    @Binding var dragging: Bool
    @State private var began: (state: CropState, drag: CropDrag?)?
    @State private var pinched: CropState?

    var body: some View {
      Color.clear.contentShape(Rectangle())
        .gesture(
          DragGesture(minimumDistance: 0)
            .onChanged { value in
              if began == nil, let state = state() {
                began = (state, state.drag(from: value.startLocation))
                dragging = began?.drag != nil
              }
              if pinched == nil, let began, let drag = began.drag { moved(began.state.dragged(drag, by: value.translation)) }
            }
            .onEnded { _ in
              began = nil
              dragging = false
            })
        .simultaneousGesture(
          MagnificationGesture()
            .onChanged { change in
              if pinched == nil { pinched = state() }
              guard let pinched else { return }
              let middle = CGPoint(x: pinched.frame.width / 2, y: pinched.frame.height / 2)
              moved(pinched.pinched(by: change, from: middle, to: middle))
            }
            .onEnded { _ in pinched = nil })
    }
  }
#endif

/// An image to crop, and its full size, which the copy that's shown may not have.
enum CropImage {
  static func load(_ url: URL, _ loader: any CalmLensImageLoader, size: CGSize?) async -> (image: Image, size: CGSize)? {
    if let size { return await loader.load(url).map { ($0, size) } }
    guard let (data, response) = try? await URLSession.shared.data(from: url), (response as? HTTPURLResponse)?.statusCode ?? 0 < 300,
      let size = pixelSize(data)
    else { return nil }
    guard loader is URLSessionImageLoader else { return await loader.load(url).map { ($0, size) } }
    guard let image = URLSessionImageLoader.decodeImage(from: data, maxPixelSize: 2048) else { return nil }
    #if os(macOS)
      return (Image(nsImage: image), size)
    #else
      return (Image(uiImage: image), size)
    #endif
  }

  /// The size it's seen at, which a camera's photo is turned to.
  static func pixelSize(_ data: Data) -> CGSize? {
    guard let source = CGImageSourceCreateWithData(data as CFData, nil),
      let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
      let width = properties[kCGImagePropertyPixelWidth] as? Double, let height = properties[kCGImagePropertyPixelHeight] as? Double,
      width > 0, height > 0
    else { return nil }
    let orientation = properties[kCGImagePropertyOrientation] as? Int ?? 1
    return orientation > 4 ? CGSize(width: height, height: width) : CGSize(width: width, height: height)
  }
}
#endif
