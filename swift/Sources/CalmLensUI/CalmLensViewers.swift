#if canImport(SwiftUI) && canImport(PDFKit)
import SwiftUI
import PDFKit
#if canImport(CalmLens)
import CalmLens
#endif

/// Scrollable, selectable plain text. Markup is always displayed literally.
public struct CalmLensText: View {
  let text: String
  @Environment(\.calmLensStyle) private var style
  public init(text: String) { self.text = text }
  public var body: some View {
    ScrollView {
      Text(verbatim: text).textSelection(.enabled).foregroundStyle(style.text)
        .frame(maxWidth: .infinity, alignment: .leading).padding()
    }.frame(minHeight: 160, maxHeight: 440)
  }
}

struct ExtractedSheet {
  let name: String
  var rows: [(String, [String: String])] = []
  var columns: [String] = []
  var notes: [String] = []

  static func parse(_ text: String) -> [ExtractedSheet] {
    var result: [ExtractedSheet] = []
    for line in text.components(separatedBy: .newlines) where !line.isEmpty {
      if line.hasPrefix("# Sheet ") {
        result.append(ExtractedSheet(name: String(line.dropFirst(8)).trimmingCharacters(in: CharacterSet(charactersIn: "\""))))
        continue
      }
      if result.isEmpty { result.append(ExtractedSheet(name: "1")) }
      let i = result.count - 1
      guard line.hasPrefix("Row "), let split = line.range(of: ": ") else {
        result[i].notes.append(line)
        continue
      }
      var cells: [String: String] = [:]
      var last: String?
      for part in line[split.upperBound...].components(separatedBy: " | ") {
        if let eq = part.firstIndex(of: "="), part[..<eq].range(of: "^[A-Z]{1,3}( \\(hidden\\))?$", options: .regularExpression) != nil {
          let key = String(part[..<eq])
          cells[key] = String(part[part.index(after: eq)...])
          if !result[i].columns.contains(key) { result[i].columns.append(key) }
          last = key
        } else if let last { cells[last, default: ""] += " | " + part }
      }
      result[i].rows.append((String(line[..<split.lowerBound].dropFirst(4)), cells))
    }
    for i in result.indices {
      result[i].columns.sort {
        let a = $0.prefix(while: { $0 != " " }), b = $1.prefix(while: { $0 != " " })
        return a.count == b.count ? a < b : a.count < b.count
      }
    }
    return result
  }
}

/// Paged sheets from the asset's extracted text.
public struct CalmLensSpreadsheet: View {
  private let sheets: [ExtractedSheet]
  private let pageSize: Int
  private let messages: CalmLensMessages
  @State private var index = 0
  @State private var start = 0
  @Environment(\.calmLensStyle) private var style

  public init(text: String, pageSize: Int = 100, messages: CalmLensMessages = .viewer) {
    sheets = ExtractedSheet.parse(text)
    self.pageSize = max(1, pageSize)
    self.messages = messages
  }

  public var body: some View {
    if sheets.indices.contains(index) {
      let sheet = sheets[index]
      VStack {
        if sheets.count > 1 {
          Picker(messages["sheets"], selection: $index) {
            ForEach(sheets.indices, id: \.self) { i in Text(sheets[i].name).tag(i) }
          }.onChange(of: index) { _ in start = 0 }
        }
        ScrollView([.horizontal, .vertical]) {
          Grid(alignment: .leading, horizontalSpacing: 16, verticalSpacing: 8) {
            GridRow {
              Text("#")
              ForEach(sheet.columns, id: \.self) { Text($0) }
            }.bold()
            ForEach(sheet.rows.indices.dropFirst(start).prefix(pageSize), id: \.self) { i in
              GridRow {
                Text(sheet.rows[i].0)
                ForEach(sheet.columns, id: \.self) { column in
                  Text(verbatim: sheet.rows[i].1[column] ?? "").frame(maxWidth: 240, alignment: .leading)
                }
              }
            }
          }.padding().textSelection(.enabled)
          ForEach(sheet.notes.indices, id: \.self) { Text(verbatim: sheet.notes[$0]) }
        }
        if sheet.rows.count > pageSize {
          HStack {
            Button(messages["previousRows"]) { start = max(0, start - pageSize) }.disabled(start == 0)
            Button(messages["nextRows"]) { start += pageSize }.disabled(start + pageSize >= sheet.rows.count)
          }
        }
      }.foregroundStyle(style.text).tint(style.accent).frame(minHeight: 160, maxHeight: 440)
    }
  }
}

private struct PDFPages {
  let document: PDFDocument
  let initialPage: Int
  @MainActor func make() -> PDFView {
    let view = PDFView()
    view.autoScales = true
    view.document = document
    if initialPage > 1, document.pageCount > 0 {
      let index = max(0, min(initialPage - 1, document.pageCount - 1))
      if let page = document.page(at: index) { view.go(to: page) }
    }
    return view
  }
}
#if os(macOS)
extension PDFPages: NSViewRepresentable {
  func makeNSView(context: Context) -> PDFView { make() }
  func updateNSView(_ view: PDFView, context: Context) {}
}
#else
extension PDFPages: UIViewRepresentable {
  func makeUIView(context: Context) -> PDFView { make() }
  func updateUIView(_ view: PDFView, context: Context) {}
}
#endif

/// Displays a rendered PDF in the platform's PDF viewer.
public struct CalmLensDocument: View {
  let url: URL
  let initialPage: Int
  let messages: CalmLensMessages
  @State private var document: PDFDocument?
  @State private var failed = false
  @Environment(\.calmLensStyle) private var style
  public init(url: URL, initialPage: Int = 1, messages: CalmLensMessages = .viewer) {
    self.url = url
    self.initialPage = max(1, initialPage)
    self.messages = messages
  }

  public var body: some View {
    Group {
      if let document { PDFPages(document: document, initialPage: initialPage).id(url) }
      else if failed {
        VStack(spacing: 8) {
          Text(messages["documentFailed"]).font(.footnote).foregroundStyle(style.muted)
          Link(messages["openDocument"], destination: url)
        }
      }
      else { ProgressView() }
    }.frame(minHeight: 320, maxHeight: 560).task(id: url) {
      document = nil
      failed = false
      do {
        document = try await openPDF(url)
        failed = document == nil
      } catch { if !Task.isCancelled { failed = true } }
    }
  }
}

/// The PDF at `url`, or nil when it isn't one.
@MainActor func openPDF(_ url: URL) async throws -> PDFDocument? {
  let (data, response) = try await URLSession.shared.data(from: url)
  try Task.checkCancellation()
  guard url.isFileURL || (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
  return PDFDocument(data: data)
}

/// The earlier name of `CalmLensText`.
@available(*, deprecated, renamed: "CalmLensText")
public typealias CalmLensTextViewer = CalmLensText

/// The earlier name of `CalmLensSpreadsheet`.
@available(*, deprecated, renamed: "CalmLensSpreadsheet")
public typealias CalmLensSpreadsheetViewer = CalmLensSpreadsheet

/// The earlier name of `CalmLensDocument`.
@available(*, deprecated, renamed: "CalmLensDocument")
public typealias CalmLensDocumentViewer = CalmLensDocument
#endif
