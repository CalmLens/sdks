#if canImport(SwiftUI) && canImport(PDFKit)
// SwiftUI views, for Apple platforms only: the package builds on Linux for its server products.
#if canImport(CalmLens)
  import CalmLens
#endif
import PDFKit
import SwiftUI

/// A PDF's pages in a row: pick one, put them in order and leave some out. It doesn't change the
/// PDF. Without `onPagesChange`, pages can only be picked:
///
/// ```swift
/// CalmLensPageStrip(src: url, pages: pages, onPagesChange: { pages = $0 }, onSelect: { page = $0 })
/// ```
public struct CalmLensPageStrip: View {
  private let src: String?
  private let document: PDFDocument?
  private let pages: [Int]?
  private let selected: Int?
  private let rotate: Int
  private let label: String?
  private let disabled: Bool
  private let messages: CalmLensMessages
  private let onPagesChange: (([Int]) -> Void)?
  private let onSelect: ((Int) -> Void)?

  @State private var opened: PDFDocument?
  @State private var failed = false
  /// What the reader has chosen, until the app passes something else.
  @State private var ownPages: [Int]?
  @State private var ownSelected: Int?
  @State private var drag: PageDrag?
  @State private var thumbnails = PageThumbnails()
  @AccessibilityFocusState private var focused: String?
  @Environment(\.calmLensStyle) private var style
  @Environment(\.calmLensIcons) private var icons
  @Environment(\.isEnabled) private var enabled
  @Environment(\.layoutDirection) private var direction
  @Environment(\.accessibilityReduceMotion) private var reduceMotion

  /// - Parameters:
  ///   - src: the PDF, on the web or the device
  ///   - pages: the pages to keep, in order, from 1; all of them by default
  ///   - selected: the page that is shown elsewhere, such as in a preview
  ///   - rotate: turns the pages it keeps clockwise: 0, 90, 180 or 270
  ///   - label: names the pages for VoiceOver
  ///   - onPagesChange: pages were moved, left out or added back
  ///   - onSelect: the reader picked a page
  public init(src: String, pages: [Int]? = nil, selected: Int? = nil, rotate: Int = 0, label: String? = nil, disabled: Bool = false,
    messages: CalmLensMessages = .pages, onPagesChange: (([Int]) -> Void)? = nil, onSelect: ((Int) -> Void)? = nil)
  {
    self.init(src, nil, pages, selected, rotate, label, disabled, messages, onPagesChange, onSelect)
  }

  /// The pages of a PDF your app has open already.
  public init(document: PDFDocument, pages: [Int]? = nil, selected: Int? = nil, rotate: Int = 0, label: String? = nil,
    disabled: Bool = false, messages: CalmLensMessages = .pages, onPagesChange: (([Int]) -> Void)? = nil,
    onSelect: ((Int) -> Void)? = nil)
  {
    self.init(nil, document, pages, selected, rotate, label, disabled, messages, onPagesChange, onSelect)
  }

  private init(_ src: String?, _ document: PDFDocument?, _ pages: [Int]?, _ selected: Int?, _ rotate: Int, _ label: String?,
    _ disabled: Bool, _ messages: CalmLensMessages, _ onPagesChange: (([Int]) -> Void)?, _ onSelect: ((Int) -> Void)?)
  {
    self.src = src
    self.document = document
    self.pages = pages
    self.selected = selected
    self.rotate = ((rotate / 90) % 4 + 4) % 4 * 90
    self.label = label
    self.disabled = disabled
    self.messages = messages
    self.onPagesChange = onPagesChange
    self.onSelect = onSelect
  }

  private struct Source: Hashable {
    let src: String?
    let document: ObjectIdentifier?
  }

  private var source: Source { Source(src: src, document: document.map(ObjectIdentifier.init)) }
  private var shown: PDFDocument? { document ?? opened }
  private var off: Bool { disabled || !enabled }
  private var kept: [PagePlace] { PagePlace.kept(ownPages ?? pages, count: shown?.pageCount) }

