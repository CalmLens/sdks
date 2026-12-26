#if canImport(SwiftUI) && canImport(PDFKit)
import Foundation
import PDFKit
import SwiftUI
import Testing
import ViewInspector
@testable import CalmLensUI

@MainActor @Suite struct PageStripTests {
  private final class Heard {
    var pages: [[Int]] = []
    var selected: [Int] = []
  }

  private func pdf(_ count: Int) -> PDFDocument {
    let document = PDFDocument()
    for index in 0..<count { document.insert(PDFPage(), at: index) }
    return document
  }

  private func press(_ id: String, _ strip: CalmLensPageStrip) throws {
    try strip.inspect().find(viewWithAccessibilityIdentifier: "calmlens.pages.\(id)").button().tap()
  }

  private func has(_ id: String, _ strip: CalmLensPageStrip) -> Bool {
    (try? strip.inspect().find(viewWithAccessibilityIdentifier: "calmlens.pages.\(id)")) != nil
  }

  @Test func picksAPage() throws {
    let heard = Heard()
    let strip = CalmLensPageStrip(document: pdf(3), selected: 1, onSelect: { heard.selected.append($0) })
    let show = try strip.inspect().find(viewWithAccessibilityIdentifier: "calmlens.pages.show.2")
    #expect(try show.accessibilityLabel().string() == "Show page 2")
    try press("show.2", strip)
    #expect(heard.selected == [2])
    // Without anywhere to send a change, pages can only be picked.
    #expect(!has("remove.2", strip) && !has("later.1", strip))
  }

  @Test func movesPagesLeavesThemOutAndAddsThemBack() throws {
    let heard = Heard()
    let strip = { (pages: [Int]?) in CalmLensPageStrip(document: self.pdf(4), pages: pages, onPagesChange: { heard.pages.append($0) }) }
    try press("later.1", strip(nil))
    #expect(heard.pages.last == [2, 1, 3, 4])
    try press("earlier.4", strip(nil))
    #expect(heard.pages.last == [1, 2, 4, 3])
    try press("remove.3", strip([2, 1, 3, 4]))
    #expect(heard.pages.last == [2, 1, 4])
    #expect(has("leftOut", strip([2, 1, 4])) && !has("leftOut", strip(nil)))
    try press("add.3", strip([2, 1, 4]))
    #expect(heard.pages.last == [2, 1, 3, 4])
    // The ends have nowhere to go.
    #expect(throws: (any Error).self) { try press("earlier.1", strip(nil)) }
    #expect(throws: (any Error).self) { try press("later.4", strip(nil)) }
  }

  @Test func keepsAtLeastOnePage() {
    let strip = CalmLensPageStrip(document: pdf(3), pages: [2, 9], onPagesChange: { _ in })
    #expect(has("show.2", strip) && !has("remove.2", strip) && !has("show.9", strip))
    #expect(PagePlace.kept([3, 3], count: 3).map(\.id) == ["3:0", "3:1"])
    #expect(PagePlace.added([1, 2], 3).pages == [1, 2, 3])
  }

  @Test func doesNothingWhileDisabled() {
    let heard = Heard()
    let strip = CalmLensPageStrip(document: pdf(2), disabled: true, onPagesChange: { heard.pages.append($0) }, onSelect: { heard.selected.append($0) })
    #expect(throws: (any Error).self) { try press("later.1", strip) }
    #expect(throws: (any Error).self) { try press("show.1", strip) }
    #expect(heard.pages.isEmpty && heard.selected.isEmpty)
  }

  @Test func saysWhenThePDFCannotBeOpened() throws {
    #expect(has("failed", CalmLensPageStrip(src: "javascript:alert(1)")))
    #expect(has("loading", CalmLensPageStrip(src: "https://example.com/a.pdf")))
  }

  @Test func aDragMarksWhereThePageWillGo() {
    // The middles are at 72, 212, 352 and 492.
    var drag = PageDrag(from: 0)
    drag.move(to: 200, began: 80, count: 4)
    #expect(drag.to == 0 && drag.distance == 120)
    #expect(drag.marker(count: 4) == nil)
    drag.move(to: 220, began: 80, count: 4)
    #expect(drag.to == 1)
    #expect(drag.marker(count: 4) == 280 - 7.5)
    drag.move(to: 600, began: 80, count: 4)
    #expect(drag.to == 3)
    #expect(drag.marker(count: 4) == 420 + 128 + 4.5)
    var back = PageDrag(from: 3)
    back.move(to: 10, began: 500, count: 4)
    #expect(back.to == 0)
    #expect(back.marker(count: 4) == -7.5)
    #expect(PagePlace.moved([1, 2, 3, 4], 0, 2) == [2, 3, 1, 4])
  }

  @Test func handlesAndEdgesAreWhereTheyLook() {
    let y = PageRow.padding + PageRow.sheetHeight + 10
    #expect(PageRow.handle(at: CGPoint(x: 72, y: y), count: 2) == 0)
    #expect(PageRow.handle(at: CGPoint(x: 212, y: y), count: 2) == 1)
    #expect(PageRow.handle(at: CGPoint(x: 352, y: y), count: 2) == nil)
    #expect(PageRow.handle(at: CGPoint(x: 20, y: y), count: 2) == nil)
    #expect(PageRow.handle(at: CGPoint(x: 72, y: 40), count: 2) == nil)
    #expect(PageDrag.speed(at: 200, width: 400) == 0)
    #expect(PageDrag.speed(at: 0, width: 400) == -900)
    #expect(PageDrag.speed(at: 372, width: 400) == 450)
  }
}
#endif
