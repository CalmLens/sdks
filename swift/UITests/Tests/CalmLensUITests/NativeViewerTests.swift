#if canImport(SwiftUI) && canImport(PDFKit)
import Testing
@testable import CalmLensUI

@Test func readsSparseSheetsAndPreservesTheCellText() throws {
  let sheets = ExtractedSheet.parse("# Sheet \"Sales\"\nRow 4: B=one | two | AA=42\nNote\n# Sheet \"Stock\"\nRow 1: A=3")
  #expect(sheets.map { $0.name } == ["Sales", "Stock"])
  let first = try #require(sheets.first)
  #expect(first.rows.first?.0 == "4")
  #expect(first.rows.first?.1 == ["B": "one | two", "AA": "42"])
  #expect(first.notes == ["Note"])
  #expect(sheets.last?.rows.first?.1["A"] == "3")
}
#endif