  public var body: some View {
    Group {
      if failed || shown == nil && safeMediaURL(src) == nil {
        notice("failed")
      } else if shown == nil, pages?.isEmpty ?? true {
        notice("loading")
      } else {
        strip
      }
    }
    .onChange(of: pages) { _ in ownPages = nil }
    .onChange(of: selected) { _ in ownSelected = nil }
    .onChange(of: source) { _ in
      ownPages = nil
      ownSelected = nil
      opened = nil
      thumbnails = PageThumbnails()
    }
    .task(id: source) {
      failed = false
      guard document == nil, opened == nil, let url = safeMediaURL(src) else { return }
      do {
        let pdf = try await openPDF(url)
        failed = pdf == nil
        opened = pdf
      } catch { if !Task.isCancelled { failed = true } }
    }
  }

  private func notice(_ message: String) -> some View {
    Text(messages[message])
      .foregroundStyle(style.muted)
      .frame(maxWidth: .infinity, minHeight: 200)
      .accessibilityIdentifier("calmlens.pages.\(message)")
  }

  private var strip: some View {
    let kept = kept
    let left = onPagesChange == nil ? [] : PagePlace.left(kept, count: shown?.pageCount)
    return ScrollViewReader { scroller in
      ScrollView(.horizontal) {
        LazyHStack(alignment: .top, spacing: PageRow.gap) {
          ForEach(Array(kept.enumerated()), id: \.element.id) { index, place in
            keptItem(place, index, kept.count, scroller).opacity(drag?.from == index ? 0 : 1)
          }
          if !left.isEmpty {
            style.border.frame(width: 1).padding(.horizontal, 12).padding(.vertical, PageRow.padding)
              .accessibilityElement()
              .accessibilityLabel(messages["leftOut"])
              .accessibilityAddTraits(.isHeader)
              .accessibilityIdentifier("calmlens.pages.leftOut")
            ForEach(left, id: \.leftID) { leftItem($0, scroller) }
          }
        }
        .fixedSize(horizontal: false, vertical: true)
        // A row that is let go of shows where the page will go, and changes once.
        .overlay(alignment: .topLeading) {
          if let drag, kept.indices.contains(drag.from) { ZStack(alignment: .topLeading) { dragged(drag, kept) }.padding(.vertical, PageRow.padding) }
        }
        .padding(.horizontal, PageRow.padding)
        .background {
          PageDragHandles(count: canMove(kept) ? kept.count : 0, rightToLeft: direction == .rightToLeft, drag: $drag) { from, to in
            move(from, to, nil, animated: false)
          }
          .accessibilityHidden(true)
        }
      }
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel(label ?? messages["label"])
    .accessibilityIdentifier("calmlens.pages")
  }

  private func canMove(_ kept: [PagePlace]) -> Bool { onPagesChange != nil && !off && kept.count > 1 }

  @ViewBuilder private func dragged(_ drag: PageDrag, _ kept: [PagePlace]) -> some View {
    let sign: CGFloat = direction == .rightToLeft ? -1 : 1
    item(kept[drag.from], rotate: rotate) { bar(kept[drag.from], drag.from, kept.count, nil) }
      .background(style.surface, in: RoundedRectangle(cornerRadius: corner))
      .background(.background, in: RoundedRectangle(cornerRadius: corner))
      .compositingGroup()
      .shadow(color: .black.opacity(0.25), radius: 12, y: 8)
      .scaleEffect(1.03)
      .offset(x: sign * (PageRow.start(drag.from) + drag.distance))
      .allowsHitTesting(false)
      .accessibilityHidden(true)
    if let marker = drag.marker(count: kept.count) {
      Capsule().fill(style.accent).frame(width: 3, height: PageRow.sheetHeight).offset(x: sign * marker)
    }
  }

  private func keptItem(_ place: PagePlace, _ index: Int, _ total: Int, _ scroller: ScrollViewProxy) -> some View {
    item(place, rotate: rotate) {
      if onPagesChange == nil { number(place) } else { bar(place, index, total, scroller) }
    }
    .overlay(alignment: .topTrailing) {
      if onPagesChange != nil, total > 1 { corner("remove", icons.remove, place) { remove(index) } }
    }
    // Its whole height, so scrolling to it doesn't move the row up.
    .padding(.vertical, PageRow.padding)
    .id(place.id)
  }

  private func leftItem(_ place: PagePlace, _ scroller: ScrollViewProxy) -> some View {
    item(place, rotate: 0, left: true) { number(place) }
      .overlay(alignment: .topTrailing) { corner("add", icons.add, place) { add(place.page, scroller) } }
      .padding(.vertical, PageRow.padding)
  }

  private func item(_ place: PagePlace, rotate: Int, left: Bool = false, @ViewBuilder bar: () -> some View) -> some View {
    let chosen = place.page == ownSelected ?? selected
    return VStack(spacing: 0) {
      Button { select(place.page) } label: {
        PageSheet(document: shown, page: place.page, rotate: rotate, thumbnails: thumbnails)
          .opacity(left ? 0.55 : 1)
          .frame(width: PageRow.width, height: PageRow.sheetHeight)
          .background(style.text.opacity(0.07), in: RoundedRectangle(cornerRadius: corner))
          .overlay(RoundedRectangle(cornerRadius: corner).strokeBorder(chosen ? style.accent : .clear, lineWidth: 2))
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .disabled(off)
      .accessibilityLabel(messages.format("show", ["page": place.page]))
      .accessibilityAddTraits(chosen ? .isSelected : [])
      .accessibilityFocused($focused, equals: left ? nil : place.id)
      .accessibilityIdentifier("calmlens.pages.show.\(place.page)")
      bar().frame(height: PageRow.barHeight)
    }
    .frame(width: PageRow.width)
  }

  private func number(_ place: PagePlace) -> some View {
    Text(verbatim: "\(place.page)").font(.subheadline.monospacedDigit()).foregroundStyle(style.text).accessibilityHidden(true)
  }

  private func bar(_ place: PagePlace, _ index: Int, _ total: Int, _ scroller: ScrollViewProxy?) -> some View {
    HStack(spacing: 0) {
      step("earlier", icons.previousPage, place, disabled: index == 0) { move(index, index - 1, scroller) }
      HStack(spacing: 4) {
        if total > 1, !off { IconView(icons.grip, size: 14).foregroundStyle(style.muted) }
        number(place)
      }
      .lineLimit(1)
      .minimumScaleFactor(0.5)
      .frame(maxWidth: .infinity, maxHeight: .infinity)
      .help(total > 1 && !off ? messages.format("move", ["page": place.page]) : "")
      step("later", icons.nextPage, place, disabled: index == total - 1) { move(index, index + 1, scroller) }
    }
  }

  private func step(_ message: String, _ icon: Image, _ place: PagePlace, disabled: Bool, _ action: @escaping () -> Void) -> some View {
    Button(action: action) {
      IconView(icon, size: 16).frame(width: PageRow.stepWidth, height: PageRow.barHeight).contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .foregroundStyle(style.text)
    .disabled(disabled || off)
    .opacity(disabled || off ? 0.35 : 1)
    .accessibilityLabel(messages.format(message, ["page": place.page]))
    .accessibilityIdentifier("calmlens.pages.\(message).\(place.page)")
  }

  /// A round button on the page's corner. What takes a finger is larger than what is seen.
  private func corner(_ message: String, _ icon: Image, _ place: PagePlace, _ action: @escaping () -> Void) -> some View {
    Button(action: action) {
      IconView(icon, size: 14)
        .frame(width: 30, height: 30)
        .background(style.surface, in: Circle())
        .background(.background, in: Circle())
        .overlay(Circle().strokeBorder(style.border))
        .shadow(color: .black.opacity(0.16), radius: 1.5, y: 1)
        .padding(7)
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .foregroundStyle(style.text)
    .disabled(off)
    .opacity(off ? 0.35 : 1)
    .accessibilityLabel(messages.format(message, ["page": place.page]))
    .accessibilityIdentifier("calmlens.pages.\(message).\(place.page)")
  }

  private func select(_ page: Int) {
    ownSelected = page
    onSelect?(page)
  }

  /// Shows the pages as they are now, says what changed and tells the app.
  private func change(_ next: [Int], _ message: String, _ values: [String: CustomStringConvertible], animated: Bool = true) {
    guard let onPagesChange, !off else { return }
    withAnimation(animated && !reduceMotion ? .easeOut(duration: 0.2) : nil) { ownPages = next }
    announce(messages.format(message, values))
    onPagesChange(next)
  }

  private func move(_ from: Int, _ to: Int, _ scroller: ScrollViewProxy?, animated: Bool = true) {
    let kept = kept
    guard kept.indices.contains(from), kept.indices.contains(to), from != to else { return }
    let next = PagePlace.moved(kept.map(\.page), from, to)
    change(next, "moved", ["page": kept[from].page, "number": to + 1, "total": kept.count], animated: animated)
    // One that was dragged is where it was let go.
    if let scroller { show(to, next, scroller) }
  }

  private func remove(_ index: Int) {
    var next = kept.map(\.page)
    guard next.count > 1, next.indices.contains(index) else { return }
    let page = next.remove(at: index)
    change(next, "removed", ["page": page])
    let id = PagePlace.kept(next, count: nil)[min(index, next.count - 1)].id
    DispatchQueue.main.async { focused = id }
  }

  private func add(_ page: Int, _ scroller: ScrollViewProxy) {
    let (next, at) = PagePlace.added(kept.map(\.page), page)
    change(next, "added", ["page": page])
    show(at, next, scroller, focus: true)
  }

  /// Scrolls a page that has just moved into view, once it's in its place.
  private func show(_ index: Int, _ pages: [Int], _ scroller: ScrollViewProxy?, focus: Bool = false) {
    let id = PagePlace.kept(pages, count: nil)[index].id
    DispatchQueue.main.async {
      withAnimation(reduceMotion ? nil : .easeOut(duration: 0.2)) { scroller?.scrollTo(id) }
      if focus { focused = id }
    }
  }

  private var corner: CGFloat { style.radius * 2 / 3 }
}

/// A page's place in the strip. One can be kept twice.
struct PagePlace: Equatable {
  let page: Int
  var times = 0

  var id: String { "\(page):\(times)" }
  var leftID: String { "left:\(page)" }

  /// The pages kept, each with an ID of its own: all there are, unless the app chose.
  static func kept(_ pages: [Int]?, count: Int?) -> [PagePlace] {
    var seen: [Int: Int] = [:]
    return (pages ?? Array(0..<(count ?? 0)).map { $0 + 1 }).filter { $0 >= 1 && $0 <= count ?? .max }.map { page in
      defer { seen[page, default: 0] += 1 }
      return PagePlace(page: page, times: seen[page] ?? 0)
    }
  }

  static func left(_ kept: [PagePlace], count: Int?) -> [PagePlace] {
    let used = Set(kept.map(\.page))
    return (0..<(count ?? 0)).map { $0 + 1 }.filter { !used.contains($0) }.map { PagePlace(page: $0) }
  }

  static func moved(_ pages: [Int], _ from: Int, _ to: Int) -> [Int] {
    var next = pages
    next.insert(next.remove(at: from), at: to)
    return next
  }

  /// Back where it was, before the next page that is kept.
  static func added(_ pages: [Int], _ page: Int) -> (pages: [Int], at: Int) {
    let at = pages.firstIndex { $0 > page } ?? pages.count
    var next = pages
    next.insert(page, at: at)
    return (next, at)
  }
}

/// Where the row's pages are, from its leading end.
enum PageRow {
  static let width: CGFloat = 128
  static let gap: CGFloat = 12
  static let padding: CGFloat = 8
  static let sheetHeight: CGFloat = 160
  #if os(macOS)
    static let barHeight: CGFloat = 36
    static let stepWidth: CGFloat = 32
  #else
    static let barHeight: CGFloat = 44
    static let stepWidth: CGFloat = 40
  #endif

  static func start(_ index: Int) -> CGFloat { CGFloat(index) * (width + gap) }

  /// The page whose handle is at a point of the row, with its padding.
  static func handle(at point: CGPoint, count: Int) -> Int? {
    let x = point.x - padding
    let y = point.y - padding - sheetHeight
    guard x >= 0, y >= 0, y <= barHeight else { return nil }
    let index = Int(x / (width + gap))
    let inside = x - start(index)
    return index < count && inside >= stepWidth && inside <= width - stepWidth ? index : nil
  }
}

/// A page that is being dragged. The order changes once, when it's let go.
struct PageDrag: Equatable {
  let from: Int
  /// Where it will go.
  var to: Int
  /// How far it has gone from its place.
  var distance: CGFloat = 0

  init(from: Int) {
    self.from = from
    to = from
  }

  /// Follows a pointer at `x`, from the row's leading end with its padding.
  mutating func move(to x: CGFloat, began: CGFloat, count: Int) {
    distance = x - began
    to = (0..<count).filter { $0 != from && x - PageRow.padding > PageRow.start($0) + PageRow.width / 2 }.count
  }

  /// The line beside the page it will go next to.
  func marker(count: Int) -> CGFloat? {
    guard to != from else { return nil }
    let next = to < from ? to : to + 1
    return (next < count ? PageRow.start(next) - 6 : PageRow.start(count - 1) + PageRow.width + 6) - 1.5
  }

  /// How fast the row scrolls with the pointer near an edge of what is seen, in points a second.
  static func speed(at x: CGFloat, width: CGFloat) -> CGFloat {
    let edge = min(56, width / 3)
    guard edge > 0 else { return 0 }
    let past = x < edge ? x - edge : x > width - edge ? x - width + edge : 0
    return min(1, max(-1, past / edge)) * 900
  }
}

/// Drawn pages, which stay drawn while the row changes.
@MainActor final class PageThumbnails {
  private final class Document: @unchecked Sendable {
    let pdf: PDFDocument
    init(_ pdf: PDFDocument) { self.pdf = pdf }
  }

  private final class Drawn: @unchecked Sendable {
    let image: PlatformImage
    init(_ image: PlatformImage) { self.image = image }
  }

  /// One page at a time, away from the main thread.
  private actor Pen {
    func draw(_ document: Document, _ page: Int, _ size: CGSize) -> Drawn? {
      if Task.isCancelled { return nil }
      return document.pdf.page(at: page - 1).map { Drawn($0.thumbnail(of: size, for: .cropBox)) }
    }
  }

  private let cache = NSCache<NSNumber, PlatformImage>()
  private let pen = Pen()

  init() { cache.countLimit = 100 }

  /// The page upright as the PDF has it, at twice the size it's shown.
  func draw(_ document: PDFDocument, _ page: Int, _ size: CGSize) async -> PlatformImage? {
    let key = NSNumber(value: page * 2 + (size.width > size.height ? 1 : 0))
    if let drawn = cache.object(forKey: key) { return drawn }
    let drawn = await pen.draw(Document(document), page, CGSize(width: size.width * 2, height: size.height * 2))
    if let drawn { cache.setObject(drawn.image, forKey: key) }
    return drawn?.image
  }
}

/// One page, drawn once it's near what is seen.
private struct PageSheet: View {
  let document: PDFDocument?
  let page: Int
  let rotate: Int
  let thumbnails: PageThumbnails
  @State private var image: PlatformImage?

  private struct Drawing: Hashable {
    let document: ObjectIdentifier?
    let page: Int
    let rotate: Int
  }

  var body: some View {
    let size = Self.size(document?.page(at: page - 1), rotate)
    let sideways = rotate % 180 != 0
    ZStack {
      Color.white
      if let image { picture(image).resizable() }
    }
    // As it is before it's turned.
    .frame(width: sideways ? size.height : size.width, height: sideways ? size.width : size.height)
    .clipShape(RoundedRectangle(cornerRadius: 2))
    .overlay(RoundedRectangle(cornerRadius: 2).stroke(.black.opacity(0.12)))
    .shadow(color: .black.opacity(0.16), radius: 1.5, y: 1)
    .rotationEffect(.degrees(Double(rotate)))
    .frame(width: size.width, height: size.height)
    .task(id: Drawing(document: document.map(ObjectIdentifier.init), page: page, rotate: rotate)) {
      guard let document else { return }
      // A page that can't be drawn still has its number.
      image = await thumbnails.draw(document, page, CGSize(width: sideways ? size.height : size.width, height: sideways ? size.width : size.height))
    }
  }

  private func picture(_ image: PlatformImage) -> Image {
    #if os(macOS)
      Image(nsImage: image)
    #else
      Image(uiImage: image)
    #endif
  }

  /// As large as fits, or about the shape most pages are.
  static func size(_ page: PDFPage?, _ rotate: Int) -> CGSize {
    guard let page else { return CGSize(width: 102, height: 144) }
    let box = page.bounds(for: .cropBox).size
    guard box.width > 0, box.height > 0 else { return CGSize(width: 102, height: 144) }
    let turned = (page.rotation + rotate) % 180 != 0 ? CGSize(width: box.height, height: box.width) : box
    let fit = min(112 / turned.width, 144 / turned.height)
    return CGSize(width: turned.width * fit, height: turned.height * fit)
  }
}

#if os(iOS) || os(visionOS)
  import UIKit

  /// Takes a finger on a handle before the row's scroll does. It belongs to the row and not to a page,
  /// which isn't there once it has scrolled away.
  private struct PageDragHandles: UIViewRepresentable {
    let count: Int
    let rightToLeft: Bool
    @Binding var drag: PageDrag?
    let drop: (Int, Int) -> Void

    func makeUIView(context: Context) -> RowView {
      let view = RowView()
      view.recognizer = context.coordinator.recognizer
      return view
    }

    func updateUIView(_ view: RowView, context: Context) { context.coordinator.update(self) }
    static func dismantleUIView(_ view: RowView, coordinator: Coordinator) { coordinator.stop() }
    func makeCoordinator() -> Coordinator { Coordinator(self) }

    /// As large as the row, so its places are the row's.
    final class RowView: UIView {
      var recognizer: UIGestureRecognizer?

      override func didMoveToWindow() {
        super.didMoveToWindow()
        guard let recognizer else { return }
        var parent = superview
        while let view = parent, !(view is UIScrollView) { parent = view.superview }
        recognizer.view?.removeGestureRecognizer(recognizer)
        guard window != nil, let scroll = parent as? UIScrollView else { return }
        (recognizer.delegate as? Coordinator)?.row = self
        (recognizer.delegate as? Coordinator)?.scroll = scroll
        scroll.addGestureRecognizer(recognizer)
      }
    }

    @MainActor final class Coordinator: NSObject, UIGestureRecognizerDelegate {
      private var handles: PageDragHandles
      let recognizer = UILongPressGestureRecognizer()
      weak var row: RowView?
      weak var scroll: UIScrollView?
      private var from: Int?
      private var began: CGFloat = 0
      private var count = 0
      private var link: CADisplayLink?

      init(_ handles: PageDragHandles) {
        self.handles = handles
        super.init()
        recognizer.minimumPressDuration = 0
        recognizer.delegate = self
        recognizer.addTarget(self, action: #selector(press))
      }

      func update(_ handles: PageDragHandles) {
        self.handles = handles
        // The pages it knew are no longer the ones there are.
        if from != nil, handles.count != count { cancel() }
      }

      func stop() {
        link?.invalidate()
        link = nil
        recognizer.view?.removeGestureRecognizer(recognizer)
      }

      private func cancel() {
        recognizer.isEnabled = false
        recognizer.isEnabled = true
      }

      private func place(_ point: CGPoint) -> CGPoint {
        CGPoint(x: handles.rightToLeft ? (row?.bounds.width ?? 0) - point.x : point.x, y: point.y)
      }

      func gestureRecognizer(_ recognizer: UIGestureRecognizer, shouldReceive touch: UITouch) -> Bool {
        guard let row, let from = PageRow.handle(at: place(touch.location(in: row)), count: handles.count) else { return false }
        self.from = from
        return true
      }

      @objc private func press() {
        switch recognizer.state {
        case .began:
          guard let from, let row else { return }
          count = handles.count
          began = place(recognizer.location(in: row)).x
          handles.drag = PageDrag(from: from)
          let link = CADisplayLink(target: self, selector: #selector(tick))
          link.add(to: .main, forMode: .common)
          self.link = link
        case .changed: follow()
        case .ended:
          let drag = handles.drag
          finish()
          if let drag, drag.to != drag.from { handles.drop(drag.from, drag.to) }
        default: finish()
        }
      }

      private func finish() {
        link?.invalidate()
        link = nil
        from = nil
        handles.drag = nil
      }

      private func follow() {
        guard let row, let scroll, var drag = handles.drag else { return }
        // No further than what is seen.
        let seen = recognizer.location(in: scroll.superview)
        let box = scroll.frame
        let x = scroll.superview?.convert(CGPoint(x: min(max(seen.x, box.minX), box.maxX), y: seen.y), to: row).x ?? 0
        drag.move(to: place(CGPoint(x: x, y: 0)).x, began: began, count: count)
        if drag != handles.drag { handles.drag = drag }
      }

      @objc private func tick(_ link: CADisplayLink) {
        guard let scroll else { return }
        let speed = PageDrag.speed(at: recognizer.location(in: scroll).x - scroll.contentOffset.x, width: scroll.bounds.width)
        guard speed != 0 else { return }
        let inset = scroll.adjustedContentInset
        let most = max(-inset.left, scroll.contentSize.width + inset.right - scroll.bounds.width)
        let next = min(most, max(-inset.left, scroll.contentOffset.x + speed * (link.targetTimestamp - link.timestamp)))
        guard next != scroll.contentOffset.x else { return }
        scroll.contentOffset.x = next
        follow()
      }
    }
  }
#else
  import AppKit

  /// Takes a drag of a handle for the row, which stays while the pages scroll.
  private struct PageDragHandles: NSViewRepresentable {
    let count: Int
    let rightToLeft: Bool
    @Binding var drag: PageDrag?
    let drop: (Int, Int) -> Void

    func makeNSView(context: Context) -> RowView {
      let view = RowView()
      view.coordinator = context.coordinator
      return view
    }

    func updateNSView(_ view: RowView, context: Context) { context.coordinator.handles = self }
    static func dismantleNSView(_ view: RowView, coordinator: Coordinator) { coordinator.stop() }
    func makeCoordinator() -> Coordinator { Coordinator(self) }

    /// As large as the row, so its places are the row's.
    final class RowView: NSView {
      weak var coordinator: Coordinator?
      override var isFlipped: Bool { true }

      override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        guard let coordinator else { return }
        coordinator.recognizer.view?.removeGestureRecognizer(coordinator.recognizer)
        guard window != nil, let scroll = enclosingScrollView else { return }
        coordinator.row = self
        coordinator.scroll = scroll
        scroll.addGestureRecognizer(coordinator.recognizer)
      }
    }

    @MainActor final class Coordinator: NSObject, NSGestureRecognizerDelegate {
      var handles: PageDragHandles
      let recognizer = NSPanGestureRecognizer()
      weak var row: RowView?
      weak var scroll: NSScrollView?
      private var from: Int?
      private var began: CGFloat = 0
      private var count = 0
      private var timer: Timer?

      init(_ handles: PageDragHandles) {
        self.handles = handles
        super.init()
        recognizer.delegate = self
        recognizer.target = self
        recognizer.action = #selector(pan)
      }

      func stop() {
        timer?.invalidate()
        timer = nil
        recognizer.view?.removeGestureRecognizer(recognizer)
      }

      private func place(_ point: CGPoint) -> CGPoint {
        CGPoint(x: handles.rightToLeft ? (row?.bounds.width ?? 0) - point.x : point.x, y: point.y)
      }

      func gestureRecognizer(_ recognizer: NSGestureRecognizer, shouldAttemptToRecognizeWith event: NSEvent) -> Bool {
        guard let row else { return false }
        let point = place(row.convert(event.locationInWindow, from: nil))
        guard let from = PageRow.handle(at: point, count: handles.count) else { return false }
        self.from = from
        began = point.x
        return true
      }

      @objc private func pan() {
        switch recognizer.state {
        case .began:
          guard let from else { return }
          count = handles.count
          handles.drag = PageDrag(from: from)
          let timer = Timer(timeInterval: 1 / 60, repeats: true) { [weak self] _ in MainActor.assumeIsolated { self?.tick() } }
          RunLoop.main.add(timer, forMode: .common)
          self.timer = timer
          follow()
        case .changed: follow()
        case .ended:
          let drag = handles.drag
          finish()
          if let drag, drag.to != drag.from, count == handles.count { handles.drop(drag.from, drag.to) }
        default: finish()
        }
      }

      private func finish() {
        timer?.invalidate()
        timer = nil
        from = nil
        handles.drag = nil
      }

      private func follow() {
        guard let row, let scroll, var drag = handles.drag else { return }
        let seen = scroll.contentView.documentVisibleRect
        guard let document = scroll.documentView else { return }
        let x = min(max(recognizer.location(in: document).x, seen.minX), seen.maxX)
        drag.move(to: place(row.convert(CGPoint(x: x, y: 0), from: document)).x, began: began, count: count)
        if drag != handles.drag { handles.drag = drag }
      }

      private func tick() {
        guard let scroll, let document = scroll.documentView else { return }
        let seen = scroll.contentView.documentVisibleRect
        let speed = PageDrag.speed(at: recognizer.location(in: document).x - seen.minX, width: seen.width)
        let next = min(max(0, document.bounds.width - seen.width), max(0, seen.minX + speed / 60))
        guard speed != 0, next != seen.minX else { return }
        scroll.contentView.scroll(to: CGPoint(x: next, y: seen.minY))
        scroll.reflectScrolledClipView(scroll.contentView)
        follow()
      }
    }
  }
#endif
#endif
